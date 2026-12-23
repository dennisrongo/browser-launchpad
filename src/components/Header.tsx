import type { ReactNode } from 'react'
import { Check, LayoutGrid, Plus, Settings } from 'lucide-react'

import type { Page } from '../types'
import { SearchBookmarks } from './SearchBookmarks'

interface HeaderProps {
  pages: Page[]
  isEditMode: boolean
  onEditToggle: () => void
  onSettingsClick: () => void
  onAddWidget: () => void
  children: ReactNode
}

export function Header({ pages, isEditMode, onEditToggle, onSettingsClick, onAddWidget, children }: HeaderProps) {
  const EditIcon = isEditMode ? Check : LayoutGrid

  return (
    <header className="topbar">
      <div className="topbar-inner">
        <div className="topbar-left">
          <span className="brand">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <path d="M5 6.5L12 3L19 6.5V12.5L12 16L5 12.5V6.5Z" fill="currentColor" />
              <path d="M5 14.5L12 18L19 14.5V17.5L12 21L5 17.5V14.5Z" fill="currentColor" opacity="0.45" />
            </svg>
            <span className="brand-name">Launchpad</span>
          </span>
          {children}
        </div>

        <SearchBookmarks pages={pages} />

        <div className="topbar-right">
          <button
            type="button"
            className="btn btn-ghost"
            onClick={onEditToggle}
            aria-label={isEditMode ? 'Done, exit edit mode' : 'Edit pages'}
            aria-pressed={isEditMode}
            title={isEditMode ? 'Exit edit mode' : 'Add, rename and reorder pages'}
          >
            <EditIcon size={14} strokeWidth={1.75} />
            <span className="btn-label">{isEditMode ? 'Done' : 'Edit pages'}</span>
          </button>
          <button
            type="button"
            className="btn btn-ghost"
            onClick={onSettingsClick}
            aria-label="Open settings"
            title="Settings"
          >
            <Settings size={14} strokeWidth={1.75} />
            <span className="btn-label">Settings</span>
          </button>
          <button type="button" className="btn btn-primary" onClick={onAddWidget} aria-label="Add widget">
            <Plus size={14} strokeWidth={2} />
            <span className="btn-label">Add widget</span>
          </button>
        </div>
      </div>
    </header>
  )
}
