import type { Page, Settings } from '../types'
import { logger } from '../utils/logger'

/**
 * Chrome Storage Service
 *
 * This service provides a consistent interface for all data operations using Chrome Storage API.
 * All data must be stored using chrome.storage.local to ensure persistence across browser sessions.
 *
 * IMPORTANT: No in-memory storage, mock data, or temporary variables for persistent data.
 */

// Generic types for storage operations
export type StorageResult<T> = {
  data: T | null
  error: string | null
}

export type StorageWriteResult = { success: boolean; error: string | null }

/**
 * Get data from Chrome storage
 * @param keys - Storage key(s) to retrieve
 * @returns Promise with storage result
 */
export function getFromStorage<T>(keys: string | string[] | Record<string, unknown>): Promise<StorageResult<T>> {
  return new Promise((resolve) => {
    try {
      chrome.storage.local.get(keys, (result) => {
        if (chrome.runtime.lastError) {
          logger.error('Chrome storage get error:', chrome.runtime.lastError.message)
          resolve({ data: null, error: chrome.runtime.lastError.message ?? null })
          return
        }

        // Handle different key formats
        let data: T | null = null
        if (typeof keys === 'string') {
          data = (result as Record<string, T>)[keys] ?? null
        } else if (Array.isArray(keys)) {
          data = result as T
        } else {
          data = result as T
        }

        resolve({ data, error: null })
      })
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : 'Unknown error'
      logger.error('Chrome storage get exception:', errorMessage)
      resolve({ data: null, error: errorMessage })
    }
  })
}

/**
 * Runs one read-modify-write at a time, across all tabs and the service worker.
 * Locks do not nest: inside the task write with writeItems, never with setToStorage or updateStorage.
 */
export async function withStorageLock<T>(task: () => Promise<T>): Promise<T> {
  return navigator.locks.request('launchpad-storage', task)
}

/**
 * Set data in Chrome storage. Waits for a Drive merge that is being written,
 * so the merge can never overwrite an edit it has not seen.
 * @param items - Key-value pairs to store
 * @returns Promise with success status
 */
export function setToStorage(items: Record<string, unknown>): Promise<StorageWriteResult> {
  return withStorageLock(() => writeItems(items))
}

/** Changes one stored value based on its current value. */
export function updateStorage<T>(key: string, update: (current: T | null) => T): Promise<StorageWriteResult> {
  return withStorageLock(async () => {
    const { data, error } = await getFromStorage<T>(key)
    return error ? { success: false, error } : writeItems({ [key]: update(data) })
  })
}

/** Writes without the lock: only for use inside withStorageLock. */
export function writeItems(items: Record<string, unknown>): Promise<StorageWriteResult> {
  return new Promise((resolve) => {
    try {
      chrome.storage.local.set(items, () => {
        if (chrome.runtime.lastError) {
          logger.error('Chrome storage set error:', chrome.runtime.lastError.message)
          resolve({ success: false, error: chrome.runtime.lastError.message ?? null })
          return
        }

        // Verify write by reading back
        chrome.storage.local.get(Object.keys(items), (result) => {
          if (chrome.runtime.lastError) {
            logger.error('Chrome storage verification error:', chrome.runtime.lastError.message)
            resolve({ success: false, error: chrome.runtime.lastError.message ?? null })
            return
          }

          logger.info('Storage write verified:', result)
          resolve({ success: true, error: null })
        })
      })
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : 'Unknown error'
      logger.error('Chrome storage set exception:', errorMessage)
      resolve({ success: false, error: errorMessage })
    }
  })
}

/**
 * Remove data from Chrome storage
 * @param keys - Storage key(s) to remove
 * @returns Promise with success status
 */
export function removeFromStorage(keys: string | string[]): Promise<StorageWriteResult> {
  return new Promise((resolve) => {
    try {
      chrome.storage.local.remove(keys, () => {
        if (chrome.runtime.lastError) {
          logger.error('Chrome storage remove error:', chrome.runtime.lastError.message)
          resolve({ success: false, error: chrome.runtime.lastError.message ?? null })
          return
        }

        logger.info('Storage removed:', keys)
        resolve({ success: true, error: null })
      })
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : 'Unknown error'
      logger.error('Chrome storage remove exception:', errorMessage)
      resolve({ success: false, error: errorMessage })
    }
  })
}

/**
 * Listen to storage changes
 * @param callback - Function to call when storage changes
 * @returns Function to unsubscribe from changes
 */
export function onStorageChanged(
  callback: (changes: { [key: string]: chrome.storage.StorageChange }) => void
): () => void {
  const listener = (
    changes: { [key: string]: chrome.storage.StorageChange },
    areaName: string
  ) => {
    if (areaName === 'local') {
      callback(changes)
    }
  }

  chrome.storage.onChanged.addListener(listener)

  // Return unsubscribe function
  return () => {
    chrome.storage.onChanged.removeListener(listener)
  }
}

export const pagesStorage = {
  getAll: () => getFromStorage<Page[]>('pages'),
  set: (pages: Page[]) => setToStorage({ pages }),
}

export const settingsStorage = {
  get: () => getFromStorage<Settings>('settings'),
  set: (settings: Settings) => setToStorage({ settings }),
}

// Full chrome.storage keys for per-widget auxiliary data (notes content,
// todo lists, pomodoro history). Single source of truth for the key
// strings - they are stored-data formats shared with Drive sync, so the
// produced formats must not change.
export const widgetAuxKeys = {
  notes: (widgetId: string) => `notes-notes-${widgetId}`,
  notesLegacy: (widgetTitle: string) => `notes-notes-${widgetTitle}`,
  todo: (widgetId: string) => `todo-list-todo-widget-${widgetId}`,
  todoLegacy: (widgetTitle: string) => `todo-list-todo-widget-${widgetTitle}`,
  pomodoroHistory: (widgetId: string) => `pomodoro-history-${widgetId}`,
}

export const todoListStorage = {
  get: <T = unknown>(widgetId: string): Promise<StorageResult<T>> =>
    getFromStorage<T>(widgetAuxKeys.todo(widgetId)),
  set: (widgetId: string, config: unknown): Promise<StorageWriteResult> =>
    setToStorage({ [widgetAuxKeys.todo(widgetId)]: config }),
  clear: (widgetId: string): Promise<StorageWriteResult> =>
    removeFromStorage(widgetAuxKeys.todo(widgetId)),
}

export const pomodoroHistoryStorage = {
  get: <T = unknown>(widgetId: string): Promise<StorageResult<T>> =>
    getFromStorage<T>(widgetAuxKeys.pomodoroHistory(widgetId)),
  set: (widgetId: string, history: unknown): Promise<StorageWriteResult> =>
    setToStorage({ [widgetAuxKeys.pomodoroHistory(widgetId)]: history }),
  clear: (widgetId: string): Promise<StorageWriteResult> =>
    removeFromStorage(widgetAuxKeys.pomodoroHistory(widgetId)),
}

export const notesStorage = {
  get: <T = unknown>(widgetId: string): Promise<StorageResult<T>> =>
    getFromStorage<T>(widgetAuxKeys.notes(widgetId)),
  set: (widgetId: string, config: unknown): Promise<StorageWriteResult> =>
    setToStorage({ [widgetAuxKeys.notes(widgetId)]: config }),
  clear: (widgetId: string): Promise<StorageWriteResult> =>
    removeFromStorage(widgetAuxKeys.notes(widgetId)),
}
