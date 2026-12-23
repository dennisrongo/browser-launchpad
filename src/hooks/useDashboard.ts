import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import type { Bookmark, BookmarkWidgetConfig, Page, Settings, Tombstone, Widget, WidgetConfig, WidgetType } from '../types'
import { pullAndMergeFromGoogleDrive, syncLocalDataToGoogleDrive } from '../services/googleDriveSync'
import {
  getFromStorage,
  notesStorage,
  pagesStorage,
  pomodoroHistoryStorage,
  removeFromStorage,
  todoListStorage,
  withStorageLock,
  writeItems,
} from '../services/storage'
import { pruneTombstones, savePagesWithTombstone } from '../services/tombstones'
import { invalidateWidgetCache } from '../services/widgetCache'
import { MAX_TITLE_LENGTH } from '../utils/constants'
import { createPage, createSettings, createWidgetConfig, MAX_PAGES } from '../utils/defaults'
import { logger } from '../utils/logger'
import { dropRetiredWidgets, hasRetiredWidgets, RETIRED_STORAGE_KEY } from '../utils/retiredWidgets'
import { stableStringify } from '../utils/stableStringify'
import { applyTheme } from '../utils/theme'
import { appendToShortestColumn, findWidget, getColumnWidgets, getEffectiveColumn, insertWidget, normalizePages } from '../utils/widgetLayout'
import { widgetTypes } from '../utils/widgetTypes'

const AUTO_SYNC_DELAY_MS = 1500
const OWN_WRITE_TTL_MS = 2000
const SEPARATE_STORE_KEY = /^notes-notes-|^todo-list-todo-widget-|^pomodoro-history-/
const COPY_SUFFIX = ' (Copy)'

// Widget types whose data also lives in storage keys scoped to the widget id.
const SEPARATE_STORES = {
  notes: notesStorage,
  todo: todoListStorage,
  pomodoro: pomodoroHistoryStorage,
} as const

type DeletedItem = Pick<Tombstone, 'kind' | 'id'>
type SeparateStoreType = keyof typeof SEPARATE_STORES

const hasSeparateStore = (type: WidgetType): type is SeparateStoreType => type in SEPARATE_STORES

async function copySeparateStore(widget: Widget, cloneId: string): Promise<void> {
  if (!hasSeparateStore(widget.type)) return
  const store = SEPARATE_STORES[widget.type]
  const { data, error } = await store.get(widget.id)
  if (error) logger.error('Failed to read widget storage during clone:', error)
  if (!data) return
  const result = await store.set(cloneId, data)
  if (!result.success) logger.error('Failed to copy widget storage during clone:', result.error)
}

interface StoredDashboard {
  pages: Page[] | null
  settings: Settings | null
}

// A failed read must not look like an empty device, whose storage gets filled
// with a default page.
async function readDashboard(): Promise<StoredDashboard> {
  const { data, error } = await getFromStorage<Partial<StoredDashboard>>(['pages', 'settings'])
  if (error || !data) throw new Error(`The saved dashboard could not be read. ${error ?? ''}`)
  return { pages: data.pages?.length ? data.pages : null, settings: data.settings ?? null }
}

// Another tab or a sync may have stored something since this tab looked, so
// defaults are only written where there is still nothing.
function readOrCreateDashboard(): Promise<{ pages: Page[]; settings: Settings }> {
  return withStorageLock(async () => {
    const stored = await readDashboard()
    const changes: Record<string, unknown> = {}
    if (!stored.pages) changes.pages = [createPage('My Page', 0)]
    else if (hasRetiredWidgets(stored.pages)) changes.pages = dropRetiredWidgets(stored.pages)
    if (!stored.settings) changes.settings = createSettings()
    if (Object.keys(changes).length > 0) {
      const result = await writeItems(changes)
      if (!result.success) logger.error('Failed to save the dashboard at startup:', result.error)
    }
    await removeFromStorage(RETIRED_STORAGE_KEY)
    return { ...stored, ...changes } as { pages: Page[]; settings: Settings }
  })
}

export function useDashboard() {
  const [pages, setPagesState] = useState<Page[]>([])
  const [settings, setSettingsState] = useState<Settings>(createSettings)
  const [isReady, setIsReady] = useState(false)
  const [loadError, setLoadError] = useState<Error | null>(null)
  const [activePageId, setActivePageId] = useState<string | null>(null)
  // Handlers read and write through this ref, so an async widget callback
  // always changes the latest pages and never an old render's copy.
  const pagesRef = useRef<Page[]>(pages)
  const settingsRef = useRef(settings)
  const ownWritesRef = useRef<string[]>([])

  const setPages = useCallback((next: Page[]) => {
    pagesRef.current = next
    setPagesState(next)
  }, [])

  const setSettings = useCallback((next: Settings) => {
    settingsRef.current = next
    setSettingsState(next)
    applyTheme(next.theme)
  }, [])

  const commitPages = useCallback(
    async (update: (pages: Page[]) => Page[], deleted?: DeletedItem): Promise<boolean> => {
      const previous = pagesRef.current
      const next = update(previous)
      if (next === previous) return true
      const serialized = stableStringify(next)
      ownWritesRef.current.push(serialized)
      setPages(next)

      const result = deleted
        ? await savePagesWithTombstone(next, deleted.kind, deleted.id)
        : await pagesStorage.set(next)
      window.setTimeout(() => {
        const index = ownWritesRef.current.indexOf(serialized)
        if (index !== -1) ownWritesRef.current.splice(index, 1)
      }, OWN_WRITE_TTL_MS)
      if (result.success) return true

      logger.error('Failed to save pages, rolling back:', result.error)
      if (pagesRef.current === next) {
        setPages(previous)
      } else {
        const stored = await pagesStorage.getAll()
        if (stored.data) setPages(normalizePages(stored.data))
      }
      return false
    },
    [setPages]
  )

  const updateWidget = useCallback(
    (widgetId: string, update: (widget: Widget) => Widget) =>
      commitPages((current) => {
        if (!findWidget(current, widgetId)) return current
        const timestamp = new Date().toISOString()
        return current.map((page) =>
          page.widgets.some(({ id }) => id === widgetId)
            ? {
                ...page,
                updated_at: timestamp,
                widgets: page.widgets.map((widget) =>
                  widget.id === widgetId ? { ...update(widget), updated_at: timestamp } : widget
                ),
              }
            : page
        )
      }),
    [commitPages]
  )

  const updateLayout = useCallback(
    (pageId: string, update: (widgets: Widget[], timestamp: string) => Widget[], deleted?: DeletedItem) =>
      commitPages((current) => {
        const timestamp = new Date().toISOString()
        return current.map((page) =>
          page.id === pageId
            ? {
                ...page,
                widgets: update(page.widgets, timestamp),
                updated_at: timestamp,
                layout_updated_at: timestamp,
              }
            : page
        )
      }, deleted),
    [commitPages]
  )

  useEffect(() => {
    let isCurrent = true

    const pull = async () => {
      try {
        return await pullAndMergeFromGoogleDrive()
      } catch (error) {
        logger.error('Drive auto-pull failed at init', error)
        return false
      }
    }

    const initialize = async () => {
      void pruneTombstones().catch((error) => logger.error('Tombstone prune failed', error))

      const isNewDevice = !(await readDashboard()).pages
      // Let Drive supply the real data before a placeholder page is made, or
      // the merge would keep the placeholder next to the synced pages.
      if (isNewDevice) await pull()
      const stored = await readOrCreateDashboard()
      if (!isCurrent) return

      setPages(normalizePages(stored.pages))
      setSettings(stored.settings)
      setIsReady(true)

      if (!isNewDevice) void pull()
    }

    initialize().catch((error) => {
      if (isCurrent) setLoadError(error instanceof Error ? error : new Error(String(error)))
    })
    return () => {
      isCurrent = false
    }
  }, [setPages, setSettings])

  useEffect(() => {
    let syncTimer: number | undefined

    const scheduleAutoSync = () => {
      window.clearTimeout(syncTimer)
      syncTimer = window.setTimeout(() => {
        void syncLocalDataToGoogleDrive().catch((error) => logger.error('Google Drive auto-sync failed', error))
      }, AUTO_SYNC_DELAY_MS)
    }

    const handleChange = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
      if (area !== 'local') return
      let shouldSync = Object.keys(changes).some((key) => SEPARATE_STORE_KEY.test(key))

      if (changes.pages) {
        const next = (changes.pages.newValue ?? []) as Page[]
        const serialized = stableStringify(next)
        const ownWrite = ownWritesRef.current.indexOf(serialized)
        if (ownWrite !== -1) {
          ownWritesRef.current.splice(0, ownWrite + 1)
        }
        // A change from elsewhere may have been shown while this write waited,
        // so storage is shown again unless a newer own write is on its way.
        const isCurrent = serialized === stableStringify(pagesRef.current)
        if (!isCurrent && ownWritesRef.current.length === 0) setPages(normalizePages(next))
        shouldSync ||= serialized !== stableStringify(changes.pages.oldValue ?? [])
      }
      if (changes.settings?.newValue) {
        setSettings(changes.settings.newValue as Settings)
        shouldSync = true
      }

      // Every open tab hears the change; only the one in front uploads it.
      const isFrontTab = document.visibilityState === 'visible'
      if (shouldSync && isFrontTab) scheduleAutoSync()
    }

    chrome.storage.onChanged.addListener(handleChange)
    return () => {
      window.clearTimeout(syncTimer)
      chrome.storage.onChanged.removeListener(handleChange)
    }
  }, [setPages, setSettings])

  if (loadError) throw loadError

  // Following the page by id keeps the same page open when pages are
  // reordered, deleted or replaced by a sync.
  const activeIndex = Math.max(0, pages.findIndex(({ id }) => id === activePageId))
  const activePage: Page | undefined = pages[activeIndex]

  const actions = useMemo(() => {
    const columnCount = () => settingsRef.current.grid_columns

    return {
      addPage: async () => {
        if (pagesRef.current.length >= MAX_PAGES) return
        const page = createPage('New Page', pagesRef.current.length)
        setActivePageId(page.id)
        await commitPages((current) => [...current, page])
      },

      renamePage: (pageId: string, name: string) =>
        commitPages((current) =>
          current.map((page) =>
            page.id === pageId ? { ...page, name, updated_at: new Date().toISOString() } : page
          )
        ),

      reorderPages: (draggedId: string, targetId: string) =>
        commitPages((current) => {
          const from = current.findIndex(({ id }) => id === draggedId)
          const to = current.findIndex(({ id }) => id === targetId)
          if (from === -1 || to === -1 || from === to) return current
          const next = [...current]
          next.splice(to, 0, ...next.splice(from, 1))
          const timestamp = new Date().toISOString()
          return next.map((page, order) => ({ ...page, order, updated_at: timestamp }))
        }),

      deletePage: async (pageId: string) => {
        const current = pagesRef.current
        const index = current.findIndex(({ id }) => id === pageId)
        if (index === -1 || current.length <= 1) return
        const neighbour = current[index + 1] ?? current[index - 1]
        setActivePageId((active) => (active === pageId ? neighbour.id : active))
        const isSaved = await commitPages((latest) => latest.filter(({ id }) => id !== pageId), {
          kind: 'page',
          id: pageId,
        })
        if (isSaved) current[index].widgets.forEach((widget) => invalidateWidgetCache(widget.id))
      },

      addWidget: (pageId: string, type: WidgetType) =>
        updateLayout(pageId, (widgets, timestamp) => {
          const widget: Widget = {
            id: 'widget-' + Date.now(),
            type,
            page_id: pageId,
            column: 0,
            order: 0,
            title: widgetTypes.find((info) => info.type === type)?.name ?? type,
            config: createWidgetConfig(type),
            created_at: timestamp,
            updated_at: timestamp,
          }
          return appendToShortestColumn(widgets, widget, columnCount())
        }),

      deleteWidget: async (widgetId: string) => {
        const location = findWidget(pagesRef.current, widgetId)
        if (!location) return
        const isSaved = await updateLayout(
          location.page.id,
          (widgets) => widgets.filter(({ id }) => id !== widgetId),
          { kind: 'widget', id: widgetId }
        )
        if (isSaved) invalidateWidgetCache(widgetId)
      },

      moveWidget: (widgetId: string, targetPageId: string) =>
        commitPages((current) => {
          const location = findWidget(current, widgetId)
          if (!location || location.page.id === targetPageId) return current
          const timestamp = new Date().toISOString()
          const moved = { ...location.widget, page_id: targetPageId, updated_at: timestamp }
          return current.map((page) => {
            if (page.id !== location.page.id && page.id !== targetPageId) return page
            return {
              ...page,
              widgets:
                page.id === targetPageId
                  ? appendToShortestColumn(page.widgets, moved, columnCount())
                  : page.widgets.filter(({ id }) => id !== widgetId),
              updated_at: timestamp,
              layout_updated_at: timestamp,
            }
          })
        }),

      placeWidget: (widgetId: string, column: number, index: number) => {
        const location = findWidget(pagesRef.current, widgetId)
        if (!location) return Promise.resolve(true)
        return updateLayout(location.page.id, (widgets, timestamp) =>
          insertWidget(widgets, { ...location.widget, updated_at: timestamp }, columnCount(), column, index)
        )
      },

      cloneWidget: async (widgetId: string) => {
        const source = findWidget(pagesRef.current, widgetId)
        if (!source) return
        const cloneId = 'widget-' + Date.now()
        await copySeparateStore(source.widget, cloneId)

        // Read again after the wait, a sync or an edit may have come in.
        const location = findWidget(pagesRef.current, widgetId)
        if (!location) return
        const { page, widget } = location
        const config = structuredClone(widget.config)
        if (widget.type === 'bookmark') {
          // Bookmarks move between widgets by id, so a copy needs its own.
          const { bookmarks = [] } = config as BookmarkWidgetConfig
          bookmarks.forEach((bookmark, index) => {
            bookmark.id = `bookmark-${Date.now()}-${index}`
          })
        }

        const isSaved = await updateLayout(page.id, (widgets, timestamp) => {
          const column = getEffectiveColumn(widget.column, columnCount())
          const index = getColumnWidgets(widgets, columnCount(), column).findIndex(({ id }) => id === widgetId)
          const clone: Widget = {
            ...widget,
            id: cloneId,
            title: widget.title.slice(0, MAX_TITLE_LENGTH - COPY_SUFFIX.length) + COPY_SUFFIX,
            config,
            created_at: timestamp,
            updated_at: timestamp,
          }
          return insertWidget(widgets, clone, columnCount(), column, index + 1)
        })
        if (!isSaved && hasSeparateStore(widget.type)) await SEPARATE_STORES[widget.type].clear(cloneId)
      },

      renameWidget: (widgetId: string, title: string) =>
        updateWidget(widgetId, (widget) => ({ ...widget, title })),

      changeWidgetConfig: (widgetId: string, config: WidgetConfig, title?: string) =>
        updateWidget(widgetId, (widget) => ({
          ...widget,
          title: title ?? widget.title,
          config: { ...widget.config, ...config },
        })),

      transferBookmark: (sourceId: string, bookmark: Bookmark, targetId: string, targetIndex: number) =>
        commitPages((current) => {
          if (!findWidget(current, sourceId) || !findWidget(current, targetId)) return current
          const timestamp = new Date().toISOString()
          return current.map((page) => {
            if (!page.widgets.some(({ id }) => id === sourceId || id === targetId)) return page
            const widgets = page.widgets.map((widget) => {
              if (widget.id !== sourceId && widget.id !== targetId) return widget
              const { bookmarks = [] } = widget.config as BookmarkWidgetConfig
              const next = bookmarks.filter(({ id }) => id !== bookmark.id)
              if (widget.id === targetId) next.splice(targetIndex, 0, bookmark)
              return { ...widget, config: { ...widget.config, bookmarks: next }, updated_at: timestamp }
            })
            return { ...page, widgets, updated_at: timestamp }
          })
        }),
    }
  }, [commitPages, updateLayout, updateWidget])

  return { pages, settings, isReady, activePage, activeIndex, setActivePageId, setSettings, actions }
}
