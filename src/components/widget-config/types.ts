import type { WidgetConfig } from '../../types'

export interface FieldsProps<T extends WidgetConfig> {
  config: T
  onChange: (changes: Partial<T>) => void
}
