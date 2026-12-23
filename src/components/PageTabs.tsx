import { useEffect, useRef, useState } from 'react'
import { GripVertical, Pencil, Plus, Trash2 } from 'lucide-react'

import type { Page } from '../types'
import { MAX_TITLE_LENGTH } from '../utils/constants'
import { MAX_PAGES } from '../utils/defaults'

interface PageTabsProps {
  pages: Page[]
  activeIndex: number
  isEditMode: boolean
  onSelect: (pageId: string) => void
  onAdd: () => void
  onRename: (pageId: string, name: string) => void
  onDelete: (pageId: string) => void
  onReorder: (draggedId: string, targetId: string) => void
}

export function PageTabs({
  pages,
  activeIndex,
  isEditMode,
  onSelect,
  onAdd,
  onRename,
  onDelete,
  onReorder,
}: PageTabsProps) {
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null)
  const [draggedId, setDraggedId] = useState<string | null>(null)
  const [dragOverId, setDragOverId] = useState<string | null>(null)
  const navRef = useRef<HTMLElement>(null)
  const isFull = pages.length >= MAX_PAGES

  useEffect(() => {
    navRef.current?.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [activeIndex])

  const finishRename = (save: boolean) => {
    const name = renaming?.name.trim()
    if (save && renaming && name) onRename(renaming.id, name)
    setRenaming(null)
  }

  return (
    <nav ref={navRef} className={isEditMode ? 'page-tabs-edit' : 'page-tabs'} aria-label="Pages">
      {pages.map((page, index) => {
        const isActive = index === activeIndex

        if (renaming?.id === page.id) {
          return (
            <input
              key={page.id}
              type="text"
              className="input !h-8 !w-32 shrink-0"
              value={renaming.name}
              maxLength={MAX_TITLE_LENGTH}
              aria-label="Page name"
              autoFocus
              onFocus={(event) => event.target.select()}
              onChange={(event) => setRenaming({ id: page.id, name: event.target.value })}
              onBlur={() => finishRename(true)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') finishRename(true)
                if (event.key === 'Escape') finishRename(false)
              }}
            />
          )
        }

        const tab = (
          <button
            type="button"
            className={`page-tab ${isActive ? 'active' : ''}`}
            aria-current={isActive ? 'page' : undefined}
            onClick={() => onSelect(page.id)}
            onDoubleClick={isEditMode ? () => setRenaming({ id: page.id, name: page.name }) : undefined}
          >
            {page.name}
          </button>
        )
        if (!isEditMode) return <div key={page.id}>{tab}</div>

        return (
          <div
            key={page.id}
            draggable
            onDragStart={(event) => {
              event.dataTransfer.effectAllowed = 'move'
              event.dataTransfer.setData('text/plain', page.name)
              setDraggedId(page.id)
            }}
            onDragOver={(event) => {
              if (!draggedId) return
              event.preventDefault()
              setDragOverId(page.id)
            }}
            onDragLeave={() => setDragOverId(null)}
            onDrop={(event) => {
              event.preventDefault()
              if (draggedId && draggedId !== page.id) onReorder(draggedId, page.id)
              setDragOverId(null)
            }}
            onDragEnd={() => {
              setDraggedId(null)
              setDragOverId(null)
            }}
            className={`flex shrink-0 cursor-grab items-center rounded-cell border pr-1 active:cursor-grabbing ${
              dragOverId === page.id && draggedId !== page.id ? 'border-accent' : 'border-line'
            } ${draggedId === page.id ? 'opacity-50' : ''}`}
          >
            <GripVertical size={12} className="ml-1.5 text-ink-muted" aria-hidden="true" />
            {tab}
            <button
              type="button"
              className="icon-btn"
              title="Rename page"
              aria-label={`Rename ${page.name}`}
              onClick={() => setRenaming({ id: page.id, name: page.name })}
            >
              <Pencil size={12} />
            </button>
            {pages.length > 1 && (
              <button
                type="button"
                className="icon-btn danger"
                title="Delete page"
                aria-label={`Delete ${page.name}`}
                onClick={() => onDelete(page.id)}
              >
                <Trash2 size={12} />
              </button>
            )}
          </div>
        )
      })}
      {isEditMode && (
        <button
          type="button"
          className="btn btn-plain btn-sm shrink-0"
          onClick={onAdd}
          disabled={isFull}
          title={isFull ? `You can have up to ${MAX_PAGES} pages` : 'Add a new page'}
        >
          <Plus size={14} />
          Add page
        </button>
      )}
    </nav>
  )
}
