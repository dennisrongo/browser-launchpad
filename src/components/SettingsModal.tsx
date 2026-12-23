import { useState } from 'react'

import type { Settings } from '../types'
import { useStorageValue } from '../hooks/useStorageValue'
import { settingsStorage } from '../services/storage'
import { createSettings } from '../utils/defaults'
import { Dialog } from './Dialog'
import { AboutTab } from './settings/AboutTab'
import { AppearanceTab } from './settings/AppearanceTab'
import { SyncTab } from './settings/SyncTab'
import { useGoogleDrive } from './settings/useGoogleDrive'

const TABS = [
  { id: 'appearance', label: 'Appearance' },
  { id: 'sync', label: 'Sync and backup' },
  { id: 'about', label: 'About' },
] as const

type SettingsTab = (typeof TABS)[number]['id']

interface SettingsModalProps {
  onClose: () => void
  onSettingsChange: (settings: Settings) => void
}

export function SettingsModal({ onClose, onSettingsChange }: SettingsModalProps) {
  const [activeTab, setActiveTab] = useState<SettingsTab>('appearance')
  const [settings, setSettings] = useStorageValue<Settings>('settings')
  const [error, setError] = useState<string | null>(null)
  const drive = useGoogleDrive()

  const show = (next: Settings) => {
    setSettings(next)
    onSettingsChange(next)
  }

  const changeSettings = async (changes: Partial<Settings>) => {
    if (!settings) return
    const next = { ...settings, ...changes, updated_at: new Date().toISOString() }
    show(next)
    const result = await settingsStorage.set(next)
    setError(result.success ? null : 'Your change could not be saved.')
    if (!result.success) show(settings)
  }

  const resetSettings = () => {
    const { theme, grid_columns, grid_gap } = createSettings()
    return changeSettings({ theme, grid_columns, grid_gap })
  }

  return (
    <Dialog
      title="Settings"
      closeLabel="Close settings"
      width={680}
      onClose={onClose}
      footer={
        <>
          <span className="meta mr-auto">Changes are saved as you make them.</span>
          <button type="button" className="btn btn-primary" onClick={onClose}>
            Done
          </button>
        </>
      }
    >
      <div className="flex flex-col gap-4 sm:min-h-[400px] sm:flex-row sm:gap-6">
        <nav
          className="scrollbar-hide flex shrink-0 gap-1 overflow-x-auto sm:w-36 sm:flex-col"
          aria-label="Settings sections"
        >
          {TABS.map(({ id, label }) => (
            <button
              key={id}
              type="button"
              className={`page-tab shrink-0 whitespace-nowrap text-left ${activeTab === id ? 'active' : ''}`}
              aria-current={activeTab === id ? 'true' : undefined}
              onClick={() => {
                setActiveTab(id)
                setError(null)
              }}
            >
              {label}
            </button>
          ))}
        </nav>
        <div className="min-w-0 flex-1">
          {error && (
            <p className="notice notice-error mb-2" role="alert">
              {error}
            </p>
          )}
          {activeTab === 'appearance' && settings && (
            <AppearanceTab settings={settings} onChange={(changes) => void changeSettings(changes)} />
          )}
          {activeTab === 'sync' && <SyncTab drive={drive} onImported={onClose} onError={setError} />}
          {activeTab === 'about' && <AboutTab onReset={() => void resetSettings()} />}
        </div>
      </div>
    </Dialog>
  )
}
