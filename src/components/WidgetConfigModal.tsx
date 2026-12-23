import { useId, useState } from 'react'
import type { FormEvent } from 'react'

import type { Widget, WidgetConfig } from '../types'
import { MAX_TITLE_LENGTH } from '../utils/constants'
import { widgetTypes } from '../utils/widgetTypes'
import { Dialog } from './Dialog'
import { WidgetFields } from './widget-config/WidgetFields'

interface WidgetConfigModalProps {
  widget: Widget
  onSave: (widgetId: string, config: WidgetConfig, title: string) => void
  onCancel: () => void
}

export function WidgetConfigModal({ widget, onSave, onCancel }: WidgetConfigModalProps) {
  const formId = useId()
  const titleId = useId()
  // Only what was edited here is kept and saved, because the widget itself can
  // change in the meantime.
  const [editedTitle, setEditedTitle] = useState<string | null>(null)
  const [changes, setChanges] = useState<Partial<WidgetConfig>>({})
  const title = editedTitle ?? widget.title
  const config = { ...widget.config, ...changes } as WidgetConfig

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const form = event.currentTarget
    if (form.checkValidity()) onSave(widget.id, changes as WidgetConfig, title.trim())
    else form.querySelector<HTMLInputElement>('input:invalid')?.focus()
  }

  return (
    <Dialog
      title={`Configure ${widgetTypes.find(({ type }) => type === widget.type)?.name ?? 'widget'}`}
      onClose={onCancel}
      footer={
        <>
          <button type="button" className="btn btn-ghost" onClick={onCancel}>
            Cancel
          </button>
          <button type="submit" form={formId} className="btn btn-primary" disabled={!title.trim()}>
            Save
          </button>
        </>
      }
    >
      <form id={formId} noValidate onSubmit={handleSubmit}>
        <div className="field pb-3">
          <label className="field-label" htmlFor={titleId}>
            Title
          </label>
          <input
            id={titleId}
            type="text"
            className="input"
            value={title}
            maxLength={MAX_TITLE_LENGTH}
            onChange={(event) => setEditedTitle(event.target.value)}
          />
        </div>
        <WidgetFields
          type={widget.type}
          config={config}
          onChange={(update) => setChanges({ ...changes, ...update } as Partial<WidgetConfig>)}
        />
      </form>
    </Dialog>
  )
}
