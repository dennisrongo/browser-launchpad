import { useEffect, useMemo, useRef, useState } from 'react'
import { Search, X } from 'lucide-react'

import type { Bookmark, BookmarkWidgetConfig, Page } from '../types'
import { BookmarkIcon } from './BookmarkIcon'
import { isDialogOpen } from './Dialog'
import { isEditableTarget } from '../utils/isEditableTarget'

const MAX_RESULTS = 20
const IS_MAC = /mac/i.test(navigator.platform)

interface SearchResult {
  key: string
  bookmark: Bookmark
  pageName: string
}

const isHttpUrl = (url: string) => /^https?:\/\//i.test(url)

function getDomain(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return url
  }
}

function findBookmarks(pages: Page[], query: string): SearchResult[] {
  const needle = query.toLowerCase()
  if (!needle) return []
  return pages
    .flatMap((page) =>
      page.widgets
        .filter(({ type }) => type === 'bookmark')
        .flatMap((widget) =>
          ((widget.config as BookmarkWidgetConfig).bookmarks ?? []).map((bookmark) => ({
            key: `${widget.id}-${bookmark.id}`,
            bookmark,
            pageName: page.name,
          }))
        )
    )
    .filter(({ bookmark }) => `${bookmark.title}\n${bookmark.url}`.toLowerCase().includes(needle))
    .slice(0, MAX_RESULTS)
}

function HighlightedText({ text, query }: { text: string; query: string }) {
  const start = text.toLowerCase().indexOf(query.toLowerCase())
  if (start === -1) return <>{text}</>
  const end = start + query.length
  return (
    <>
      {text.slice(0, start)}
      <mark className="bg-transparent text-accent-ink">{text.slice(start, end)}</mark>
      {text.slice(end)}
    </>
  )
}

export function SearchBookmarks({ pages }: { pages: Page[] }) {
  const [query, setQuery] = useState('')
  const [isOpen, setIsOpen] = useState(false)
  const [activeIndex, setActiveIndex] = useState(0)
  const containerRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLDivElement>(null)

  const trimmedQuery = query.trim()
  const results = useMemo(() => findBookmarks(pages, trimmedQuery), [pages, trimmedQuery])
  const selectedIndex = Math.min(activeIndex, Math.max(0, results.length - 1))
  const showPanel = isOpen && trimmedQuery !== ''

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      const isShortcut = event.key.toLowerCase() === 'k' && (event.metaKey || event.ctrlKey) && !event.altKey && !event.shiftKey
      const isSlash = event.key === '/' && !isEditableTarget(event.target)
      if ((!isShortcut && !isSlash) || isDialogOpen()) return
      event.preventDefault()
      inputRef.current?.focus()
      inputRef.current?.select()
    }
    const handlePointerDown = (event: PointerEvent) => {
      if (!containerRef.current?.contains(event.target as Node)) setIsOpen(false)
    }

    window.addEventListener('keydown', handleKeyDown)
    document.addEventListener('pointerdown', handlePointerDown)
    return () => {
      window.removeEventListener('keydown', handleKeyDown)
      document.removeEventListener('pointerdown', handlePointerDown)
    }
  }, [])

  useEffect(() => {
    listRef.current?.children[selectedIndex]?.scrollIntoView({ block: 'nearest' })
  }, [selectedIndex])

  const handleKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === 'Escape') {
      if (query) setQuery('')
      else inputRef.current?.blur()
      return
    }
    if (results.length === 0) return
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      setActiveIndex((selectedIndex + 1) % results.length)
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      setActiveIndex((selectedIndex - 1 + results.length) % results.length)
    } else if (event.key === 'Enter') {
      event.preventDefault()
      const { url } = results[selectedIndex].bookmark
      if (isHttpUrl(url)) window.open(url, '_blank', 'noopener,noreferrer')
    }
  }

  return (
    <div ref={containerRef} className="search-wrap" role="search">
      <Search size={14} strokeWidth={1.75} aria-hidden="true" />
      <input
        ref={inputRef}
        type="search"
        className="search-input"
        placeholder="Search bookmarks"
        aria-label="Search bookmarks"
        role="combobox"
        aria-expanded={showPanel}
        aria-controls="bookmark-search-results"
        aria-activedescendant={showPanel && results.length > 0 ? `bookmark-search-${selectedIndex}` : undefined}
        autoComplete="off"
        value={query}
        onFocus={() => setIsOpen(true)}
        onChange={(event) => {
          setQuery(event.target.value)
          setActiveIndex(0)
          setIsOpen(true)
        }}
        onKeyDown={handleKeyDown}
      />
      {query ? (
        <button
          type="button"
          className="icon-btn absolute right-1.5"
          aria-label="Clear search"
          onClick={() => {
            setQuery('')
            inputRef.current?.focus()
          }}
        >
          {/* The wrapper positions its direct svg children, so this one is nested. */}
          <X size={14} className="!static" />
        </button>
      ) : (
        <span className="kbd-hint" aria-hidden="true">
          {IS_MAC ? '⌘K' : 'Ctrl K'}
        </span>
      )}

      <span className="sr-only" role="status">
        {showPanel && results.length > 0 ? `${results.length} bookmarks found` : ''}
      </span>

      {showPanel && (
        <div className="menu !absolute left-0 right-0 top-full mt-1.5">
          {results.length === 0 ? (
            <p className="px-2 py-3 text-center text-sm text-ink-secondary">No bookmarks match “{trimmedQuery}”</p>
          ) : (
            <div
              ref={listRef}
              id="bookmark-search-results"
              role="listbox"
              aria-label="Bookmarks"
              className="scrollbar-thin max-h-80 overflow-y-auto"
            >
              {results.map(({ key, bookmark, pageName }, index) => (
                <a
                  key={key}
                  id={`bookmark-search-${index}`}
                  href={isHttpUrl(bookmark.url) ? bookmark.url : undefined}
                  target="_blank"
                  rel="noopener noreferrer"
                  role="option"
                  tabIndex={-1}
                  aria-selected={index === selectedIndex}
                  onMouseMove={() => setActiveIndex(index)}
                  className={`menu-item !cursor-pointer ${index === selectedIndex ? 'bg-subtle' : ''}`}
                >
                  <BookmarkIcon url={bookmark.url} title={bookmark.title} icon={bookmark.icon} size={20} />
                  <span className="min-w-0 flex-1 truncate">
                    <HighlightedText text={bookmark.title} query={trimmedQuery} />
                    <span className="ml-2 text-xs font-normal text-ink-muted">{getDomain(bookmark.url)}</span>
                  </span>
                  <span className="chip chip-tag max-w-24 truncate">{pageName}</span>
                </a>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
