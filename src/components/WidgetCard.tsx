import { memo, useMemo, useRef, useState } from 'react'
import { Copy, EllipsisVertical, MoveRight, Pencil, Plus, Settings, Trash2 } from 'lucide-react'

import type {
  Bookmark,
  BookmarkWidgetConfig,
  CalendarWidgetConfig,
  ClockWidgetConfig,
  GoogleTasksWidgetConfig,
  KanbanWidgetConfig,
  NotesWidgetConfig,
  PomodoroWidgetConfig,
  TodoWidgetConfig,
  WeatherWidgetConfig,
  Widget,
  WidgetConfig,
  XTimelineWidgetConfig,
} from '../types'
import { WidgetErrorBoundary } from './ErrorBoundary'
import { Menu } from './Menu'
import type { MenuItem } from './Menu'
import { WidgetSlotsContext } from './WidgetSlots'
import { MAX_TITLE_LENGTH } from '../utils/constants'
import { BookmarkWidget } from '../widgets/BookmarkWidget'
import { CalendarWidget } from '../widgets/CalendarWidget'
import { ClockWidget } from '../widgets/ClockWidget'
import { GoogleTasksWidget } from '../widgets/GoogleTasksWidget'
import { KanbanWidget } from '../widgets/KanbanWidget'
import { NotesWidget } from '../widgets/NotesWidget'
import { PomodoroWidget } from '../widgets/PomodoroWidget'
import { TodoWidget } from '../widgets/TodoWidget'
import { WeatherWidget } from '../widgets/WeatherWidget'
import { XTimelineWidget } from '../widgets/XTimelineWidget'

interface WidgetCardProps {
  widget: Widget
  index?: number
  onEdit: (widgetId: string) => void
  onRename: (widgetId: string, title: string) => void
  onClone: (widgetId: string) => void
  onMove: (widgetId: string) => void
  onDelete: (widgetId: string) => void
  onConfigChange: (widgetId: string, config: WidgetConfig) => void
  onBookmarkTransfer: (
    sourceWidgetId: string,
    bookmark: Bookmark,
    targetWidgetId: string,
    targetIndex: number
  ) => void
  onDragStart: (widgetId: string) => void
  onDragEnd: () => void
  isDragging?: boolean
  isCollapsed?: boolean
}

type WidgetBodyProps = Pick<
  WidgetCardProps,
  'widget' | 'onEdit' | 'onConfigChange' | 'onBookmarkTransfer'
> & {
  showAddBookmark: boolean
  onAddBookmarkClose: () => void
}

function WidgetBody({
  widget,
  onEdit,
  onConfigChange,
  onBookmarkTransfer,
  showAddBookmark,
  onAddBookmarkClose,
}: WidgetBodyProps) {
  const { id, title, config } = widget
  const handleConfigChange = (next: WidgetConfig) => onConfigChange(id, next)

  switch (widget.type) {
    case 'clock':
      return <ClockWidget config={config as ClockWidgetConfig} />
    case 'bookmark':
      return (
        <BookmarkWidget
          widgetId={id}
          config={config as BookmarkWidgetConfig}
          onConfigChange={handleConfigChange}
          onBookmarkTransfer={(sourceId, bookmark, index) => onBookmarkTransfer(sourceId, bookmark, id, index)}
          showAddForm={showAddBookmark}
          onAddFormClose={onAddBookmarkClose}
        />
      )
    case 'weather':
      return (
        <WeatherWidget
          widgetId={id}
          config={config as WeatherWidgetConfig}
          onConfigure={() => onEdit(id)}
        />
      )
    case 'todo':
      return (
        <TodoWidget
          title={title}
          widgetId={id}
          config={config as TodoWidgetConfig}
          onConfigChange={handleConfigChange}
        />
      )
    case 'pomodoro':
      return (
        <PomodoroWidget
          widgetId={id}
          config={config as PomodoroWidgetConfig}
          onConfigChange={handleConfigChange}
        />
      )
    case 'calendar':
      return (
        <CalendarWidget
          widgetId={id}
          config={config as CalendarWidgetConfig}
          onConfigChange={handleConfigChange}
        />
      )
    case 'notes':
      return (
        <NotesWidget
          title={title}
          widgetId={id}
          config={config as NotesWidgetConfig}
          onConfigChange={handleConfigChange}
        />
      )
    case 'x-timeline':
      return <XTimelineWidget widgetId={id} config={config as XTimelineWidgetConfig} />
    case 'kanban':
      return (
        <KanbanWidget config={config as KanbanWidgetConfig} onConfigChange={handleConfigChange} />
      )
    case 'google-tasks':
      return (
        <GoogleTasksWidget
          widgetId={id}
          config={config as GoogleTasksWidgetConfig}
          onConfigChange={handleConfigChange}
        />
      )
    default:
      return (
        <div className="empty">
          <p className="empty-title">Unknown widget type</p>
          <p className="empty-text">This widget was made with a newer version. Update the extension to see it.</p>
        </div>
      )
  }
}

function WidgetCardComponent({
  widget,
  index = 0,
  onEdit,
  onRename,
  onClone,
  onMove,
  onDelete,
  onConfigChange,
  onBookmarkTransfer,
  onDragStart,
  onDragEnd,
  isDragging = false,
  isCollapsed = false,
}: WidgetCardProps) {
  const [isMenuOpen, setIsMenuOpen] = useState(false)
  const [showAddBookmark, setShowAddBookmark] = useState(false)
  const [draftTitle, setDraftTitle] = useState<string | null>(null)
  const [subtitle, setSubtitle] = useState<HTMLElement | null>(null)
  const [actions, setActions] = useState<HTMLElement | null>(null)
  const cardRef = useRef<HTMLElement>(null)
  const menuButtonRef = useRef<HTMLButtonElement>(null)
  const slots = useMemo(() => ({ subtitle, actions }), [subtitle, actions])
  const isRenaming = draftTitle !== null

  const finishRename = (save: boolean) => {
    const title = draftTitle?.trim()
    if (save && title && title !== widget.title) onRename(widget.id, title)
    setDraftTitle(null)
  }

  const menuItems: MenuItem[] = [
    ...(widget.type === 'bookmark'
      ? [{ label: 'Add bookmark', icon: <Plus size={14} />, onSelect: () => setShowAddBookmark(true) }]
      : []),
    {
      label: 'Configure',
      icon: <Settings size={14} />,
      separatorBefore: widget.type === 'bookmark',
      onSelect: () => onEdit(widget.id),
    },
    { label: 'Rename', icon: <Pencil size={14} />, onSelect: () => setDraftTitle(widget.title) },
    { label: 'Move', icon: <MoveRight size={14} />, onSelect: () => onMove(widget.id) },
    { label: 'Clone', icon: <Copy size={14} />, onSelect: () => onClone(widget.id) },
    {
      label: 'Delete',
      icon: <Trash2 size={14} />,
      danger: true,
      separatorBefore: true,
      onSelect: () => onDelete(widget.id),
    },
  ]

  return (
    <article
      ref={cardRef}
      style={{ '--i': index + 1 } as React.CSSProperties}
      className={[
        'widget',
        isCollapsed && 'widget-card-collapsed',
        isDragging && 'widget-dragging',
      ]
        .filter(Boolean)
        .join(' ')}
    >
      <div
        className={`widget-head ${isRenaming ? '' : 'cursor-grab active:cursor-grabbing'}`}
        draggable={!isRenaming}
        onDragStart={(event) => {
          event.stopPropagation()
          event.dataTransfer.effectAllowed = 'move'
          event.dataTransfer.setData('text/plain', widget.id)
          const card = cardRef.current
          if (card) {
            const rect = card.getBoundingClientRect()
            event.dataTransfer.setDragImage(card, event.clientX - rect.left, event.clientY - rect.top)
          }
          onDragStart(widget.id)
        }}
        onDragEnd={(event) => {
          event.stopPropagation()
          onDragEnd()
        }}
      >
        {isRenaming ? (
          <input
            type="text"
            className="input mr-2 !h-6 !rounded-chip !px-1.5 font-semibold"
            value={draftTitle}
            maxLength={MAX_TITLE_LENGTH}
            aria-label="Widget title"
            autoFocus
            onFocus={(event) => event.target.select()}
            onChange={(event) => setDraftTitle(event.target.value)}
            onBlur={() => finishRename(true)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') finishRename(true)
              if (event.key === 'Escape') finishRename(false)
            }}
          />
        ) : (
          <h2 className="widget-title min-w-0">
            <span className="truncate" title={widget.title} onDoubleClick={() => setDraftTitle(widget.title)}>
              {widget.title}
            </span>
            <span ref={setSubtitle} className="widget-subtitle truncate empty:hidden" />
          </h2>
        )}
        <div className="flex shrink-0 items-center gap-0.5">
          <span ref={setActions} className="contents" />
          <button
            ref={menuButtonRef}
            type="button"
            className="widget-menu"
            title="Widget options"
            aria-label={`${widget.title} options`}
            aria-haspopup="menu"
            aria-expanded={isMenuOpen}
            onClick={() => setIsMenuOpen((open) => !open)}
          >
            <EllipsisVertical size={14} />
          </button>
        </div>
      </div>

      {isMenuOpen && (
        <Menu
          anchorRef={menuButtonRef}
          items={menuItems}
          label={`${widget.title} options`}
          onClose={() => setIsMenuOpen(false)}
        />
      )}

      <div className={`widget-content ${isCollapsed ? 'widget-content-collapsed' : ''}`}>
        <WidgetSlotsContext.Provider value={slots}>
          <WidgetErrorBoundary>
            <WidgetBody
              widget={widget}
              onEdit={onEdit}
              onConfigChange={onConfigChange}
              onBookmarkTransfer={onBookmarkTransfer}
              showAddBookmark={showAddBookmark}
              onAddBookmarkClose={() => setShowAddBookmark(false)}
            />
          </WidgetErrorBoundary>
        </WidgetSlotsContext.Provider>
      </div>
    </article>
  )
}

export const WidgetCard = memo(WidgetCardComponent)
