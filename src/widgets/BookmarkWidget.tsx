import { useEffect, useRef, useState } from 'react'

import { EllipsisVertical, Pencil, Trash2 } from 'lucide-react'

import type { Bookmark, BookmarkWidgetConfig } from '../types'

import { BookmarkIcon } from '../components/BookmarkIcon'
import { ConfirmDialog } from '../components/Dialog'
import { Menu } from '../components/Menu'
import { BookmarkDialog } from './bookmarks/BookmarkDialog'
import type { BookmarkDraft } from './bookmarks/BookmarkDialog'
import { fetchPageTitle, getSiteName, toHttpUrl } from './bookmarks/bookmarkUrl'

const BOOKMARK_MIME = 'application/x-bookmark'

interface BookmarkWidgetProps {
  widgetId: string
  config: BookmarkWidgetConfig
  onConfigChange?: (newConfig: BookmarkWidgetConfig) => void
  onBookmarkTransfer?: (sourceWidgetId: string, bookmark: Bookmark, targetIndex: number) => void
  showAddForm?: boolean
  onAddFormClose?: () => void
}

interface DragPayload {
  sourceWidgetId: string
  bookmark: Bookmark
}

interface BookmarkTileProps {
  bookmark: Bookmark
  widgetId: string
  dropEdge: 'before' | 'after' | null
  onEdit: () => void
  onDelete: () => void
}

function BookmarkTile({ bookmark, widgetId, dropEdge, onEdit, onDelete }: BookmarkTileProps) {
  const [isMenuOpen, setIsMenuOpen] = useState(false)
  const [isDragging, setIsDragging] = useState(false)
  const menuButtonRef = useRef<HTMLButtonElement>(null)
  const { url, title, icon } = bookmark
  const href = toHttpUrl(url)

  return (
    <div
      data-bookmark-id={bookmark.id}
      draggable
      className={`group relative min-w-0 ${isDragging ? 'opacity-50' : ''}`}
      onDragStart={(event) => {
        const payload: DragPayload = { sourceWidgetId: widgetId, bookmark }
        event.dataTransfer.effectAllowed = 'move'
        event.dataTransfer.setData(BOOKMARK_MIME, JSON.stringify(payload))
        setIsDragging(true)
      }}
      onDragEnd={() => setIsDragging(false)}
    >
      {dropEdge && (
        <span
          className={`pointer-events-none absolute inset-y-0 w-0.5 rounded-tile bg-accent ${
            dropEdge === 'before' ? '-left-1.5' : '-right-1.5'
          }`}
          aria-hidden="true"
        />
      )}
      <a
        className="bm-tile h-full"
        href={href ?? undefined}
        target="_blank"
        rel="noopener noreferrer"
        draggable={false}
        title={href ? `${title}\n${url}` : `${title}\nThis address cannot be opened: ${url}`}
      >
        <BookmarkIcon url={url} title={title} icon={icon} />
        <span className="bm-label w-full truncate text-center">{title}</span>
      </a>
      <button
        ref={menuButtonRef}
        type="button"
        className="icon-btn absolute right-0.5 top-0.5 !h-5 !w-5 opacity-0 focus-visible:opacity-100 group-hover:opacity-100 aria-expanded:opacity-100 [@media(hover:none)]:opacity-100"
        title="Edit or delete"
        aria-label={`${title} options`}
        aria-haspopup="menu"
        aria-expanded={isMenuOpen}
        onClick={() => setIsMenuOpen((open) => !open)}
      >
        <EllipsisVertical size={12} />
      </button>
      {isMenuOpen && (
        <Menu
          anchorRef={menuButtonRef}
          label={`${title} options`}
          onClose={() => setIsMenuOpen(false)}
          items={[
            { label: 'Edit', icon: <Pencil size={14} />, onSelect: onEdit },
            { label: 'Delete', icon: <Trash2 size={14} />, danger: true, separatorBefore: true, onSelect: onDelete },
          ]}
        />
      )}
    </div>
  )
}

const isBookmarkDrag = (event: React.DragEvent) => event.dataTransfer.types.includes(BOOKMARK_MIME)

// The first tile in reading order that the pointer is in front of.
function getDropIndex({ currentTarget, clientX, clientY }: React.DragEvent): number {
  const tiles = Array.from(currentTarget.querySelectorAll('[data-bookmark-id]'))
  const index = tiles.findIndex((tile) => {
    const { top, bottom, left, width } = tile.getBoundingClientRect()
    return clientY < top || (clientY <= bottom && clientX < left + width / 2)
  })
  return index === -1 ? tiles.length : index
}

export function BookmarkWidget({
  widgetId,
  config,
  onConfigChange,
  onBookmarkTransfer,
  showAddForm = false,
  onAddFormClose,
}: BookmarkWidgetProps) {
  const [isAdding, setIsAdding] = useState(false)
  const [editing, setEditing] = useState<Bookmark | null>(null)
  const [deleting, setDeleting] = useState<Bookmark | null>(null)
  const [dropIndex, setDropIndex] = useState<number | null>(null)
  const bookmarks = config.bookmarks ?? []
  const latestRef = useRef<Bookmark[] | null>(null)

  useEffect(() => {
    latestRef.current = config.bookmarks ?? []
    return () => {
      latestRef.current = null
    }
  }, [config.bookmarks])

  const save = (next: Bookmark[]) => onConfigChange?.({ bookmarks: next })

  // Without a title the site name is shown until the page's own title is known.
  const fillInTitle = async (id: string, url: string, placeholder: string) => {
    const title = await fetchPageTitle(url)
    const isUntouched = (bookmark: Bookmark) =>
      bookmark.id === id && bookmark.url === url && bookmark.title === placeholder
    if (!title || !latestRef.current?.some(isUntouched)) return
    save(latestRef.current.map((bookmark) => (isUntouched(bookmark) ? { ...bookmark, title } : bookmark)))
  }

  const closeAddForm = () => {
    setIsAdding(false)
    onAddFormClose?.()
  }

  const handleSubmit = ({ url, title }: BookmarkDraft) => {
    const id = editing?.id ?? 'bookmark-' + Date.now()
    const changes = { url, title: title || getSiteName(url) }
    save(
      editing
        ? bookmarks.map((bookmark) => (bookmark.id === id ? { ...bookmark, ...changes } : bookmark))
        : [...bookmarks, { id, ...changes }]
    )
    if (!title) void fillInTitle(id, url, changes.title)
    if (editing) setEditing(null)
    else closeAddForm()
  }

  const handleDrop = (event: React.DragEvent) => {
    if (!isBookmarkDrag(event)) return
    event.preventDefault()
    event.stopPropagation()
    setDropIndex(null)

    const { sourceWidgetId, bookmark } = JSON.parse(event.dataTransfer.getData(BOOKMARK_MIME)) as DragPayload
    const index = getDropIndex(event)
    if (sourceWidgetId !== widgetId) {
      onBookmarkTransfer?.(sourceWidgetId, bookmark, index)
      return
    }
    const from = bookmarks.findIndex(({ id }) => id === bookmark.id)
    if (from === -1 || index === from || index === from + 1) return
    const next = [...bookmarks]
    const [moved] = next.splice(from, 1)
    next.splice(index > from ? index - 1 : index, 0, moved)
    save(next)
  }

  const getDropEdge = (index: number) => {
    if (dropIndex === index) return 'before'
    return dropIndex === bookmarks.length && index === bookmarks.length - 1 ? 'after' : null
  }

  return (
    <div
      className="flex flex-1 flex-col"
      onDragOver={(event) => {
        if (!isBookmarkDrag(event)) return
        event.preventDefault()
        event.stopPropagation()
        event.dataTransfer.dropEffect = 'move'
        setDropIndex(getDropIndex(event))
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDropIndex(null)
      }}
      onDrop={handleDrop}
    >
      {bookmarks.length === 0 ? (
        <div className={`empty rounded-inner ${dropIndex === null ? '' : 'bg-accent-bg'}`}>
          <p className="empty-title">{dropIndex === null ? 'No bookmarks yet' : 'Drop here'}</p>
          <p className="empty-text">Add a link, or drag one here from another widget.</p>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setIsAdding(true)}>
            Add bookmark
          </button>
        </div>
      ) : (
        <div className="bookmarks-grid !grid-cols-[repeat(auto-fill,minmax(max(72px,calc((100%-31px)/4)),1fr))]">
          {bookmarks.map((bookmark, index) => (
            <BookmarkTile
              key={bookmark.id}
              bookmark={bookmark}
              widgetId={widgetId}
              dropEdge={getDropEdge(index)}
              onEdit={() => setEditing(bookmark)}
              onDelete={() => setDeleting(bookmark)}
            />
          ))}
        </div>
      )}

      {(showAddForm || isAdding) && <BookmarkDialog onSubmit={handleSubmit} onClose={closeAddForm} />}
      {editing && <BookmarkDialog bookmark={editing} onSubmit={handleSubmit} onClose={() => setEditing(null)} />}
      {deleting && (
        <ConfirmDialog
          title="Delete bookmark"
          confirmLabel="Delete"
          danger
          onConfirm={() => {
            save(bookmarks.filter(({ id }) => id !== deleting.id))
            setDeleting(null)
          }}
          onCancel={() => setDeleting(null)}
        >
          <span className="[overflow-wrap:anywhere]">{deleting.title}</span> will be removed. This cannot be undone.
        </ConfirmDialog>
      )}
    </div>
  )
}
