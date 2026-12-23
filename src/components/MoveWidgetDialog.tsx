import { ChevronRight } from 'lucide-react'

import type { Page } from '../types'
import { Dialog } from './Dialog'

interface MoveWidgetDialogProps {
  pages: Page[]
  currentPageId: string
  onSelect: (pageId: string) => void
  onCancel: () => void
}

export function MoveWidgetDialog({ pages, currentPageId, onSelect, onCancel }: MoveWidgetDialogProps) {
  const availablePages = pages.filter((page) => page.id !== currentPageId)

  return (
    <Dialog title="Move widget" onClose={onCancel} width={380}>
      {availablePages.length === 0 ? (
        <div className="empty">
          <p className="empty-title">No other pages</p>
          <p className="empty-text">Add a page first, then move this widget to it.</p>
        </div>
      ) : (
        <div className="flex flex-col gap-1.5">
          {availablePages.map((page) => (
            <button
              key={page.id}
              type="button"
              onClick={() => onSelect(page.id)}
              className="bm-tile !flex-row !justify-between !px-3 text-left text-sm font-medium text-ink"
            >
              <span className="truncate">{page.name}</span>
              <ChevronRight size={14} className="shrink-0 text-ink-muted" />
            </button>
          ))}
        </div>
      )}
    </Dialog>
  )
}
