import { useRef, useState } from 'react'
import { format } from 'date-fns'

import type { Backup } from '../../utils/backup'
import type { DriveAction, GoogleDrive } from './useGoogleDrive'
import { describeAuthError } from '../../services/googleAuth'
import { createBackup, readBackup } from '../../utils/backup'
import { ConfirmDialog } from '../Dialog'
import { SettingRow } from '../FormControls'
import { ImportDialog } from './ImportDialog'

interface SyncTabProps {
  drive: GoogleDrive
  onImported: () => void
  onError: (message: string | null) => void
}

function downloadJson(content: string): void {
  const url = URL.createObjectURL(new Blob([content], { type: 'application/json' }))
  const link = document.createElement('a')
  link.href = url
  link.download = `browser-launchpad-export-${format(new Date(), 'yyyy-MM-dd')}.json`
  link.click()
  URL.revokeObjectURL(url)
}

function DriveError({ drive }: { drive: GoogleDrive }) {
  if (!drive.error || drive.busyAction) return null
  const issue = describeAuthError(drive.error, 'Google Drive')
  return (
    <div className="notice notice-error mb-2 items-center justify-between" role="alert">
      <span className="min-w-0 break-words">
        <strong className="font-medium">{issue.title}.</strong> {issue.needsReconnect ? 'Connect again to keep syncing.' : issue.raw}
      </span>
      {issue.needsReconnect && (
        <button type="button" className="btn btn-ghost btn-sm shrink-0" onClick={() => void drive.run('connect')}>
          Reconnect
        </button>
      )}
    </div>
  )
}

export function SyncTab({ drive, onImported, onError }: SyncTabProps) {
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [backup, setBackup] = useState<Backup | null>(null)
  const [confirming, setConfirming] = useState<'restore' | 'disconnect' | null>(null)
  const { isConnected, lastSyncedAt, busyAction, run } = drive

  const driveButton = (action: DriveAction, label: string, busyLabel: string, onClick?: () => void) => (
    <button
      type="button"
      className="btn btn-ghost btn-sm"
      disabled={busyAction !== null}
      onClick={onClick ?? (() => void run(action))}
    >
      {busyAction === action ? busyLabel : label}
    </button>
  )

  const confirmAction = (action: 'restore' | 'disconnect') => {
    setConfirming(null)
    void run(action)
  }

  const exportBackup = async () => {
    onError(null)
    try {
      downloadJson(await createBackup())
    } catch (error) {
      onError(`The export failed. ${error instanceof Error ? error.message : ''}`)
    }
  }

  const openBackup = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    onError(null)
    try {
      setBackup(await readBackup(file))
    } catch (error) {
      onError(error instanceof Error ? error.message : 'This file can’t be read.')
    }
  }

  return (
    <>
      <DriveError drive={drive} />
      {isConnected ? (
        <>
          <SettingRow
            label="Google Drive"
            hint={lastSyncedAt ? `Last synced ${new Date(lastSyncedAt).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}` : 'Not synced yet'}
          >
            {driveButton('sync', 'Sync now', 'Syncing...')}
          </SettingRow>
          <SettingRow label="Restore from Drive" hint="Bring back the copy that is saved in your Drive.">
            {driveButton('restore', 'Restore', 'Restoring...', () => setConfirming('restore'))}
          </SettingRow>
          <SettingRow label="Google account" hint="Also used by Google Calendar and Google Tasks.">
            {driveButton('disconnect', 'Disconnect', 'Disconnecting...', () => setConfirming('disconnect'))}
          </SettingRow>
        </>
      ) : (
        <SettingRow label="Google Drive" hint="Keep pages, widgets and settings the same on every device.">
          {isConnected === false && driveButton('connect', 'Connect', 'Connecting...')}
        </SettingRow>
      )}

      <div className="divider">
        <SettingRow label="Export" hint="Save pages, widgets and settings to a file.">
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => void exportBackup()}>
            Export
          </button>
        </SettingRow>
        <SettingRow label="Import" hint="Open a file you exported before.">
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => fileInputRef.current?.click()}>
            Choose file
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept=".json"
            className="hidden"
            aria-label="Backup file"
            onChange={(event) => void openBackup(event)}
          />
        </SettingRow>
      </div>

      {backup && <ImportDialog backup={backup} onCancel={() => setBackup(null)} onImported={onImported} />}

      {confirming === 'restore' && (
        <ConfirmDialog
          title="Restore from Drive?"
          confirmLabel="Restore"
          onCancel={() => setConfirming(null)}
          onConfirm={() => confirmAction('restore')}
        >
          Pages and widgets from Drive are added to this device, and where both have the same widget the newest version
          stays. Theme and layout are replaced by the ones in Drive.
        </ConfirmDialog>
      )}

      {confirming === 'disconnect' && (
        <ConfirmDialog
          title="Disconnect Google?"
          confirmLabel="Disconnect"
          danger
          onCancel={() => setConfirming(null)}
          onConfirm={() => confirmAction('disconnect')}
        >
          Drive sync stops, and Google Calendar and Google Tasks widgets have to be connected again. Nothing is deleted
          from this device or from your Drive.
        </ConfirmDialog>
      )}
    </>
  )
}
