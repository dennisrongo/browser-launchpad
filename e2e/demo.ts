import type { BrowserContext } from '@playwright/test'

import type { TodoItem, Widget } from '../src/types'
import { makePage, makeWidget, notesStorageKey } from './seed'
import { stubGoogleAuth, stubGoogleCalendar, stubGoogleTasks, stubWeather } from './stubs'

export const NOW = new Date('2026-01-15T09:30:53')
const day = (offset: number, time = '12:00') => {
  const date = new Date(NOW)
  date.setDate(date.getDate() + offset)
  const pad = (value: number) => String(value).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${time}:00`
}
const iso = (offset: number, time: string) => new Date(day(offset, time)).toISOString()

const todo = (id: string, text: string, rest: Partial<TodoItem> = {}): TodoItem => ({
  id,
  text,
  completed: false,
  priority: 'medium',
  tagIds: [],
  archived: false,
  order: Number(id),
  createdAt: iso(-1, '09:00'),
  updatedAt: iso(-1, '09:00'),
  ...rest,
})

const links = (names: [string, string][]) =>
  names.map(([title, url]) => ({ id: title.toLowerCase(), title, url, icon: undefined }))

const card = (id: string, title: string, columnId: string, order: number, description?: string) => ({
  id,
  title,
  columnId,
  order,
  description,
})

function homeWidgets(): Widget[] {
  const place = (column: number, widget: Widget) => ({ ...widget, column })
  return [
    place(0, makeWidget('clock', { variant: 'modern', timezone: 'America/New_York', format12Hour: true, showSeconds: true }, { title: 'Clock' })),
    place(1, makeWidget('weather', { city: 'Amsterdam', units: 'celsius', forecastDays: 3 }, { title: 'Weather' })),
    place(
      2,
      makeWidget(
        'pomodoro',
        {
          focusDuration: 25,
          shortBreakDuration: 5,
          longBreakDuration: 15,
          sessionsUntilLongBreak: 4,
          autoStartBreaks: false,
          soundEnabled: false,
        },
        { title: 'Pomodoro' }
      )
    ),
    place(
      0,
      makeWidget(
        'todo',
        {
          sortBy: 'manual',
          filter: 'all',
          tags: [
            { id: 'work', name: 'Work', color: '#3b82f6' },
            { id: 'home', name: 'Personal', color: '#10b981' },
          ],
          items: [
            todo('1', 'Watch course', { completed: true, priority: 'low', tagIds: ['home'], dueDate: day(0).slice(0, 10) }),
            todo('2', 'Finish design', { priority: 'high', tagIds: ['work'], dueDate: day(0).slice(0, 10) }),
            todo('3', 'Plan sprint', { priority: 'high', tagIds: ['work'], dueDate: day(1).slice(0, 10) }),
            todo('4', 'Review mocks', { tagIds: ['work'], dueDate: day(4).slice(0, 10) }),
          ],
        },
        { title: 'To-do' }
      )
    ),
    place(
      1,
      makeWidget(
        'calendar',
        { viewMode: 'month', firstDayOfWeek: 1, showWeekNumbers: false, googleConnected: true, selectedCalendars: ['primary'] },
        { title: 'Calendar' }
      )
    ),
    place(
      0,
      makeWidget(
        'bookmark',
        {
          bookmarks: links([
            ['Figma', 'https://figma.com'],
            ['GitHub', 'https://github.com'],
            ['Notion', 'https://notion.so'],
            ['Slack', 'https://slack.com'],
            ['Dribbble', 'https://dribbble.com'],
            ['React', 'https://react.dev'],
            ['YouTube', 'https://youtube.com'],
            ['CodePen', 'https://codepen.io'],
          ]),
        },
        { title: 'Bookmarks' }
      )
    ),
    place(1, makeWidget('notes', { content: '' }, { id: 'notes-demo', title: 'Notes' })),
    place(
      2,
      makeWidget(
        'kanban',
        {
          columns: [
            { id: 'todo', title: 'To Do', order: 0 },
            { id: 'doing', title: 'In Progress', order: 1 },
            { id: 'done', title: 'Done', order: 2 },
          ],
          cards: [
            card('k1', 'Export settings JSON', 'todo', 0),
            card('k2', 'Keyboard shortcuts', 'todo', 1, 'Search, page switching and quick add'),
            card('k3', 'Widget drag', 'doing', 0),
            card('k4', 'Light theme tokens', 'done', 0),
            card('k5', 'Bookmark sync', 'done', 1),
          ],
        },
        { title: 'Kanban' }
      )
    ),
  ]
}

function secondPageWidgets(): Widget[] {
  const place = (column: number, widget: Widget) => ({ ...widget, column })
  return [
    place(0, makeWidget('google-tasks', { googleConnected: true, selectedTaskListId: 'list-1', showCompleted: true }, { title: 'Google Tasks' })),
    place(0, makeWidget('clock', { variant: 'face', timezone: 'local', format12Hour: false, showSeconds: true }, { id: 'clock-face', title: 'Clock face' })),
    place(1, makeWidget('clock', { variant: 'text', timezone: 'Asia/Tokyo', format12Hour: false, showSeconds: false }, { id: 'clock-text', title: 'Tokyo' })),
    place(1, makeWidget('weather', { city: '', units: 'celsius' }, { id: 'weather-empty', title: 'Weather, not set up' })),
    place(1, makeWidget('bookmark', { bookmarks: [] }, { id: 'bookmark-empty', title: 'Empty bookmarks' })),
    place(2, makeWidget('todo', { items: [], tags: [], sortBy: 'manual', filter: 'all' }, { id: 'todo-empty', title: 'Empty to-do' })),
    place(2, makeWidget('notes', { content: '' }, { id: 'notes-empty', title: 'Empty notes' })),
    place(0, makeWidget('kanban', { columns: [], cards: [] }, { id: 'kanban-empty', title: 'Empty kanban' })),
    place(
      1,
      makeWidget(
        'calendar',
        { viewMode: 'week', firstDayOfWeek: 0, showWeekNumbers: true, googleConnected: false },
        { id: 'calendar-week', title: 'Week' }
      )
    ),
  ]
}

/** Fills the browser with a dashboard that shows every widget. */
export async function prepareDemo(
  context: BrowserContext,
  seedStorage: (items: Record<string, unknown>) => Promise<void>,
  theme: string
) {
  // An empty answer makes the bookmarks fall back to their letter tiles.
  await context.route('https://www.google.com/s2/favicons*', (route) => route.fulfill({ status: 200, body: '' }))
  await stubGoogleAuth(context)
  await stubWeather(context, {
    place: { name: 'Amsterdam', country_code: 'NL', latitude: 52, longitude: 5 },
    current: { temperature_2m: 18 },
  })
  await stubGoogleTasks(context, {
    tasks: [
      { id: 't1', title: 'Send the invoice' },
      { id: 't2', title: 'Book flights for the offsite' },
      { id: 't3', title: 'Renew the domain', status: 'completed' },
    ],
  })
  await stubGoogleCalendar(context, {
    events: [
      { id: 'e1', summary: 'Design critique', start: iso(0, '10:00'), end: iso(0, '11:00') },
      { id: 'e2', summary: 'Sprint sync', start: iso(0, '14:30'), end: iso(0, '15:00') },
      { id: 'e3', summary: 'Dentist', start: iso(5, '09:00'), end: iso(5, '09:30') },
    ],
  })
  await seedStorage({
    pages: [
      makePage(homeWidgets()),
      makePage(secondPageWidgets(), { id: 'page-2', name: 'Work', order: 1 }),
      makePage([], { id: 'page-3', name: 'Personal', order: 2 }),
    ],
    settings: {
      id: 'settings',
      theme,
      grid_columns: 3,
      grid_gap: 16,
      created_at: iso(-9, '09:00'),
      updated_at: iso(-9, '09:00'),
    },
    [notesStorageKey('notes-demo')]: {
      content: '# Q1 Release\n- Ship the new widget grid\n- Audit dark mode contrast\n- Share the beta build',
      updatedAt: iso(-1, '09:00'),
    },
  })
}
