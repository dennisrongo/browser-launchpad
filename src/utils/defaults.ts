import type { Page, Settings, WidgetConfig, WidgetType } from '../types'

export const MAX_PAGES = 10

const DEFAULT_WIDGET_CONFIGS: Record<WidgetType, WidgetConfig> = {
  clock: { variant: 'modern', timezone: '', format12Hour: true, showSeconds: true },
  weather: { city: '', units: 'celsius' },
  bookmark: { bookmarks: [] },
  todo: { items: [], tags: [], sortBy: 'manual', filter: 'all' },
  pomodoro: {
    focusDuration: 25,
    shortBreakDuration: 5,
    longBreakDuration: 15,
    sessionsUntilLongBreak: 4,
    autoStartBreaks: false,
    soundEnabled: true,
  },
  calendar: { viewMode: 'month', firstDayOfWeek: 0, showWeekNumbers: false, googleConnected: false },
  notes: { content: '' },
  'x-timeline': { refreshMinutes: 5, timelineType: 'following', tweetsPerPage: 3, scrollIntervalSeconds: 5 },
  kanban: {
    columns: [
      { id: 'col-1', title: 'To Do', order: 0 },
      { id: 'col-2', title: 'In Progress', order: 1 },
      { id: 'col-3', title: 'Done', order: 2 },
    ],
    cards: [],
  },
  'google-tasks': { googleConnected: false, showCompleted: true },
}

export function createWidgetConfig(type: WidgetType): WidgetConfig {
  return structuredClone(DEFAULT_WIDGET_CONFIGS[type])
}

export function createPage(name: string, order: number): Page {
  const timestamp = new Date().toISOString()
  return {
    id: 'page-' + Date.now(),
    name,
    order,
    widgets: [],
    created_at: timestamp,
    updated_at: timestamp,
  }
}

export function createSettings(): Settings {
  const timestamp = new Date().toISOString()
  return {
    id: 'global-settings',
    theme: 'modern-light',
    grid_columns: 3,
    grid_gap: 16,
    created_at: timestamp,
    updated_at: timestamp,
  }
}
