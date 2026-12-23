import type { PomodoroWidgetConfig } from '../../types'
import type { FieldsProps } from './types'
import { createWidgetConfig } from '../../utils/defaults'
import { SettingRow, Switch } from '../FormControls'
import { NumberField } from './NumberField'

export function PomodoroFields({ config, onChange }: FieldsProps<PomodoroWidgetConfig>) {
  const values = { ...createWidgetConfig('pomodoro'), ...config } as PomodoroWidgetConfig
  return (
    <>
      <NumberField
        label="Focus"
        unit="minutes"
        min={1}
        max={120}
        value={values.focusDuration}
        onChange={(focusDuration) => onChange({ focusDuration })}
      />
      <NumberField
        label="Short break"
        unit="minutes"
        min={1}
        max={30}
        value={values.shortBreakDuration}
        onChange={(shortBreakDuration) => onChange({ shortBreakDuration })}
      />
      <NumberField
        label="Long break"
        unit="minutes"
        min={1}
        max={60}
        value={values.longBreakDuration}
        onChange={(longBreakDuration) => onChange({ longBreakDuration })}
      />
      <NumberField
        label="Focus sessions before a long break"
        min={1}
        max={10}
        value={values.sessionsUntilLongBreak}
        onChange={(sessionsUntilLongBreak) => onChange({ sessionsUntilLongBreak })}
      />
      <SettingRow label="Start breaks automatically">
        <Switch
          label="Start breaks automatically"
          checked={values.autoStartBreaks}
          onChange={(autoStartBreaks) => onChange({ autoStartBreaks })}
        />
      </SettingRow>
    </>
  )
}
