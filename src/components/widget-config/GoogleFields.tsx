import { useId } from 'react'

import type { CalendarWidgetConfig, GoogleTasksWidgetConfig } from '../../types'
import type { FieldsProps } from './types'
import { Segmented, SettingRow, Switch } from '../FormControls'

const VIEWS: { value: CalendarWidgetConfig['viewMode']; label: string }[] = [
  { value: 'month', label: 'Month' },
  { value: 'week', label: 'Week' },
]

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

function GoogleStatus({ service, isConnected }: { service: string; isConnected: boolean }) {
  return (
    <SettingRow label={service} hint={isConnected ? undefined : 'Connect from the widget itself.'}>
      <span className="meta">{isConnected ? 'Connected' : 'Not connected'}</span>
    </SettingRow>
  )
}

export function CalendarFields({ config, onChange }: FieldsProps<CalendarWidgetConfig>) {
  const firstDayId = useId()
  return (
    <>
      <SettingRow label="View">
        <Segmented
          label="View"
          options={VIEWS}
          value={config.viewMode ?? 'month'}
          onChange={(viewMode) => onChange({ viewMode })}
        />
      </SettingRow>
      <SettingRow label="First day of the week" htmlFor={firstDayId}>
        <select
          id={firstDayId}
          className="select"
          value={config.firstDayOfWeek ?? 0}
          onChange={(event) =>
            onChange({ firstDayOfWeek: Number(event.target.value) as CalendarWidgetConfig['firstDayOfWeek'] })
          }
        >
          {WEEKDAYS.map((day, index) => (
            <option key={day} value={index}>
              {day}
            </option>
          ))}
        </select>
      </SettingRow>
      <SettingRow label="Week numbers">
        <Switch
          label="Week numbers"
          checked={config.showWeekNumbers ?? false}
          onChange={(showWeekNumbers) => onChange({ showWeekNumbers })}
        />
      </SettingRow>
      <GoogleStatus service="Google Calendar" isConnected={config.googleConnected} />
    </>
  )
}

export function GoogleTasksFields({ config, onChange }: FieldsProps<GoogleTasksWidgetConfig>) {
  return (
    <>
      <SettingRow label="Show completed tasks">
        <Switch
          label="Show completed tasks"
          checked={config.showCompleted ?? true}
          onChange={(showCompleted) => onChange({ showCompleted })}
        />
      </SettingRow>
      <GoogleStatus service="Google Tasks" isConnected={config.googleConnected} />
    </>
  )
}
