import { useCallback, useEffect, useRef, useState } from 'react'

import { format, isSameYear, isToday, parseISO } from 'date-fns'
import { Check, List, Pencil, Trash2, X } from 'lucide-react'

import type { GoogleTask, GoogleTaskList, GoogleTasksWidgetConfig } from '../types'
import { Menu } from '../components/Menu'
import { ServiceErrorState } from '../components/ServiceErrorState'
import { UpdatedAgo } from '../components/UpdatedAgo'
import { WidgetActions, WidgetSubtitle } from '../components/WidgetSlots'
import { describeAuthError, onGoogleAuthRestored } from '../services/googleAuth'
import { disconnectGoogle } from '../services/googleCalendar'
import {
  createGoogleTask,
  deleteGoogleTask,
  fetchGoogleTaskLists,
  fetchGoogleTasks,
  initiateGoogleTasksAuth,
  reconnectGoogleTasks,
  updateGoogleTask,
} from '../services/googleTasks'
import type { GoogleTaskChanges } from '../services/googleTasks'
import {
  invalidateWidgetCacheType,
  patchWidgetCache,
  readWidgetCache,
  widgetCacheKey,
  writeWidgetCache,
} from '../services/widgetCache'
import { logger } from '../utils/logger'

interface GoogleTasksWidgetProps {
  widgetId: string
  config: GoogleTasksWidgetConfig
  onConfigChange?: (newConfig: GoogleTasksWidgetConfig) => void
}

interface LoadedTasks {
  key: string
  tasks: GoogleTask[]
  fetchedAt: number
}

interface Failure {
  cause: unknown
  saving: boolean
}

const REFRESH_INTERVAL_MS = 10 * 60 * 1000

/** Google's id for the user's default list. */
const DEFAULT_LIST_ID = '@default'

function readCachedTasks(key: string): (LoadedTasks & { fresh: boolean }) | null {
  const hit = readWidgetCache<GoogleTask[]>(key)
  return hit && { key, tasks: hit.data, fetchedAt: hit.fetchedAt, fresh: hit.fresh }
}

/** Google stores a due date as midnight UTC of that day, so only the date part counts. */
function formatDue(due: string): string {
  const date = parseISO(due.slice(0, 10))
  if (isToday(date)) return 'Today'
  return format(date, isSameYear(date, new Date()) ? 'MMM d' : 'MMM d, yyyy')
}

export function GoogleTasksWidget({ widgetId, config, onConfigChange }: GoogleTasksWidgetProps) {
  const { googleConnected } = config
  const taskListId = config.selectedTaskListId ?? DEFAULT_LIST_ID
  const showCompleted = config.showCompleted ?? true
  const cacheKey = widgetCacheKey('google-tasks', widgetId, taskListId, showCompleted)

  const [loaded, setLoaded] = useState<LoadedTasks | null>(() => readCachedTasks(cacheKey))
  const [taskLists, setTaskLists] = useState<GoogleTaskList[]>([])
  const [failure, setFailure] = useState<Failure | null>(null)
  const [authorizing, setAuthorizing] = useState(false)
  const [newTaskTitle, setNewTaskTitle] = useState('')
  const [editing, setEditing] = useState<{ id: string; title: string } | null>(null)
  const [isListMenuOpen, setIsListMenuOpen] = useState(false)
  const listButtonRef = useRef<HTMLButtonElement>(null)
  const requestRef = useRef(0)
  // Per list the last of the changes sent to Google, which go one at a time.
  const writesRef = useRef(new Map<string, Promise<void>>())

  const current = loaded?.key === cacheKey ? loaded : null

  const loadTasks = useCallback(
    async (silent = false) => {
      const requestId = ++requestRef.current
      if (!silent) setFailure(null)
      try {
        let tasks: GoogleTask[]
        let writes: Promise<void> | undefined
        // An answer from before a change would undo that change on screen, so load again.
        do {
          writes = writesRef.current.get(taskListId)
          await writes
          tasks = await fetchGoogleTasks(taskListId, showCompleted)
        } while (writes !== writesRef.current.get(taskListId))

        if (requestId !== requestRef.current) return
        setLoaded({ key: cacheKey, tasks, fetchedAt: writeWidgetCache('google-tasks', widgetId, cacheKey, tasks) })
        setFailure((previous) => (previous?.saving ? previous : null))
      } catch (err) {
        if (requestId !== requestRef.current) return
        logger.error('Error loading Google Tasks data:', err)
        setFailure({ cause: err, saving: false })
      }
    },
    [widgetId, cacheKey, taskListId, showCompleted]
  )

  const loadTaskLists = useCallback(async () => {
    try {
      setTaskLists(await fetchGoogleTaskLists())
    } catch (err) {
      logger.error('Error loading Google Tasks lists:', err)
    }
  }, [])

  const reload = useCallback(() => {
    loadTasks()
    loadTaskLists()
  }, [loadTasks, loadTaskLists])

  useEffect(() => {
    if (!googleConnected) return
    requestRef.current++
    const cached = readCachedTasks(cacheKey)
    if (cached) setLoaded(cached)
    if (!cached?.fresh) loadTasks()
  }, [googleConnected, cacheKey, loadTasks])

  useEffect(() => {
    if (googleConnected) loadTaskLists()
  }, [googleConnected, loadTaskLists])

  useEffect(() => {
    if (!googleConnected) return
    const refreshWhenVisible = () => {
      if (!document.hidden) loadTasks(true)
    }
    document.addEventListener('visibilitychange', refreshWhenVisible)
    const interval = setInterval(refreshWhenVisible, REFRESH_INTERVAL_MS)
    const stopListening = onGoogleAuthRestored(reload)
    return () => {
      document.removeEventListener('visibilitychange', refreshWhenVisible)
      clearInterval(interval)
      stopListening()
    }
  }, [googleConnected, loadTasks, reload])

  // Works on the list the change was made in, also when another list is shown by now.
  const applyTasks = (update: (tasks: GoogleTask[]) => GoogleTask[]) => {
    patchWidgetCache(cacheKey, update)
    setLoaded((previous) =>
      previous?.key === cacheKey ? { ...previous, tasks: update(previous.tasks) } : previous
    )
  }

  const save = (request: () => Promise<void>, undo: () => void) => {
    setFailure(null)
    const previous = writesRef.current.get(taskListId) ?? Promise.resolve()
    writesRef.current.set(
      taskListId,
      previous.then(request).catch((err: unknown) => {
        logger.error('Error saving task:', err)
        undo()
        setFailure({ cause: err, saving: true })
      })
    )
  }

  const changeTask = (id: string, changes: GoogleTaskChanges, previous: GoogleTaskChanges) => {
    const apply = (fields: GoogleTaskChanges) =>
      applyTasks((tasks) => tasks.map((task) => (task.id === id ? { ...task, ...fields } : task)))
    apply(changes)
    save(
      () => updateGoogleTask(taskListId, id, changes),
      () => apply(previous)
    )
  }

  const handleAdd = (event: React.FormEvent) => {
    event.preventDefault()
    const title = newTaskTitle.trim()
    if (!title) return
    setNewTaskTitle('')
    save(
      async () => {
        const created = await createGoogleTask(taskListId, title)
        applyTasks((tasks) => [...tasks, created])
      },
      () => setNewTaskTitle((typed) => typed || title)
    )
  }

  const handleToggle = ({ id, status, completed }: GoogleTask) =>
    changeTask(
      id,
      status === 'completed'
        ? { status: 'needsAction', completed: null }
        : { status: 'completed', completed: new Date().toISOString() },
      { status, completed }
    )

  const handleDelete = (task: GoogleTask) => {
    applyTasks((tasks) => tasks.filter(({ id }) => id !== task.id))
    save(
      () => deleteGoogleTask(taskListId, task.id),
      () => applyTasks((tasks) => [...tasks, task])
    )
  }

  const handleRename = (task: GoogleTask) => {
    const title = editing?.title.trim()
    if (title && title !== task.title) changeTask(task.id, { title }, { title: task.title })
    setEditing(null)
  }

  const authorize = async (request: () => Promise<void>) => {
    setAuthorizing(true)
    setFailure(null)
    try {
      await request()
    } catch (err) {
      logger.error('Error connecting to Google Tasks:', err)
      setFailure({ cause: err, saving: false })
    } finally {
      setAuthorizing(false)
    }
  }

  const handleConnect = () =>
    authorize(async () => {
      await initiateGoogleTasksAuth()
      invalidateWidgetCacheType('google-tasks')
      const lists = await fetchGoogleTaskLists()
      onConfigChange?.({ ...config, googleConnected: true, selectedTaskListId: lists[0]?.id })
    })

  const handleReconnect = () =>
    authorize(async () => {
      await reconnectGoogleTasks()
      invalidateWidgetCacheType('google-tasks')
    })

  const handleDisconnect = async () => {
    await disconnectGoogle()
    invalidateWidgetCacheType('google-tasks')
    requestRef.current++
    setLoaded(null)
    setTaskLists([])
    setFailure(null)
    onConfigChange?.({ ...config, googleConnected: false, selectedTaskListId: undefined })
  }

  const issue = failure ? describeAuthError(failure.cause, 'Google Tasks') : null

  if (!googleConnected) {
    return (
      <div className="empty">
        <p className="empty-title">Not connected</p>
        <p className="empty-text">See and check off your Google Tasks here.</p>
        <button type="button" className="btn btn-primary btn-sm" onClick={handleConnect} disabled={authorizing}>
          {authorizing ? 'Connecting...' : 'Connect Google Tasks'}
        </button>
        {issue && (
          <p className="notice notice-error mt-2" role="alert">
            {issue.title}
          </p>
        )}
      </div>
    )
  }

  const header = (
    <>
      <WidgetSubtitle>{taskLists.find((list) => list.id === taskListId)?.title}</WidgetSubtitle>
      {taskLists.length > 1 && (
        <WidgetActions>
          <button
            ref={listButtonRef}
            type="button"
            className="icon-btn"
            title="Choose list"
            aria-label="Choose list"
            aria-haspopup="menu"
            aria-expanded={isListMenuOpen}
            onClick={() => setIsListMenuOpen((open) => !open)}
          >
            <List size={13} />
          </button>
        </WidgetActions>
      )}
      {isListMenuOpen && (
        <Menu
          anchorRef={listButtonRef}
          label="Task lists"
          items={taskLists.map((list) => ({
            label: list.title,
            icon: <Check size={14} className={list.id === taskListId ? '' : 'invisible'} />,
            onSelect: () => onConfigChange?.({ ...config, selectedTaskListId: list.id }),
          }))}
          onClose={() => setIsListMenuOpen(false)}
        />
      )}
    </>
  )

  if (!current) {
    return (
      <>
        {header}
        {issue ? (
          <ServiceErrorState
            issue={issue}
            busy={authorizing}
            onPrimary={issue.needsReconnect ? handleReconnect : reload}
            onDisconnect={handleDisconnect}
          />
        ) : (
          <div className="empty">
            <p className="empty-text">Loading tasks...</p>
          </div>
        )}
      </>
    )
  }

  const visibleTasks = current.tasks
    .filter((task) => showCompleted || task.status !== 'completed')
    .sort((a, b) => (a.position ?? '').localeCompare(b.position ?? ''))

  return (
    <>
      {header}

      <form className="todo-add" onSubmit={handleAdd}>
        <input
          type="text"
          className="todo-input min-w-0"
          value={newTaskTitle}
          onChange={(event) => setNewTaskTitle(event.target.value)}
          placeholder="Add a task"
          aria-label="Add a task"
        />
        <button type="submit" className="todo-add-btn" disabled={!newTaskTitle.trim()}>
          + Add
        </button>
      </form>

      {issue && (
        <div className="notice notice-error mb-2.5 items-center justify-between" role="alert">
          <span title={issue.raw}>
            {failure?.saving && !issue.needsReconnect ? 'Change not saved' : issue.title}
          </span>
          <button
            type="button"
            className="shrink-0 font-semibold hover:underline disabled:opacity-50"
            onClick={issue.needsReconnect ? handleReconnect : reload}
            disabled={authorizing}
          >
            {issue.needsReconnect ? 'Reconnect' : 'Retry'}
          </button>
        </div>
      )}

      {visibleTasks.length === 0 ? (
        <div className="empty">
          <p className="empty-text">No tasks</p>
        </div>
      ) : (
        <ul className="todo-list scrollbar-thin -mx-1 max-h-[360px] overflow-y-auto px-1">
          {visibleTasks.map((task) => {
            const isDone = task.status === 'completed'
            const title = task.title || 'Untitled'
            return (
              <li key={task.id} className={`todo-item group ${isDone ? 'done' : ''}`}>
                <button
                  type="button"
                  className="todo-check"
                  onClick={() => handleToggle(task)}
                  aria-label={isDone ? 'Mark as not done' : 'Mark as done'}
                >
                  {isDone && <Check size={9} strokeWidth={3} />}
                </button>

                {editing?.id === task.id ? (
                  <form
                    className="-my-1 flex min-w-0 flex-1 items-center gap-0.5"
                    onSubmit={(event) => {
                      event.preventDefault()
                      handleRename(task)
                    }}
                  >
                    <input
                      type="text"
                      className="todo-input mr-1 !h-6 min-w-0 !px-1.5"
                      value={editing.title}
                      onChange={(event) => setEditing({ id: task.id, title: event.target.value })}
                      onKeyDown={(event) => {
                        if (event.key === 'Escape') setEditing(null)
                      }}
                      aria-label="Task title"
                      autoFocus
                    />
                    <button type="submit" className="icon-btn" title="Save" aria-label="Save">
                      <Check size={13} />
                    </button>
                    <button
                      type="button"
                      className="icon-btn"
                      title="Cancel"
                      aria-label="Cancel"
                      onClick={() => setEditing(null)}
                    >
                      <X size={13} />
                    </button>
                  </form>
                ) : (
                  <>
                    <span className="todo-text" title={title}>
                      {title}
                    </span>
                    {task.due && (
                      <span className="todo-due group-focus-within:hidden group-hover:hidden">{formatDue(task.due)}</span>
                    )}
                    <span className="-my-1 hidden shrink-0 gap-0.5 group-focus-within:flex group-hover:flex">
                      <button
                        type="button"
                        className="icon-btn"
                        title="Edit task"
                        aria-label="Edit task"
                        onClick={() => setEditing({ id: task.id, title: task.title })}
                      >
                        <Pencil size={13} />
                      </button>
                      <button
                        type="button"
                        className="icon-btn danger"
                        title="Delete task"
                        aria-label="Delete task"
                        onClick={() => handleDelete(task)}
                      >
                        <Trash2 size={13} />
                      </button>
                    </span>
                  </>
                )}
              </li>
            )
          })}
        </ul>
      )}

      <UpdatedAgo fetchedAt={current.fetchedAt} className="meta mt-2.5" />
    </>
  )
}
