import type {
  CalendarWidgetConfig,
  ClockWidgetConfig,
  GoogleTasksWidgetConfig,
  PomodoroWidgetConfig,
  WeatherWidgetConfig,
  WidgetConfig,
  WidgetType,
  XTimelineWidgetConfig,
} from '../../types'
import type { FieldsProps } from './types'
import { ClockFields } from './ClockFields'
import { CalendarFields, GoogleTasksFields } from './GoogleFields'
import { PomodoroFields } from './PomodoroFields'
import { WeatherFields } from './WeatherFields'
import { XTimelineFields } from './XTimelineFields'

interface WidgetFieldsProps extends FieldsProps<WidgetConfig> {
  type: WidgetType
}

export function WidgetFields({ type, config, onChange }: WidgetFieldsProps) {
  switch (type) {
    case 'clock':
      return <ClockFields config={config as ClockWidgetConfig} onChange={onChange} />
    case 'weather':
      return <WeatherFields config={config as WeatherWidgetConfig} onChange={onChange} />
    case 'pomodoro':
      return <PomodoroFields config={config as PomodoroWidgetConfig} onChange={onChange} />
    case 'calendar':
      return <CalendarFields config={config as CalendarWidgetConfig} onChange={onChange} />
    case 'google-tasks':
      return <GoogleTasksFields config={config as GoogleTasksWidgetConfig} onChange={onChange} />
    case 'x-timeline':
      return <XTimelineFields config={config as XTimelineWidgetConfig} onChange={onChange} />
    default:
      return <p className="field-hint">Everything else is edited in the widget itself.</p>
  }
}
