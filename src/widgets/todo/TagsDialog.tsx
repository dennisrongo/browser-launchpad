import { useState } from 'react'
import { Trash2 } from 'lucide-react'

import type { TodoTag } from '../../types'
import { Dialog } from '../../components/Dialog'

interface TagsDialogProps {
  tags: TodoTag[]
  onAdd: (name: string) => void
  onDelete: (tagId: string) => void
  onClose: () => void
}

export function TagsDialog({ tags, onAdd, onDelete, onClose }: TagsDialogProps) {
  const [name, setName] = useState('')

  return (
    <Dialog title="Tags" onClose={onClose} width={360}>
      <form
        className="mb-3 flex gap-1.5"
        onSubmit={(event) => {
          event.preventDefault()
          if (!name.trim()) return
          onAdd(name.trim())
          setName('')
        }}
      >
        <input
          className="input"
          placeholder="New tag"
          aria-label="New tag"
          value={name}
          autoFocus
          onChange={(event) => setName(event.target.value)}
        />
        <button type="submit" className="todo-add-btn shrink-0">
          + Add
        </button>
      </form>
      {tags.length === 0 ? (
        <p className="empty-text">No tags yet. Tags you add here can be set on any task in this list.</p>
      ) : (
        <ul>
          {tags.map((tag) => (
            <li key={tag.id} className="setting-row !gap-2 !py-1.5">
              <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ backgroundColor: tag.color }} />
              <span className="min-w-0 flex-1 truncate" title={tag.name}>
                {tag.name}
              </span>
              <button
                type="button"
                className="icon-btn danger"
                title="Delete tag"
                aria-label={`Delete tag ${tag.name}`}
                onClick={() => onDelete(tag.id)}
              >
                <Trash2 size={13} />
              </button>
            </li>
          ))}
        </ul>
      )}
    </Dialog>
  )
}
