import type { XTimelineWidgetConfig } from '../../types'
import type { FieldsProps } from './types'
import { Segmented, SettingRow } from '../FormControls'
import { NumberField } from './NumberField'

const TIMELINES: { value: XTimelineWidgetConfig['timelineType']; label: string }[] = [
  { value: 'following', label: 'Following' },
  { value: 'foryou', label: 'For you' },
]

export function XTimelineFields({ config, onChange }: FieldsProps<XTimelineWidgetConfig>) {
  return (
    <>
      <SettingRow label="Feed">
        <Segmented
          label="Feed"
          options={TIMELINES}
          value={config.timelineType || 'following'}
          onChange={(timelineType) => onChange({ timelineType })}
        />
      </SettingRow>
      <NumberField
        label="Refresh every"
        unit="minutes"
        min={1}
        max={60}
        value={config.refreshMinutes ?? 5}
        onChange={(refreshMinutes) => onChange({ refreshMinutes })}
      />
      <NumberField
        label="Posts per page"
        min={1}
        max={10}
        value={config.tweetsPerPage ?? 3}
        onChange={(tweetsPerPage) => onChange({ tweetsPerPage })}
      />
      <NumberField
        label="Next page after"
        unit="seconds"
        min={3}
        max={30}
        value={config.scrollIntervalSeconds ?? 5}
        onChange={(scrollIntervalSeconds) => onChange({ scrollIntervalSeconds })}
      />
    </>
  )
}
