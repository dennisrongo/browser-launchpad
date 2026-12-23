import { useCallback, useEffect, useRef, useState } from 'react'

import { getFromStorage, onStorageChanged, removeFromStorage, setToStorage } from '../services/storage'
import { makeVersionedBlob, toVersionedBlob } from '../utils/versionedBlob'

interface WidgetStoreOptions<T> {
  storageKey: string
  /** Older versions keyed the data by widget title; it is moved over on first load. */
  legacyKey: string
  initial: T
  onSaved?: (data: T) => void
}

/** Widget data that lives in its own storage key and follows changes made by other tabs or a Drive restore. */
export function useWidgetStore<T>({ storageKey, legacyKey, initial, onSaved }: WidgetStoreOptions<T>) {
  const [data, setData] = useState(initial)
  const [isLoading, setIsLoading] = useState(true)
  const [saveFailed, setSaveFailed] = useState(false)
  const dataRef = useRef(data)
  const pendingWrites = useRef<string[]>([])

  const show = useCallback((stored: unknown) => {
    dataRef.current = toVersionedBlob<T>(stored, '').data
    setData(dataRef.current)
  }, [])

  const load = useCallback(async () => {
    const current = await getFromStorage<unknown>(storageKey)
    if (current.data) {
      show(current.data)
    } else {
      const legacy = await getFromStorage<unknown>(legacyKey)
      if (legacy.data) {
        show(legacy.data)
        const { success } = await setToStorage({ [storageKey]: legacy.data })
        if (success) await removeFromStorage(legacyKey)
      }
    }
    setIsLoading(false)
  }, [storageKey, legacyKey, show])

  useEffect(() => {
    void load()
    return onStorageChanged((changes) => {
      const stored = changes[storageKey]?.newValue
      if (!stored) return
      // Changes arrive in write order. While a write of this tab is still on
      // its way, anything that arrives before it is already out of date.
      const ownWrite = pendingWrites.current.indexOf(toVersionedBlob<T>(stored, '').updatedAt)
      pendingWrites.current.splice(0, ownWrite + 1)
      if (pendingWrites.current.length === 0) show(stored)
    })
  }, [storageKey, load, show])

  const save = async (update: (current: T) => T): Promise<boolean> => {
    const blob = makeVersionedBlob(update(dataRef.current))
    pendingWrites.current.push(blob.updatedAt)
    show(blob)
    const { success } = await setToStorage({ [storageKey]: blob })
    if (success) {
      onSaved?.(blob.data)
    } else {
      pendingWrites.current.splice(pendingWrites.current.indexOf(blob.updatedAt), 1)
      await load()
    }
    setSaveFailed(!success)
    return success
  }

  return { data, isLoading, saveFailed, save }
}
