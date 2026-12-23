import { useRef, useState } from 'react'
import { useSortable } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { Archive, ArchiveRestore, Check, EllipsisVertical, GripVertical, Pencil, Trash2 } from 'lucide-react'

import type { TodoItem, TodoTag } from '../../types'
import { Menu } from '../../components/Menu'
import { formatDueDate, isPastDue, PRIORITIES } from './tasks'

interface TaskRowProps {
  item: TodoItem
  tags: TodoTag[]
  canDrag: boolean
  onChange: (changes: Partial<TodoItem>) => void
  onEdit: () => void
  onDelete: () => void
}

const REVEAL = 'opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 aria-expanded:opacity-100'

export function TaskRow({ item, tags, canDrag, onChange, onEdit, onDelete }: TaskRowProps) {
  const [isMenuOpen, setIsMenuOpen] = useState(false)
  const menuButtonRef = useRef<HTMLButtonElement>(null)
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: item.id,
    disabled: !canDrag,
  })
  const priority = PRIORITIES.find(({ value }) => value === item.priority)
  const isOverdue = item.dueDate !== undefined && !item.completed && isPastDue(item.dueDate)

  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={`todo-item group relative !items-start ${item.completed ? 'done' : ''} ${isDragging ? 'z-10 bg-surface' : ''}`}
    >
      {canDrag && (
        <button
          type="button"
          {...attributes}
          {...listeners}
          className={`icon-btn absolute -left-[17px] top-[6px] w-4 cursor-grab touch-none active:cursor-grabbing ${REVEAL}`}
          title="Drag to reorder"
          aria-label={`Reorder ${item.text}`}
        >
          <GripVertical size={12} />
        </button>
      )}

      <button
        type="button"
        className="todo-check mt-0.5"
        role="checkbox"
        aria-checked={item.completed}
        aria-label={item.text}
        onClick={() => onChange({ completed: !item.completed })}
      >
        {item.completed && <Check size={9} strokeWidth={3} />}
      </button>

      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-[9px] gap-y-1">
        <span
          className="todo-text line-clamp-3 min-w-0 flex-auto whitespace-normal [overflow-wrap:anywhere]"
          title={item.text}
          onDoubleClick={onEdit}
        >
          {item.text}
        </span>
        <span className="flex min-w-0 flex-wrap items-center gap-x-[9px] gap-y-1">
          {priority && <span className={`chip ${priority.chip}`}>{priority.label}</span>}
          {tags
            .filter(({ id }) => item.tagIds.includes(id))
            .map((tag) => (
              <span key={tag.id} className="chip chip-tag inline-flex max-w-[120px] items-center gap-1">
                <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ backgroundColor: tag.color }} />
                <span className="truncate">{tag.name}</span>
              </span>
            ))}
          {item.dueDate && (
            <span className={`todo-due ${isOverdue ? 'text-danger' : ''}`}>
              {isOverdue && <span className="sr-only">Overdue, </span>}
              {formatDueDate(item.dueDate)}
            </span>
          )}
        </span>
      </div>

      <button
        ref={menuButtonRef}
        type="button"
        className={`icon-btn absolute -right-[17px] top-[6px] w-4 ${REVEAL}`}
        title="Task options"
        aria-label={`Options for ${item.text}`}
        aria-haspopup="menu"
        aria-expanded={isMenuOpen}
        onClick={() => setIsMenuOpen((open) => !open)}
      >
        <EllipsisVertical size={12} />
      </button>
      {isMenuOpen && (
        <Menu
          anchorRef={menuButtonRef}
          label={`Options for ${item.text}`}
          onClose={() => setIsMenuOpen(false)}
          items={[
            { label: 'Edit', icon: <Pencil size={14} />, onSelect: onEdit },
            {
              label: item.archived ? 'Unarchive' : 'Archive',
              icon: item.archived ? <ArchiveRestore size={14} /> : <Archive size={14} />,
              onSelect: () => onChange({ archived: !item.archived }),
            },
            { label: 'Delete', icon: <Trash2 size={14} />, danger: true, separatorBefore: true, onSelect: onDelete },
          ]}
        />
      )}
    </li>
  )
}
