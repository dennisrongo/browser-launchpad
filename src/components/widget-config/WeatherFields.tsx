import { useId } from 'react'

import type { WeatherWidgetConfig } from '../../types'
import type { FieldsProps } from './types'
import { resolveWeatherDetails, WEATHER_DETAIL_OPTIONS } from '../../utils/weather'
import { Segmented, SettingRow, Switch } from '../FormControls'

const UNITS: { value: WeatherWidgetConfig['units']; label: string }[] = [
  { value: 'celsius', label: 'Celsius' },
  { value: 'fahrenheit', label: 'Fahrenheit' },
]

const FORECASTS: { value: NonNullable<WeatherWidgetConfig['forecastDays']>; label: string }[] = [
  { value: 0, label: 'Off' },
  { value: 3, label: '3 days' },
  { value: 5, label: '5 days' },
  { value: 7, label: '7 days' },
]

export function WeatherFields({ config, onChange }: FieldsProps<WeatherWidgetConfig>) {
  const cityId = useId()
  const cityHintId = useId()
  const details = resolveWeatherDetails(config)

  return (
    <>
      <div className="field pb-2">
        <label className="field-label" htmlFor={cityId}>
          City
        </label>
        <input
          id={cityId}
          type="text"
          className="input"
          value={config.city ?? ''}
          aria-describedby={cityHintId}
          onChange={(event) => onChange({ city: event.target.value })}
        />
        <span id={cityHintId} className="field-hint">
          Add a state or country to narrow it down, for example Austin, TX.
        </span>
      </div>
      <SettingRow label="Units">
        <Segmented
          label="Units"
          options={UNITS}
          value={config.units || 'celsius'}
          onChange={(units) => onChange({ units })}
        />
      </SettingRow>
      <SettingRow label="Forecast">
        <Segmented
          label="Forecast"
          options={FORECASTS}
          value={config.forecastDays ?? 0}
          onChange={(forecastDays) => onChange({ forecastDays })}
        />
      </SettingRow>
      {WEATHER_DETAIL_OPTIONS.map(({ key, label }) => (
        <SettingRow key={key} label={label}>
          <Switch
            label={label}
            checked={details[key]}
            onChange={(isShown) => onChange({ show: { ...details, [key]: isShown } })}
          />
        </SettingRow>
      ))}
    </>
  )
}
