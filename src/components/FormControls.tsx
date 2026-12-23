import type { ReactNode } from 'react'

interface SettingRowProps {
  label: string
  hint?: ReactNode
  htmlFor?: string
  children: ReactNode
}

interface SwitchProps {
  label: string
  checked: boolean
  onChange: (checked: boolean) => void
}

interface SegmentedProps<T> {
  label: string
  options: { value: T; label: string }[]
  value: T
  onChange: (value: T) => void
}

export function SettingRow({ label, hint, htmlFor, children }: SettingRowProps) {
  const Label = htmlFor ? 'label' : 'span'
  return (
    <div className="setting-row flex-wrap gap-y-2">
      <div className="min-w-min flex-1 basis-20">
        <Label htmlFor={htmlFor} className="block">
          {label}
        </Label>
        {hint && <span className="field-hint mt-0.5 block font-normal">{hint}</span>}
      </div>
      <div className="flex shrink-0 items-center gap-2">{children}</div>
    </div>
  )
}

export function Switch({ label, checked, onChange }: SwitchProps) {
  return (
    <button
      type="button"
      role="switch"
      className="switch"
      aria-label={label}
      aria-checked={checked}
      onClick={() => onChange(!checked)}
    />
  )
}

export function Segmented<T extends string | number>({ label, options, value, onChange }: SegmentedProps<T>) {
  return (
    <div className="segmented" role="group" aria-label={label}>
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          className="segmented-opt"
          aria-pressed={option.value === value}
          onClick={() => onChange(option.value)}
        >
          {option.label}
        </button>
      ))}
    </div>
  )
}
