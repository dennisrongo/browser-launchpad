import type { WidgetType } from '../types'
import { widgetTypes } from '../utils/widgetTypes'
import { Dialog } from './Dialog'

interface WidgetTypeSelectorProps {
  onSelect: (type: WidgetType) => void
  onCancel: () => void
}

export function WidgetTypeSelector({ onSelect, onCancel }: WidgetTypeSelectorProps) {
  return (
    <Dialog title="Add widget" onClose={onCancel} width={600}>
      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
        {widgetTypes.map(({ type, name, description, icon: Icon }) => (
          <button
            key={type}
            type="button"
            onClick={() => onSelect(type)}
            className="bm-tile !flex-row !items-center !gap-3 !px-3 text-left"
          >
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-cell border border-line-chip bg-surface text-ink">
              <Icon size={14} strokeWidth={1.75} />
            </span>
            <span className="min-w-0">
              <span className="block text-sm font-medium text-ink">{name}</span>
              <span className="block truncate text-xs text-ink-secondary">{description}</span>
            </span>
          </button>
        ))}
      </div>
    </Dialog>
  )
}
