import { useId, useState } from 'react'
import { Check } from 'lucide-react'

import type { TodoItem, TodoTag } from '../../types'
import { Dialog } from '../../components/Dialog'
import { PRIORITIES } from './tasks'

interface TaskDialogProps {
  item: TodoItem
  tags: TodoTag[]
  onSave: (changes: Partial<TodoItem>) => void
  onManageTags: () => void
  onClose: () => void
}

export function TaskDialog({ item, tags, onSave, onManageTags, onClose }: TaskDialogProps) {
  const id = useId()
  const [text, setText] = useState(item.text)
  const [priority, setPriority] = useState(item.priority)
  const [dueDate, setDueDate] = useState(item.dueDate ?? '')
  const [tagIds, setTagIds] = useState(item.tagIds)

  const toggleTag = (tagId: string) =>
    setTagIds((current) => (current.includes(tagId) ? current.filter((other) => other !== tagId) : [...current, tagId]))

  return (
    <Dialog
      title="Edit task"
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" form={id} className="btn btn-primary" disabled={!text.trim()}>
            Save
          </button>
        </>
      }
    >
      <form
        id={id}
        className="flex flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault()
          if (!text.trim()) return
          onSave({
            text: text.trim(),
            priority,
            dueDate: dueDate || undefined,
            tagIds: tagIds.filter((tagId) => tags.some((tag) => tag.id === tagId)),
          })
          onClose()
        }}
      >
        <div className="field">
          <label className="field-label" htmlFor={`${id}-text`}>
            Task
          </label>
          <input
            id={`${id}-text`}
            className="input"
            value={text}
            autoFocus
            onChange={(event) => setText(event.target.value)}
          />
        </div>

        <div className="field items-start">
          <span className="field-label" id={`${id}-priority`}>
            Priority
          </span>
          <div className="segmented" role="group" aria-labelledby={`${id}-priority`}>
            {PRIORITIES.map(({ value, label }) => (
              <button
                key={value}
                type="button"
                className="segmented-opt"
                aria-pressed={priority === value}
                onClick={() => setPriority(value)}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="field">
          <label className="field-label" htmlFor={`${id}-due`}>
            Due date
          </label>
          <div className="flex items-center gap-2">
            <input
              id={`${id}-due`}
              type="date"
              className="input"
              value={dueDate}
              onChange={(event) => setDueDate(event.target.value)}
            />
            {dueDate && (
              <button type="button" className="btn btn-plain btn-sm" onClick={() => setDueDate('')}>
                Clear
              </button>
            )}
          </div>
        </div>

        <div className="field">
          <span className="field-label" id={`${id}-tags`}>
            Tags
          </span>
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-labelledby={`${id}-tags`}>
            {tags.map((tag) => {
              const isSelected = tagIds.includes(tag.id)
              return (
                <button
                  key={tag.id}
                  type="button"
                  className={`chip chip-tag inline-flex max-w-full items-center gap-1 ${isSelected ? '!border-ink !text-ink' : ''}`}
                  aria-pressed={isSelected}
                  onClick={() => toggleTag(tag.id)}
                >
                  <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ backgroundColor: tag.color }} />
                  <span className="truncate">{tag.name}</span>
                  {isSelected && <Check size={10} className="shrink-0" />}
                </button>
              )
            })}
            <button type="button" className="link text-xs" onClick={onManageTags}>
              {tags.length === 0 ? 'Create a tag' : 'Manage tags'}
            </button>
          </div>
        </div>
      </form>
    </Dialog>
  )
}
