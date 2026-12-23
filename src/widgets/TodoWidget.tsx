import { useRef, useState } from 'react'
import { closestCenter, DndContext, KeyboardSensor, PointerSensor, useSensor, useSensors } from '@dnd-kit/core'
import type { DragEndEvent } from '@dnd-kit/core'
import { arrayMove, SortableContext, sortableKeyboardCoordinates, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { Check, SlidersHorizontal, Tag } from 'lucide-react'

import type { TodoItem, TodoWidgetConfig } from '../types'
import { Menu } from '../components/Menu'
import { WidgetActions, WidgetSubtitle } from '../components/WidgetSlots'
import { widgetAuxKeys } from '../services/storage'
import { createWidgetConfig } from '../utils/defaults'
import { TagsDialog } from './todo/TagsDialog'
import { TaskDialog } from './todo/TaskDialog'
import { TaskRow } from './todo/TaskRow'
import { byOrder, FILTERS, getVisibleTasks, SORT_LABELS } from './todo/tasks'
import { useWidgetStore } from './useWidgetStore'

interface TodoWidgetProps {
  title: string
  widgetId: string
  config: TodoWidgetConfig
  onConfigChange?: (newConfig: TodoWidgetConfig) => void
}

const TAG_COLORS = [
  '#ef4444', '#f97316', '#eab308', '#22c55e', '#14b8a6',
  '#3b82f6', '#8b5cf6', '#ec4899', '#6b7280', '#0ea5e9',
]

const keysOf = <K extends string>(record: Record<K, unknown>) => Object.keys(record) as K[]

export function TodoWidget({ title, widgetId, config, onConfigChange }: TodoWidgetProps) {
  const { data, isLoading, saveFailed, save } = useWidgetStore<TodoWidgetConfig>({
    storageKey: widgetAuxKeys.todo(widgetId),
    legacyKey: widgetAuxKeys.todoLegacy(title),
    initial: config,
    onSaved: onConfigChange,
  })
  const [newText, setNewText] = useState('')
  const [isMenuOpen, setIsMenuOpen] = useState(false)
  const [isManagingTags, setIsManagingTags] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const menuButtonRef = useRef<HTMLButtonElement>(null)
  const sensors = useSensors(
    useSensor(PointerSensor),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  )

  if (isLoading) return <div className="skeleton h-40" />

  const todo = { ...(createWidgetConfig('todo') as TodoWidgetConfig), ...data }
  const { items, tags, sortBy, filter } = todo
  const visibleTasks = getVisibleTasks(todo)
  const editingTask = items.find(({ id }) => id === editingId)

  const change = (changes: Partial<TodoWidgetConfig>) => save((current) => ({ ...current, ...changes }))

  const changeItem = (id: string, changes: Partial<TodoItem>) =>
    save((current) => ({
      ...current,
      items: current.items.map((item) =>
        item.id === id ? { ...item, ...changes, updatedAt: new Date().toISOString() } : item
      ),
    }))

  const addTask = (event: React.FormEvent) => {
    event.preventDefault()
    const text = newText.trim()
    if (!text) return
    const timestamp = new Date().toISOString()
    void save((current) => ({
      ...current,
      filter: current.filter === 'active' ? 'active' : 'all',
      items: [
        ...current.items,
        {
          id: `todo-${crypto.randomUUID()}`,
          text,
          completed: false,
          priority: 'medium',
          tagIds: [],
          archived: false,
          order: Math.max(-1, ...current.items.map(({ order }) => order)) + 1,
          createdAt: timestamp,
          updatedAt: timestamp,
        },
      ],
    }))
    setNewText('')
  }

  const deleteTask = (id: string) =>
    save((current) => ({ ...current, items: current.items.filter((item) => item.id !== id) }))

  const addTag = (name: string) =>
    save((current) => ({
      ...current,
      tags: [
        ...current.tags,
        { id: `tag-${crypto.randomUUID()}`, name, color: TAG_COLORS[current.tags.length % TAG_COLORS.length] },
      ],
    }))

  const deleteTag = (tagId: string) =>
    save((current) => ({
      ...current,
      tags: current.tags.filter(({ id }) => id !== tagId),
      items: current.items.map((item) => ({ ...item, tagIds: item.tagIds.filter((id) => id !== tagId) })),
    }))

  const handleDragEnd = ({ active, over }: DragEndEvent) => {
    if (!over || active.id === over.id) return
    void save((current) => {
      const ordered = [...current.items].sort(byOrder)
      const from = ordered.findIndex(({ id }) => id === active.id)
      const to = ordered.findIndex(({ id }) => id === over.id)
      return { ...current, items: arrayMove(ordered, from, to).map((item, order) => ({ ...item, order })) }
    })
  }

  return (
    <>
      {sortBy !== 'manual' && <WidgetSubtitle>{SORT_LABELS[sortBy]}</WidgetSubtitle>}
      <WidgetActions>
        <button
          ref={menuButtonRef}
          type="button"
          className="icon-btn"
          title="Sort and tags"
          aria-label="Sort and tags"
          aria-haspopup="menu"
          aria-expanded={isMenuOpen}
          onClick={() => setIsMenuOpen((open) => !open)}
        >
          <SlidersHorizontal size={13} />
        </button>
      </WidgetActions>
      {isMenuOpen && (
        <Menu
          anchorRef={menuButtonRef}
          label="Sort and tags"
          onClose={() => setIsMenuOpen(false)}
          items={[
            ...keysOf(SORT_LABELS).map((option) => ({
              label: SORT_LABELS[option],
              icon: option === sortBy ? <Check size={14} aria-label="Selected" /> : <span className="w-3.5" />,
              onSelect: () => void change({ sortBy: option }),
            })),
            {
              label: 'Manage tags',
              icon: <Tag size={14} />,
              separatorBefore: true,
              onSelect: () => setIsManagingTags(true),
            },
          ]}
        />
      )}

      <form className="todo-add" onSubmit={addTask}>
        <input
          className="todo-input min-w-0"
          placeholder="Add a task"
          aria-label="Add a task"
          value={newText}
          onChange={(event) => setNewText(event.target.value)}
        />
        <button type="submit" className="todo-add-btn">
          + Add
        </button>
      </form>

      <div className="todo-filters" role="group" aria-label="Filter tasks">
        {keysOf(FILTERS).map((option) => {
          const count = items.filter(FILTERS[option].matches).length
          return (
            <button
              key={option}
              type="button"
              className={`filter-pill ${filter === option ? 'active' : ''}`}
              aria-pressed={filter === option}
              title={count === 1 ? '1 task' : `${count} tasks`}
              onClick={() => void change({ filter: option })}
            >
              {FILTERS[option].label}
            </button>
          )
        })}
      </div>

      {saveFailed && (
        <p className="notice notice-error mb-2" role="alert">
          The last change could not be saved. Try again.
        </p>
      )}

      {visibleTasks.length === 0 ? (
        <div className="empty divider">
          <p className="empty-title">{FILTERS[filter].empty}</p>
          {filter === 'all' && <p className="empty-text">Add the first one above.</p>}
        </div>
      ) : (
        <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
          <SortableContext items={visibleTasks} strategy={verticalListSortingStrategy}>
            <ul className="todo-list">
              {visibleTasks.map((item) => (
                <TaskRow
                  key={item.id}
                  item={item}
                  tags={tags}
                  canDrag={sortBy === 'manual'}
                  onChange={(changes) => void changeItem(item.id, changes)}
                  onEdit={() => setEditingId(item.id)}
                  onDelete={() => void deleteTask(item.id)}
                />
              ))}
            </ul>
          </SortableContext>
        </DndContext>
      )}

      {editingTask && (
        <TaskDialog
          key={editingTask.id}
          item={editingTask}
          tags={tags}
          onSave={(changes) => void changeItem(editingTask.id, changes)}
          onManageTags={() => setIsManagingTags(true)}
          onClose={() => setEditingId(null)}
        />
      )}
      {isManagingTags && (
        <TagsDialog
          tags={tags}
          onAdd={(name) => void addTag(name)}
          onDelete={(tagId) => void deleteTag(tagId)}
          onClose={() => setIsManagingTags(false)}
        />
      )}
    </>
  )
}
