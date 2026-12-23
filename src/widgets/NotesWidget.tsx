import { useState } from 'react'
import { Pencil } from 'lucide-react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'

import type { NotesWidgetConfig } from '../types'
import { WidgetActions, WidgetSubtitle } from '../components/WidgetSlots'
import { widgetAuxKeys } from '../services/storage'
import { useWidgetStore } from './useWidgetStore'

const NOTE_TYPOGRAPHY = [
  'prose-headings:mb-1 prose-headings:mt-3 prose-headings:font-semibold prose-h1:text-md prose-h2:text-base prose-h3:text-sm',
  'prose-p:my-1.5 prose-ul:my-1 prose-ol:my-1 prose-li:my-0 prose-pre:my-2',
  '[&_.task-list-item]:list-none',
  '[&>:first-child]:mt-0 [&>:last-child]:mb-0',
].join(' ')

interface NotesWidgetProps {
  title: string
  widgetId: string
  config: NotesWidgetConfig
  onConfigChange?: (newConfig: NotesWidgetConfig) => void
}

interface Draft {
  text: string
  /** The saved note when editing began, to notice changes made elsewhere. */
  base: string
}

// Switching pages unmounts the widget; its draft is still there on return.
const unsavedDrafts = new Map<string, Draft>()

export function NotesWidget({ title, widgetId, config, onConfigChange }: NotesWidgetProps) {
  const { data, isLoading, saveFailed, save } = useWidgetStore<NotesWidgetConfig>({
    storageKey: widgetAuxKeys.notes(widgetId),
    legacyKey: widgetAuxKeys.notesLegacy(title),
    initial: config,
    onSaved: onConfigChange,
  })
  const [draft, setDraftState] = useState<Draft | null>(() => unsavedDrafts.get(widgetId) ?? null)
  const content = data.content ?? ''

  if (isLoading) return <div className="skeleton h-[148px]" />

  const setDraft = (next: Draft | null) => {
    if (next) unsavedDrafts.set(widgetId, next)
    else unsavedDrafts.delete(widgetId)
    setDraftState(next)
  }

  const startEditing = () => setDraft({ text: content, base: content })

  const saveDraft = async (text: string) => {
    if (text === content || (await save(() => ({ content: text })))) setDraft(null)
  }

  if (draft) {
    return (
      <>
        <WidgetSubtitle>Markdown</WidgetSubtitle>
        <textarea
          className="notes-area max-h-[60vh] [field-sizing:content]"
          placeholder="Write your note in Markdown..."
          aria-label="Note"
          value={draft.text}
          autoFocus
          onChange={(event) => setDraft({ ...draft, text: event.target.value })}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) void saveDraft(draft.text)
          }}
        />
        {content !== draft.base && (
          <p className="notice notice-warn mt-2" role="status">
            This note was changed in another tab. Save keeps your version, Cancel shows the other one.
          </p>
        )}
        {saveFailed && (
          <p className="notice notice-error mt-2" role="alert">
            The note could not be saved. Try again.
          </p>
        )}
        <div className="mt-2 flex justify-end gap-1.5">
          <button type="button" className="btn btn-plain btn-sm" onClick={() => setDraft(null)}>
            Cancel
          </button>
          <button type="button" className="btn btn-primary btn-sm" onClick={() => void saveDraft(draft.text)}>
            Save
          </button>
        </div>
      </>
    )
  }

  return (
    <>
      <WidgetSubtitle>Markdown</WidgetSubtitle>
      <WidgetActions>
        <button type="button" className="icon-btn" title="Edit note" aria-label="Edit note" onClick={startEditing}>
          <Pencil size={13} />
        </button>
      </WidgetActions>
      <div className="notes-area flex flex-col" onDoubleClick={startEditing}>
        {content.trim() ? (
          <div className={`markdown prose prose-sm ${NOTE_TYPOGRAPHY}`}>
            <ReactMarkdown remarkPlugins={[remarkGfm]}>{content}</ReactMarkdown>
          </div>
        ) : (
          <div className="empty">
            <p className="empty-title">No note yet</p>
            <button type="button" className="link text-xs" onClick={startEditing}>
              Write one
            </button>
          </div>
        )}
      </div>
    </>
  )
}
