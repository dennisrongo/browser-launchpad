import { Fragment, useRef, useState } from 'react'
import { ArrowRight, EllipsisVertical, Pencil, Plus, Trash2, X } from 'lucide-react'

import type { KanbanCard, KanbanColumn, KanbanWidgetConfig } from '../types'
import { ConfirmDialog } from '../components/Dialog'
import { Menu } from '../components/Menu'
import { WidgetActions } from '../components/WidgetSlots'

interface KanbanWidgetProps {
  config: KanbanWidgetConfig
  onConfigChange: (newConfig: KanbanWidgetConfig) => void
}

interface DropTarget {
  columnId: string
  index: number
}

const REVEAL = 'opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 aria-expanded:opacity-100'

const sortByOrder = <T extends { order: number }>(entries: T[]) => [...entries].sort((a, b) => a.order - b.order)

const nextOrder = (entries: { order: number }[]) => Math.max(-1, ...entries.map(({ order }) => order)) + 1

interface TitleFormProps {
  label: string
  initial?: string
  submitLabel: string
  onSubmit: (title: string) => void
  onClose: () => void
}

function TitleForm({ label, initial = '', submitLabel, onSubmit, onClose }: TitleFormProps) {
  const [title, setTitle] = useState(initial)

  return (
    <form
      className="flex flex-col gap-1.5"
      onSubmit={(event) => {
        event.preventDefault()
        if (!title.trim()) return
        onSubmit(title.trim())
        onClose()
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape') onClose()
      }}
    >
      <input
        className="input !h-7 !px-2 text-xs"
        placeholder={label}
        aria-label={label}
        value={title}
        autoFocus
        onChange={(event) => setTitle(event.target.value)}
      />
      <div className="flex items-center gap-1">
        <button type="submit" className="btn btn-ghost btn-sm flex-1">
          {submitLabel}
        </button>
        <button type="button" className="icon-btn" title="Cancel" aria-label="Cancel" onClick={onClose}>
          <X size={13} />
        </button>
      </div>
    </form>
  )
}

interface CardProps {
  card: KanbanCard
  otherColumns: KanbanColumn[]
  isDragging: boolean
  onDragStart: () => void
  onDragEnd: () => void
  onEdit: () => void
  onMove: (columnId: string) => void
  onDelete: () => void
}

function Card({ card, otherColumns, isDragging, onDragStart, onDragEnd, onEdit, onMove, onDelete }: CardProps) {
  const [isMenuOpen, setIsMenuOpen] = useState(false)
  const menuButtonRef = useRef<HTMLButtonElement>(null)

  return (
    <div
      className={`kanban-card group relative cursor-grab active:cursor-grabbing ${isDragging ? 'opacity-40' : ''}`}
      draggable
      onDragStart={(event) => {
        event.dataTransfer.effectAllowed = 'move'
        onDragStart()
      }}
      onDragEnd={onDragEnd}
      onDoubleClick={onEdit}
    >
      <span className="[overflow-wrap:anywhere]">{card.title}</span>
      <button
        ref={menuButtonRef}
        type="button"
        className={`icon-btn absolute right-1 top-1 bg-surface ${REVEAL}`}
        title="Card options"
        aria-label={`Options for ${card.title}`}
        aria-haspopup="menu"
        aria-expanded={isMenuOpen}
        onClick={() => setIsMenuOpen((open) => !open)}
      >
        <EllipsisVertical size={12} />
      </button>
      {isMenuOpen && (
        <Menu
          anchorRef={menuButtonRef}
          label={`Options for ${card.title}`}
          onClose={() => setIsMenuOpen(false)}
          items={[
            { label: 'Edit', icon: <Pencil size={14} />, onSelect: onEdit },
            ...otherColumns.map((column) => ({
              label: `Move to ${column.title}`,
              icon: <ArrowRight size={14} />,
              onSelect: () => onMove(column.id),
            })),
            { label: 'Delete', icon: <Trash2 size={14} />, danger: true, separatorBefore: true, onSelect: onDelete },
          ]}
        />
      )}
    </div>
  )
}

const DropLine = () => <div className="-my-[4.5px] h-0.5 shrink-0 rounded-tile bg-accent" />

export function KanbanWidget({ config, onConfigChange }: KanbanWidgetProps) {
  const [addingCardTo, setAddingCardTo] = useState<string | null>(null)
  const [isAddingColumn, setIsAddingColumn] = useState(false)
  const [editingCardId, setEditingCardId] = useState<string | null>(null)
  const [columnToDelete, setColumnToDelete] = useState<KanbanColumn | null>(null)
  const [draggedId, setDraggedId] = useState<string | null>(null)
  const [dropTarget, setDropTarget] = useState<DropTarget | null>(null)

  const cards = config.cards ?? []
  const columns = sortByOrder(config.columns ?? [])
  const cardsIn = (columnId: string) => sortByOrder(cards.filter((card) => card.columnId === columnId))

  const save = (changes: Partial<KanbanWidgetConfig>) => onConfigChange({ ...config, ...changes })

  const addCard = (columnId: string, title: string) => {
    const timestamp = new Date().toISOString()
    const card: KanbanCard = {
      id: crypto.randomUUID(),
      title,
      columnId,
      order: nextOrder(cardsIn(columnId)),
      createdAt: timestamp,
      updatedAt: timestamp,
    }
    save({ cards: [...cards, card] })
  }

  const renameCard = (cardId: string, title: string) =>
    save({
      cards: cards.map((card) =>
        card.id === cardId ? { ...card, title, updatedAt: new Date().toISOString() } : card
      ),
    })

  /** `index` is the position among the column's other cards. */
  const moveCard = (cardId: string, columnId: string, index: number) => {
    const card = cards.find(({ id }) => id === cardId)
    if (!card) return
    const target = cardsIn(columnId).filter(({ id }) => id !== cardId)
    target.splice(index, 0, { ...card, columnId, updatedAt: new Date().toISOString() })
    save({
      cards: [
        ...cards.filter(({ id }) => !target.some((placed) => placed.id === id)),
        ...target.map((placed, order) => ({ ...placed, order })),
      ],
    })
  }

  const addColumn = (title: string) =>
    save({ columns: [...columns, { id: crypto.randomUUID(), title, order: nextOrder(columns) }] })

  const deleteColumn = (columnId: string) => {
    save({
      columns: columns.filter(({ id }) => id !== columnId),
      cards: cards.filter((card) => card.columnId !== columnId),
    })
    setColumnToDelete(null)
  }

  const endDrag = () => {
    setDraggedId(null)
    setDropTarget(null)
  }

  const handleDragOver = (event: React.DragEvent, columnId: string) => {
    if (!draggedId) return
    event.preventDefault()
    event.dataTransfer.dropEffect = 'move'
    const others = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('[data-card-id]')).filter(
      (element) => element.dataset.cardId !== draggedId
    )
    const before = others.findIndex((element) => {
      const rect = element.getBoundingClientRect()
      return event.clientY < rect.top + rect.height / 2
    })
    const index = before === -1 ? others.length : before
    if (dropTarget?.columnId !== columnId || dropTarget.index !== index) setDropTarget({ columnId, index })
  }

  const handleDrop = (event: React.DragEvent) => {
    if (!draggedId || !dropTarget) return
    event.preventDefault()
    moveCard(draggedId, dropTarget.columnId, dropTarget.index)
    endDrag()
  }

  if (columns.length === 0 && !isAddingColumn) {
    return (
      <div className="empty">
        <p className="empty-title">No columns yet</p>
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => setIsAddingColumn(true)}>
          Add column
        </button>
      </div>
    )
  }

  const deleteCount = columnToDelete ? cardsIn(columnToDelete.id).length : 0

  return (
    <>
      <WidgetActions>
        <button
          type="button"
          className="icon-btn"
          title="Add column"
          aria-label="Add column"
          onClick={() => setIsAddingColumn(true)}
        >
          <Plus size={14} />
        </button>
      </WidgetActions>

      <div
        className="kanban-board overflow-x-auto scrollbar-thin"
        style={{ gridTemplateColumns: `repeat(${columns.length + (isAddingColumn ? 1 : 0)}, minmax(130px, 1fr))` }}
        onDrop={handleDrop}
      >
        {columns.map((column) => {
          const columnCards = cardsIn(column.id)
          const others = columnCards.filter(({ id }) => id !== draggedId)
          const dropIndex = dropTarget?.columnId === column.id ? dropTarget.index : -1

          return (
            <section
              key={column.id}
              className="kanban-col group/column"
              aria-label={column.title}
              onDragOver={(event) => handleDragOver(event, column.id)}
            >
              <div className="kanban-col-head gap-1">
                <span className="truncate" title={column.title}>
                  {column.title}
                </span>
                <span className="relative shrink-0">
                  <span className="kanban-count group-focus-within/column:opacity-0 group-hover/column:opacity-0">
                    {columnCards.length}
                  </span>
                  <button
                    type="button"
                    className="icon-btn danger absolute -right-1 top-1/2 h-5 w-5 -translate-y-1/2 opacity-0 group-focus-within/column:opacity-100 group-hover/column:opacity-100"
                    title="Delete column"
                    aria-label={`Delete column ${column.title}`}
                    onClick={() => (columnCards.length > 0 ? setColumnToDelete(column) : deleteColumn(column.id))}
                  >
                    <X size={12} />
                  </button>
                </span>
              </div>

              {columnCards.map((card) => (
                <Fragment key={card.id}>
                  {others[dropIndex]?.id === card.id && <DropLine />}
                  <div data-card-id={card.id}>
                    {editingCardId === card.id ? (
                      <TitleForm
                        label="Card title"
                        initial={card.title}
                        submitLabel="Save"
                        onSubmit={(title) => renameCard(card.id, title)}
                        onClose={() => setEditingCardId(null)}
                      />
                    ) : (
                      <Card
                        card={card}
                        otherColumns={columns.filter(({ id }) => id !== column.id)}
                        isDragging={draggedId === card.id}
                        onDragStart={() => setDraggedId(card.id)}
                        onDragEnd={endDrag}
                        onEdit={() => setEditingCardId(card.id)}
                        onMove={(columnId) => moveCard(card.id, columnId, cardsIn(columnId).length)}
                        onDelete={() => save({ cards: cards.filter(({ id }) => id !== card.id) })}
                      />
                    )}
                  </div>
                </Fragment>
              ))}
              {dropIndex === others.length && <DropLine />}

              {addingCardTo === column.id ? (
                <TitleForm
                  label="Card title"
                  submitLabel="Add"
                  onSubmit={(title) => addCard(column.id, title)}
                  onClose={() => setAddingCardTo(null)}
                />
              ) : (
                <button
                  type="button"
                  className="self-start rounded-chip px-0.5 text-2xs font-medium text-ink-muted hover:text-ink"
                  onClick={() => setAddingCardTo(column.id)}
                >
                  + Add card
                </button>
              )}
            </section>
          )
        })}
        {isAddingColumn && (
          <div className="kanban-col">
            <TitleForm
              label="Column name"
              submitLabel="Add"
              onSubmit={addColumn}
              onClose={() => setIsAddingColumn(false)}
            />
          </div>
        )}
      </div>

      {columnToDelete && (
        <ConfirmDialog
          title={`Delete ${columnToDelete.title}?`}
          confirmLabel="Delete column"
          danger
          onConfirm={() => deleteColumn(columnToDelete.id)}
          onCancel={() => setColumnToDelete(null)}
        >
          {deleteCount === 1 ? 'The card in this column is deleted too.' : `The ${deleteCount} cards in this column are deleted too.`}
        </ConfirmDialog>
      )}
    </>
  )
}
