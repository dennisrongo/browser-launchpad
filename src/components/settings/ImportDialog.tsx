import { useState } from 'react'
import { format } from 'date-fns'

import type { Backup, ImportMode } from '../../utils/backup'
import { importBackup } from '../../utils/backup'
import { Dialog } from '../Dialog'

interface ImportDialogProps {
  backup: Backup
  onCancel: () => void
  onImported: () => void
}

const MODES: { id: ImportMode; name: string; description: string }[] = [
  {
    id: 'merge',
    name: 'Merge',
    description: 'Adds the pages and widgets you don’t have. Everything you have now stays as it is.',
  },
  {
    id: 'replace',
    name: 'Replace',
    description: 'Deletes your current pages and widgets, then uses the pages and settings from the file.',
  },
]

const count = (amount: number, noun: string): string => `${amount} ${noun}${amount === 1 ? '' : 's'}`

export function ImportDialog({ backup, onCancel, onImported }: ImportDialogProps) {
  const [mode, setMode] = useState<ImportMode>('merge')
  const [isImporting, setIsImporting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const { pages, exportDate, skippedBookmarks, skippedChats } = backup
  const widgetCount = pages.reduce((total, { widgets }) => total + widgets.length, 0)
  const exportedAt = exportDate && !Number.isNaN(Date.parse(exportDate)) ? new Date(exportDate) : null

  const handleImport = async () => {
    setIsImporting(true)
    setError(null)
    try {
      await importBackup(backup, mode)
      onImported()
    } catch (reason) {
      setError(`Nothing was imported. ${reason instanceof Error ? reason.message : ''}`)
      setIsImporting(false)
    }
  }

  return (
    <Dialog
      title="Import backup"
      onClose={() => {
        if (!isImporting) onCancel()
      }}
      footer={
        <>
          <button type="button" className="btn btn-ghost" onClick={onCancel} disabled={isImporting}>
            Cancel
          </button>
          <button
            type="button"
            className={`btn ${mode === 'replace' ? 'btn-danger' : 'btn-primary'}`}
            onClick={() => void handleImport()}
            disabled={isImporting}
          >
            {isImporting ? 'Importing...' : 'Import'}
          </button>
        </>
      }
    >
      <p className="pb-3 text-sm text-ink-secondary">
        {count(pages.length, 'page')} and {count(widgetCount, 'widget')}
        {exportedAt && `, exported ${format(exportedAt, 'd MMM yyyy')}`}
      </p>
      <div className="flex flex-col gap-2">
        {MODES.map(({ id, name, description }) => (
          <button
            key={id}
            type="button"
            aria-pressed={mode === id}
            onClick={() => setMode(id)}
            className={`panel px-3 py-2.5 text-left ${mode === id ? 'border-ink' : 'hover:border-line-btn'}`}
          >
            <span className="block text-sm font-medium text-ink">{name}</span>
            <span className="field-hint mt-0.5 block">{description}</span>
          </button>
        ))}
      </div>
      {skippedBookmarks > 0 && (
        <p className="notice notice-warn mt-2">
          {count(skippedBookmarks, 'bookmark')} without a web address will be left out.
        </p>
      )}
      {skippedChats > 0 && (
        <p className="notice notice-warn mt-2">
          {count(skippedChats, 'AI Chat widget')} will be left out. Launchpad no longer has AI Chat.
        </p>
      )}
      {error && (
        <p className="notice notice-error mt-2" role="alert">
          {error}
        </p>
      )}
    </Dialog>
  )
}
