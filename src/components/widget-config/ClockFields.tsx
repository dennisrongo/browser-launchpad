import { useId, useMemo } from 'react'

import type { ClockWidgetConfig } from '../../types'
import type { FieldsProps } from './types'
import { Segmented, SettingRow, Switch } from '../FormControls'
import { commonTimeZones, getOtherTimeZones } from './timeZones'

const VARIANTS: { value: NonNullable<ClockWidgetConfig['variant']>; label: string }[] = [
  { value: 'text', label: 'Text' },
  { value: 'modern', label: 'Modern' },
  { value: 'face', label: 'Analog' },
]

const FONTS: { value: NonNullable<ClockWidgetConfig['fontStyle']>; label: string }[] = [
  { value: 'modern', label: 'Modern' },
  { value: 'classic', label: 'Classic' },
  { value: 'digital', label: 'Digital' },
  { value: 'elegant', label: 'Elegant' },
]

const SIZES: { value: NonNullable<ClockWidgetConfig['fontSize']>; label: string }[] = [
  { value: 'small', label: 'S' },
  { value: 'medium', label: 'M' },
  { value: 'large', label: 'L' },
  { value: 'xlarge', label: 'XL' },
]

export function ClockFields({ config, onChange }: FieldsProps<ClockWidgetConfig>) {
  const timeZoneId = useId()
  const variant = config.variant ?? 'text'
  const otherTimeZones = useMemo(() => getOtherTimeZones(config.timezone), [config.timezone])

  return (
    <>
      <div className="field pb-2">
        <label className="field-label" htmlFor={timeZoneId}>
          Time zone
        </label>
        <select
          id={timeZoneId}
          className="select"
          value={config.timezone || ''}
          onChange={(event) => onChange({ timezone: event.target.value })}
        >
          <option value="">Local time</option>
          <optgroup label="Common">
            {commonTimeZones.map(({ value, label }) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </optgroup>
          <optgroup label="All time zones">
            {otherTimeZones.map(({ value, label }) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </optgroup>
        </select>
      </div>
      <SettingRow label="Style">
        <Segmented label="Style" options={VARIANTS} value={variant} onChange={(value) => onChange({ variant: value })} />
      </SettingRow>
      {variant !== 'face' && (
        <SettingRow label="Font">
          <Segmented
            label="Font"
            options={FONTS}
            value={config.fontStyle ?? 'modern'}
            onChange={(fontStyle) => onChange({ fontStyle })}
          />
        </SettingRow>
      )}
      <SettingRow label="Size">
        <Segmented
          label="Size"
          options={SIZES}
          value={config.fontSize ?? 'large'}
          onChange={(fontSize) => onChange({ fontSize })}
        />
      </SettingRow>
      <SettingRow label="12-hour time" hint="With AM and PM">
        <Switch
          label="12-hour time"
          checked={config.format12Hour !== false}
          onChange={(format12Hour) => onChange({ format12Hour })}
        />
      </SettingRow>
      <SettingRow label="Show seconds">
        <Switch
          label="Show seconds"
          checked={config.showSeconds ?? false}
          onChange={(showSeconds) => onChange({ showSeconds })}
        />
      </SettingRow>
    </>
  )
}
