import { useId } from 'react'

interface NumberFieldProps {
  label: string
  unit?: string
  value: number
  min: number
  max: number
  onChange: (value: number) => void
}

/** An empty field is NaN, so the form can hold it until a number is typed. */
export function NumberField({ label, unit, value, min, max, onChange }: NumberFieldProps) {
  const id = useId()
  const hintId = useId()
  const isValid = Number.isInteger(value) && value >= min && value <= max

  return (
    <div className="setting-row">
      <div className="min-w-0">
        <label htmlFor={id} className="block">
          {label}
        </label>
        <span id={hintId} className={`mt-0.5 block font-normal ${isValid ? 'field-hint' : 'field-error'}`}>
          {isValid ? '' : 'Enter a whole number from '}
          {min} to {max}
          {unit && ` ${unit}`}
        </span>
      </div>
      <input
        id={id}
        type="number"
        required
        min={min}
        max={max}
        step={1}
        className="input shrink-0"
        style={{ width: 72 }}
        value={Number.isNaN(value) ? '' : value}
        aria-invalid={!isValid}
        aria-describedby={hintId}
        onChange={(event) => onChange(event.target.valueAsNumber)}
      />
    </div>
  )
}
