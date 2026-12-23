import type { Settings } from '../types'

import { createSettings } from './defaults'
import { themeOptions } from './theme'

export const MAX_GRID_COLUMNS = 6
export const MAX_GRID_GAP = 64

const clamp = (value: unknown, min: number, max: number, fallback: number): number =>
  Number.isFinite(value) ? Math.min(max, Math.max(min, Math.round(value as number))) : fallback

/** Turns settings from a file into values the dashboard can show. */
export function sanitizeSettings(value: Record<string, unknown>): Settings {
  const defaults = createSettings()
  return {
    ...defaults,
    // Settings made and changed at the same moment count as untouched defaults
    // in a first sync. Imported ones were chosen, so they are dated earlier.
    created_at: new Date(0).toISOString(),
    theme: themeOptions.find(({ id }) => id === value.theme)?.id ?? defaults.theme,
    grid_columns: clamp(value.grid_columns, 1, MAX_GRID_COLUMNS, defaults.grid_columns),
    grid_gap: clamp(value.grid_gap, 0, MAX_GRID_GAP, defaults.grid_gap),
  }
}
