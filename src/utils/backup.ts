import type { BookmarkWidgetConfig, Page, Settings, TombstoneStore, Widget, WidgetConfig, WidgetType } from '../types'
import { preparePagesForSync } from '../services/googleDriveSync'
import { widgetAuxKeys, withStorageLock } from '../services/storage'
import { TOMBSTONE_KEY } from '../services/tombstones'
import { createWidgetConfig } from './defaults'
import { isRetiredWidget } from './retiredWidgets'
import { sanitizeSettings } from './settings'
import { makeVersionedBlob, toVersionedBlob } from './versionedBlob'
import { widgetTypes } from './widgetTypes'

export type ImportMode = 'merge' | 'replace'

export interface Backup {
  exportDate: string | null
  pages: Page[]
  settings: Settings | null
  /** Notes, to-dos and Pomodoro history by storage key. */
  widgetData: Record<string, unknown>
  skippedBookmarks: number
  skippedChats: number
}

interface StoredData extends Record<string, unknown> {
  pages?: Page[]
  settings?: Settings
  [TOMBSTONE_KEY]?: TombstoneStore
}

const BACKUP_VERSION = '1.0.0'
const MAX_FILE_SIZE = 50 * 1024 * 1024
const WIDGET_DATA_PREFIXES = [widgetAuxKeys.notes(''), widgetAuxKeys.todo(''), widgetAuxKeys.pomodoroHistory('')]

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const pickWidgetData = (data: Record<string, unknown>): Record<string, unknown> =>
  Object.fromEntries(
    Object.entries(data).filter(([key]) => WIDGET_DATA_PREFIXES.some((prefix) => key.startsWith(prefix)))
  )

const getWidgetDataKeys = ({ id, title }: Widget): string[] => [
  widgetAuxKeys.notes(id),
  widgetAuxKeys.notesLegacy(title),
  widgetAuxKeys.todo(id),
  widgetAuxKeys.todoLegacy(title),
  widgetAuxKeys.pomodoroHistory(id),
]

export async function createBackup(): Promise<string> {
  const stored: StoredData = await chrome.storage.local.get(null)
  const { pages = [], settings } = stored
  const data = {
    ...pickWidgetData(stored),
    pages: preparePagesForSync(pages),
    settings,
  }
  return JSON.stringify({ version: BACKUP_VERSION, exportDate: new Date().toISOString(), data }, null, 2)
}

const hasWebAddress = (bookmark: unknown): boolean =>
  isRecord(bookmark) && typeof bookmark.url === 'string' && /^https?:\/\//i.test(bookmark.url)

function parsePages(value: unknown[]): Pick<Backup, 'pages' | 'skippedBookmarks' | 'skippedChats'> {
  const now = new Date().toISOString()
  const usedIds = new Set<string>()
  let skippedBookmarks = 0
  let skippedChats = 0

  const parseId = (id: unknown, owner: string): string => {
    if (typeof id !== 'string' || !id) throw new Error(`${owner} in this file has no id.`)
    const uniqueId = usedIds.has(id) ? `${id}-${crypto.randomUUID()}` : id
    usedIds.add(uniqueId)
    return uniqueId
  }

  const parseConfig = (type: WidgetType, value: unknown): WidgetConfig => {
    if (!isRecord(value)) return createWidgetConfig(type)
    const config = value as unknown as WidgetConfig
    if (type !== 'bookmark' || !Array.isArray(value.bookmarks)) return config
    const bookmarks = (config as BookmarkWidgetConfig).bookmarks.filter(hasWebAddress)
    skippedBookmarks += value.bookmarks.length - bookmarks.length
    return { ...config, bookmarks }
  }

  const parseWidget = (widget: unknown, index: number, pageId: string, pageName: string): Widget => {
    if (!isRecord(widget)) throw new Error(`Page “${pageName}” in this file has a broken widget.`)
    const info = widgetTypes.find(({ type }) => type === widget.type)
    if (!info) throw new Error(`Page “${pageName}” in this file has a widget of the unknown type “${widget.type}”.`)
    return {
      created_at: now,
      column: 0,
      order: index,
      ...widget,
      id: parseId(widget.id, `A widget on page “${pageName}”`),
      type: info.type,
      title: typeof widget.title === 'string' ? widget.title : info.name,
      page_id: pageId,
      config: parseConfig(info.type, widget.config),
      updated_at: now,
    }
  }

  const pages = value.map((page, order): Page => {
    if (!isRecord(page) || typeof page.name !== 'string' || !Array.isArray(page.widgets)) {
      throw new Error(`Page ${order + 1} in this file is broken.`)
    }
    const { name } = page
    const widgets = page.widgets.filter((widget) => !isRetiredWidget(widget))
    skippedChats += page.widgets.length - widgets.length
    const id = parseId(page.id, `Page “${name}”`)
    return {
      created_at: now,
      ...page,
      id,
      name,
      order,
      widgets: widgets.map((widget, index) => parseWidget(widget, index, id, name)),
      updated_at: now,
      layout_updated_at: now,
    }
  })

  return { pages, skippedBookmarks, skippedChats }
}

export async function readBackup(file: File): Promise<Backup> {
  if (file.size > MAX_FILE_SIZE) throw new Error('This file is too large to be a Launchpad backup.')

  let content: unknown
  try {
    content = JSON.parse(await file.text())
  } catch {
    throw new Error('This file can’t be read. Choose a JSON file exported from Launchpad.')
  }

  if (!isRecord(content) || typeof content.version !== 'string' || !isRecord(content.data)) {
    throw new Error('This file is not a Launchpad backup.')
  }
  if (!content.version.startsWith('1.')) {
    throw new Error(`This backup has version ${content.version}, which this version of Launchpad can’t read.`)
  }

  const { pages, settings } = content.data
  if (!Array.isArray(pages) && !isRecord(settings)) {
    throw new Error('This backup is empty.')
  }

  return {
    exportDate: typeof content.exportDate === 'string' ? content.exportDate : null,
    ...parsePages(Array.isArray(pages) ? pages : []),
    settings: isRecord(settings) ? sanitizeSettings(settings) : null,
    widgetData: pickWidgetData(content.data),
  }
}

/** Adds the pages and widgets that are missing and leaves everything else as it is. */
function mergePages(currentPages: Page[], importedPages: Page[]): Page[] {
  const currentWidgetIds = new Set(currentPages.flatMap(({ widgets }) => widgets.map(({ id }) => id)))
  const additions = importedPages.map((page) => ({
    ...page,
    widgets: page.widgets.filter(({ id }) => !currentWidgetIds.has(id)),
  }))

  const extended = currentPages.map((page) => {
    const addition = additions.find(({ id }) => id === page.id)
    if (!addition?.widgets.length) return page
    const added = addition.widgets.map((widget) => ({ ...widget, order: widget.order + page.widgets.length }))
    return {
      ...page,
      widgets: [...page.widgets, ...added],
      updated_at: addition.updated_at,
      layout_updated_at: addition.layout_updated_at,
    }
  })
  const newPages = additions.filter(({ id }) => !currentPages.some((page) => page.id === id))
  return [...extended, ...newPages.map((page, index) => ({ ...page, order: currentPages.length + index }))]
}

// Drive sync keeps whatever has the newest time and deletes whatever has a
// tombstone, so an import has to look like an edit that was made just now.
function updateTombstones(tombstones: TombstoneStore, previous: Page[], pages: Page[], now: string): TombstoneStore {
  const next = { ...tombstones }
  previous.forEach(({ id, widgets }) => {
    next[id] = { kind: 'page', id, deletedAt: now }
    widgets.forEach((widget) => {
      next[widget.id] = { kind: 'widget', id: widget.id, deletedAt: now }
    })
  })
  pages.forEach(({ id, widgets }) => {
    delete next[id]
    widgets.forEach((widget) => delete next[widget.id])
  })
  return next
}

async function writeBackup(backup: Backup, mode: ImportMode): Promise<void> {
  const now = new Date().toISOString()
  const current: StoredData = await chrome.storage.local.get(null)
  const currentPages = current.pages ?? []
  const isReplacing = mode === 'replace' && backup.pages.length > 0
  const pages = isReplacing ? backup.pages : mergePages(currentPages, backup.pages)

  const currentDataKeys = currentPages.flatMap(({ widgets }) => widgets.flatMap(getWidgetDataKeys))
  const widgetData = Object.fromEntries(
    Object.entries(backup.widgetData)
      .filter(([key]) => isReplacing || !currentDataKeys.includes(key))
      .map(([key, value]) => [key, makeVersionedBlob(toVersionedBlob(value, now).data, now)])
  )

  const settings = mode === 'replace' ? backup.settings ?? current.settings : current.settings ?? backup.settings

  await chrome.storage.local.set({
    ...widgetData,
    pages,
    ...(settings && { settings }),
    [TOMBSTONE_KEY]: updateTombstones(current[TOMBSTONE_KEY] ?? {}, currentPages, pages, now),
  })
  if (isReplacing) await chrome.storage.local.remove(currentDataKeys.filter((key) => !(key in widgetData)))
}

export function importBackup(backup: Backup, mode: ImportMode): Promise<void> {
  return withStorageLock(() => writeBackup(backup, mode))
}
