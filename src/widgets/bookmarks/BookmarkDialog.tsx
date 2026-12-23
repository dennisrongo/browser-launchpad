import { useId, useRef, useState } from 'react'

import { RefreshCw } from 'lucide-react'

import type { Bookmark } from '../../types'

import { Dialog } from '../../components/Dialog'
import { fetchPageTitle, toHttpUrl } from './bookmarkUrl'

export interface BookmarkDraft {
  url: string
  title: string
}

interface BookmarkDialogProps {
  bookmark?: Bookmark
  onSubmit: (draft: BookmarkDraft) => void
  onClose: () => void
}

export function BookmarkDialog({ bookmark, onSubmit, onClose }: BookmarkDialogProps) {
  const [url, setUrl] = useState(bookmark?.url ?? '')
  const [title, setTitle] = useState(bookmark?.title ?? '')
  const [hasUrlError, setHasUrlError] = useState(false)
  const [fetchStatus, setFetchStatus] = useState<'idle' | 'busy' | 'failed'>('idle')
  const lastRequestRef = useRef(0)
  const formId = useId()
  const urlErrorId = useId()

  const fillInTitle = async () => {
    const address = toHttpUrl(url)
    if (!address) return
    const request = ++lastRequestRef.current
    setFetchStatus('busy')
    const fetched = await fetchPageTitle(address)
    if (request !== lastRequestRef.current) return
    setFetchStatus(fetched ? 'idle' : 'failed')
    // A title typed while the page was loading wins.
    if (fetched) setTitle((current) => (current === title ? fetched : current))
  }

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault()
    const address = toHttpUrl(url)
    if (address) onSubmit({ url: address, title: title.trim() })
    else setHasUrlError(true)
  }

  return (
    <Dialog
      title={bookmark ? 'Edit bookmark' : 'Add bookmark'}
      onClose={onClose}
      width={380}
      footer={
        <>
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" form={formId} className="btn btn-primary">
            {bookmark ? 'Save' : 'Add'}
          </button>
        </>
      }
    >
      <form id={formId} className="flex flex-col gap-3" onSubmit={handleSubmit} noValidate>
        <label className="field">
          <span className="field-label">URL</span>
          <input
            type="url"
            className="input"
            value={url}
            placeholder="https://example.com"
            aria-invalid={hasUrlError}
            aria-describedby={hasUrlError ? urlErrorId : undefined}
            autoFocus
            onChange={(event) => {
              lastRequestRef.current++
              setFetchStatus('idle')
              setUrl(event.target.value)
              setHasUrlError(false)
            }}
            onBlur={() => {
              if (!title) void fillInTitle()
            }}
          />
          {hasUrlError && (
            <span id={urlErrorId} className="field-error" role="alert">
              Enter a web address, for example https://example.com
            </span>
          )}
        </label>
        <div className="field">
          <label className="field-label" htmlFor={`${formId}-title`}>
            Title
          </label>
          <div className="flex items-center gap-1.5">
            <input
              id={`${formId}-title`}
              type="text"
              className="input"
              value={title}
              placeholder="Page title"
              onChange={(event) => setTitle(event.target.value)}
            />
            <button
              type="button"
              className="icon-btn"
              title="Get the title from the page"
              aria-label="Get the title from the page"
              disabled={fetchStatus === 'busy' || !toHttpUrl(url)}
              onClick={() => void fillInTitle()}
            >
              <RefreshCw size={14} className={fetchStatus === 'busy' ? 'animate-spin' : ''} />
            </button>
          </div>
          <span className="field-hint" role="status">
            {fetchStatus === 'busy'
              ? 'Getting the title...'
              : fetchStatus === 'failed'
                ? 'The page gave no title.'
                : 'Leave empty to use the title of the page.'}
          </span>
        </div>
      </form>
    </Dialog>
  )
}
