import type { Settings } from '../../types'
import type { ThemeOption } from '../../utils/theme'
import { MAX_GRID_COLUMNS, MAX_GRID_GAP } from '../../utils/settings'
import { themeOptions } from '../../utils/theme'
import { Segmented, SettingRow } from '../FormControls'

interface AppearanceTabProps {
  settings: Settings
  onChange: (changes: Partial<Settings>) => void
}

const COLUMN_OPTIONS = Array.from({ length: MAX_GRID_COLUMNS }, (_, index) => ({
  value: index + 1,
  label: String(index + 1),
}))

function ThemeSwatch({ page, surface, ink, accent }: ThemeOption) {
  return (
    <span className="flex h-14 items-end rounded-cell px-2.5 pt-2.5" style={{ background: page }} aria-hidden="true">
      <span className="flex h-full w-full flex-col gap-1.5 rounded-t-chip p-2" style={{ background: surface }}>
        <span className="flex items-center justify-between">
          <span className="h-1 w-7 rounded-full" style={{ background: ink }} />
          <span className="h-1.5 w-1.5 rounded-full" style={{ background: accent }} />
        </span>
        <span className="h-1 w-10 rounded-full opacity-25" style={{ background: ink }} />
      </span>
    </span>
  )
}

export function AppearanceTab({ settings, onChange }: AppearanceTabProps) {
  return (
    <>
      <div className="grid grid-cols-2 gap-2.5 pb-3 sm:grid-cols-3" role="group" aria-label="Theme">
        {themeOptions.map((option) => {
          const isSelected = option.id === settings.theme
          return (
            <button
              key={option.id}
              type="button"
              aria-pressed={isSelected}
              onClick={() => onChange({ theme: option.id })}
              className={`rounded-inner border p-1 text-left ${isSelected ? 'border-ink' : 'border-line hover:border-line-btn'}`}
            >
              <ThemeSwatch {...option} />
              <span
                className={`block truncate px-1 pb-0.5 pt-1.5 text-xs font-medium ${isSelected ? 'text-ink' : 'text-ink-secondary'}`}
              >
                {option.name}
              </span>
            </button>
          )
        })}
      </div>
      <div className="divider">
        <SettingRow label="Columns">
          <Segmented
            label="Columns"
            options={COLUMN_OPTIONS}
            value={settings.grid_columns}
            onChange={(columns) => onChange({ grid_columns: columns })}
          />
        </SettingRow>
        <SettingRow label="Space between widgets" htmlFor="spacing">
          <input
            id="spacing"
            type="range"
            className="range !w-36"
            min={0}
            max={MAX_GRID_GAP}
            step={4}
            value={settings.grid_gap}
            onChange={(event) => onChange({ grid_gap: event.target.valueAsNumber })}
          />
          <span className="meta w-9 text-right">{settings.grid_gap} px</span>
        </SettingRow>
      </div>
    </>
  )
}
