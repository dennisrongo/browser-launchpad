import { useEffect, useState } from 'react'

import { getFromStorage } from '../services/storage'

/** The value of a storage key, kept up to date. Null until it is loaded. */
export function useStorageValue<T>(key: string): [T | null, (value: T) => void] {
  const [value, setValue] = useState<T | null>(null)

  useEffect(() => {
    let isCurrent = true
    void getFromStorage<T>(key).then(({ data }) => {
      if (isCurrent) setValue(data)
    })
    const handleChange = (changes: Record<string, chrome.storage.StorageChange>) => {
      if (changes[key]) setValue((changes[key].newValue as T | undefined) ?? null)
    }
    chrome.storage.local.onChanged.addListener(handleChange)
    return () => {
      isCurrent = false
      chrome.storage.local.onChanged.removeListener(handleChange)
    }
  }, [key])

  return [value, setValue]
}
