import type { BrowserContext, Page, Route } from '@playwright/test'
import type { CalendarWidgetConfig, Widget } from '../src/types'
import { test, expect } from './fixtures'
import { makePage, makeWidget } from './seed'
import { stubGoogleAuth } from './stubs'

const NOW = new Date(2026, 0, 15, 12)

type EventTime = { date: string } | { dateTime: string }
type ApiEvent = { id: string; summary: string; start: EventTime; end: EventTime }
type ApiTask = {
  id: string
  title?: string
  status?: 'needsAction' | 'completed'
  completed?: string | null
  notes?: string
  due?: string
}

const json = (route: Route, body: unknown, status = 200) =>
  route.fulfill({
    status,
    contentType: 'application/json',
    headers: { 'access-control-allow-origin': '*' },
    body: JSON.stringify(body),
  })

const at = (day: number, hour: number, minute = 0, month = 0) =>
  ({ dateTime: new Date(2026, month, day, hour, minute).toISOString() })

const event = (summary: string, start: EventTime, end: EventTime): ApiEvent => ({ id: summary, summary, start, end })

const startMs = (time: EventTime) =>
  'date' in time ? new Date(`${time.date}T00:00:00`).getTime() : Date.parse(time.dateTime)

function pageOf<T>(url: URL, items: T[], size: number) {
  const offset = Number(url.searchParams.get('pageToken') ?? 0)
  const next = offset + size
  return { items: items.slice(offset, next), ...(next < items.length ? { nextPageToken: String(next) } : {}) }
}

function gate() {
  let open = () => undefined as void
  const wait = new Promise<void>((resolve) => {
    open = resolve
  })
  return { wait, open }
}

async function stubDrive(context: BrowserContext) {
  await context.route(/^https:\/\/www\.googleapis\.com\/(upload\/)?drive\/v3\//, (route) =>
    json(route, { id: 'drive-file', files: [] })
  )
}

async function fakeCalendarApi(context: BrowserContext, events: Record<string, ApiEvent[]>) {
  const api = {
    events,
    pageSize: 2500,
    status: {} as Record<string, number>,
    rejectNext: 0,
    hold: null as Promise<void> | null,
    requests: [] as URL[],
  }
  await stubGoogleAuth(context)
  await stubDrive(context)
  await context.route('https://www.googleapis.com/calendar/v3/**', async (route) => {
    const url = new URL(route.request().url())
    api.requests.push(url)
    if (api.rejectNext > 0) {
      api.rejectNext--
      return json(route, { error: 'expired' }, 401)
    }
    if (url.pathname.endsWith('/calendarList')) {
      return json(route, { items: Object.keys(api.events).map((id) => ({ id, summary: id, primary: id === 'primary' })) })
    }
    const calendarId = decodeURIComponent(url.pathname.split('/').at(-2) ?? '')
    await api.hold
    if (api.status[calendarId]) return json(route, { error: 'failed' }, api.status[calendarId])
    const min = Date.parse(url.searchParams.get('timeMin') ?? '')
    const max = Date.parse(url.searchParams.get('timeMax') ?? '')
    const inRange = api.events[calendarId].filter((item) => startMs(item.end) > min && startMs(item.start) < max)
    return json(route, pageOf(url, inRange, api.pageSize))
  })
  return api
}

async function fakeTasksApi(context: BrowserContext, lists: Record<string, ApiTask[]>) {
  const api = {
    lists,
    listStatus: {} as Record<string, number>,
    writeStatus: {} as Record<string, number>,
    rejectNext: 0,
    holdLoad: null as Promise<void> | null,
    holdWrite: {} as Record<string, Promise<void>>,
    loads: 0,
    writes: [] as { method: string; body: ApiTask }[],
  }
  await stubGoogleAuth(context)
  await stubDrive(context)
  await context.route('https://tasks.googleapis.com/tasks/v1/**', async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    if (api.rejectNext > 0) {
      api.rejectNext--
      return json(route, { error: 'expired' }, 401)
    }
    if (url.pathname.endsWith('/users/@me/lists')) {
      return json(route, { items: Object.keys(api.lists).map((id) => ({ id, title: `List ${id}` })) })
    }
    const [, listId, taskId] = /\/lists\/([^/]+)\/tasks(?:\/([^/]+))?$/.exec(url.pathname) ?? []
    const list = api.lists[listId]

    if (request.method() === 'GET') {
      api.loads++
      const positioned = list.map((task, index) => ({ ...task, position: String(index).padStart(20, '0') }))
      const body = pageOf(url, positioned, Number(url.searchParams.get('maxResults')))
      await api.holdLoad
      return api.listStatus[listId] ? json(route, { error: 'failed' }, api.listStatus[listId]) : json(route, body)
    }

    const body: ApiTask = request.postDataJSON() ?? {}
    api.writes.push({ method: request.method(), body })
    const key = taskId ?? 'new'
    await api.holdWrite[key]
    if (api.writeStatus[key]) return json(route, { error: 'failed' }, api.writeStatus[key])
    if (request.method() === 'POST') {
      const created = { ...body, id: `created-${list.length}`, status: 'needsAction' as const }
      list.push(created)
      return json(route, created)
    }
    const index = list.findIndex((task) => task.id === taskId)
    if (request.method() === 'DELETE') {
      list.splice(index, 1)
      return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*' } })
    }
    // Like Google: update (PUT) replaces the task, patch (PATCH) merges into it.
    list[index] = request.method() === 'PUT' ? { ...body, id: taskId } : { ...list[index], ...body }
    return json(route, list[index])
  })
  return api
}

const calendarWidget = (config: Partial<CalendarWidgetConfig> = {}): Widget =>
  makeWidget(
    'calendar',
    { viewMode: 'month', firstDayOfWeek: 0, showWeekNumbers: false, googleConnected: true, selectedCalendars: ['primary'], ...config },
    { id: 'cal-1', title: 'My calendar' }
  )

const tasksWidget = makeWidget(
  'google-tasks',
  { googleConnected: true, selectedTaskListId: 'one', showCompleted: true },
  { id: 'tasks-1', title: 'My tasks' }
)

const cardOf = (page: Page, id: string) => page.locator(`[data-widget-id="${id}"]`)
const calendar = (page: Page) => cardOf(page, 'cal-1')
const tasks = (page: Page) => cardOf(page, 'tasks-1')

const arrow = (page: Page, direction: 'Previous' | 'Next') =>
  calendar(page)
    .getByRole('button', { name: `${direction} month` })
    .or(calendar(page).locator(`button:has(.lucide-chevron-${direction === 'Next' ? 'right' : 'left'})`))

/** Shows the events of a day: the agenda in the card, or the dialog of the first version. */
async function showDay(page: Page, day: number, which: 'first' | 'last' = 'first') {
  const close = page.getByRole('button', { name: 'Close' }).first()
  if (await close.isVisible()) await close.click()
  await calendar(page).locator('button').filter({ hasText: new RegExp(`^${day}(\\+\\d+)?$`) })[which]().click()
}

const comeBackToTab = (page: Page) => page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))

const row = (page: Page, title: string) => tasks(page).getByRole('listitem').filter({ hasText: title })
const done = (page: Page, title: string) => row(page, title).getByRole('button', { name: 'Mark as not done' })
const open = (page: Page, title: string) => row(page, title).getByRole('button', { name: 'Mark as done' })

async function chooseList(page: Page, id: string) {
  const select = tasks(page).locator('select')
  if (await select.count()) return select.selectOption(id)
  await tasks(page).getByRole('button', { name: 'Choose list' }).click()
  await page.getByRole('menuitem', { name: `List ${id}` }).click()
}

test.describe('calendar', () => {
  test.use({ allowedErrors: [/Failed to load resource|Google Calendar|fetch(ing)? events/i] })

  test('an all-day event shows on each of its days and not on its end date', async ({ context, seedStorage, openNewTab }) => {
    await fakeCalendarApi(context, { primary: [event('Offsite', { date: '2026-01-20' }, { date: '2026-01-23' })] })
    await seedStorage({ pages: [makePage([calendarWidget()])] })
    const page = await openNewTab({ time: NOW })

    for (const day of [20, 21, 22]) {
      await showDay(page, day)
      await expect(page.getByText('Offsite'), `day ${day}`).toBeVisible()
    }
    for (const day of [19, 23]) {
      await showDay(page, day)
      await expect(page.getByText('Offsite'), `day ${day}`).toBeHidden()
    }
  })

  test('an event that ends at midnight does not show on the next day', async ({ context, seedStorage, openNewTab }) => {
    await fakeCalendarApi(context, { primary: [event('Concert', at(20, 22), at(21, 0))] })
    await seedStorage({ pages: [makePage([calendarWidget()])] })
    const page = await openNewTab({ time: NOW })

    await showDay(page, 20)
    await expect(page.getByText('Concert')).toBeVisible()
    await showDay(page, 21)
    await expect(page.getByText('Concert')).toBeHidden()
  })

  test('the last visible days of the next month have their events', async ({ context, seedStorage, openNewTab }) => {
    await fakeCalendarApi(context, {
      primary: [event('Month end', at(28, 10, 0, 1), at(28, 11, 0, 1)), event('Next month', at(1, 10, 0, 2), at(1, 11, 0, 2))],
    })
    await seedStorage({ pages: [makePage([calendarWidget({ firstDayOfWeek: 1 })])] })
    const page = await openNewTab({ time: NOW })

    await arrow(page, 'Next').click()
    await expect(calendar(page)).toContainText('February 2026')
    await showDay(page, 28, 'last')
    await expect(page.getByText('Month end')).toBeVisible()
    await showDay(page, 1, 'last')
    await expect(page.getByText('Next month', { exact: true })).toBeVisible()
  })

  test('events are sorted by moment, also when their time zones differ', async ({ context, seedStorage, openNewTab }) => {
    const later = new Date(2026, 0, 20, 12, 30)
    const earlier = new Date(2026, 0, 20, 12)
    const inZone = (date: Date, hours: number) => {
      const shifted = new Date(date.getTime() + hours * 3_600_000).toISOString().slice(0, 19)
      return { dateTime: `${shifted}+0${hours}:00` }
    }
    await fakeCalendarApi(context, {
      primary: [event('Later call', inZone(later, 1), inZone(later, 1)), event('Earlier call', inZone(earlier, 9), inZone(earlier, 9))],
    })
    await seedStorage({ pages: [makePage([calendarWidget()])] })
    const page = await openNewTab({ time: NOW })

    await showDay(page, 20)
    await expect(page.getByText('Later call')).toBeVisible()
    const text = await page.locator('body').innerText()
    expect(text.indexOf('Earlier call')).toBeLessThan(text.indexOf('Later call'))
  })

  test('week numbers have their own column and follow ISO 8601 for weeks from Monday', async ({ context, seedStorage, openNewTab }) => {
    await fakeCalendarApi(context, { primary: [] })
    await seedStorage({ pages: [makePage([calendarWidget({ firstDayOfWeek: 1, showWeekNumbers: true })])] })
    const page = await openNewTab({ time: new Date(2027, 0, 15, 12) })

    await expect(calendar(page).getByText('53', { exact: true })).toBeVisible()
    const offset = (text: string) =>
      calendar(page).getByText(text, { exact: true }).evaluate((element) => (element as HTMLElement).offsetTop)
    expect(await offset('Su')).toBe(await offset('Mo'))
  })

  test('week numbers of weeks from Sunday belong to the row they stand in', async ({ context, seedStorage, openNewTab }) => {
    await fakeCalendarApi(context, { primary: [] })
    await seedStorage({ pages: [makePage([calendarWidget({ showWeekNumbers: true })])] })
    const page = await openNewTab({ time: NOW })

    await expect(calendar(page)).toContainText('January 2026')
    await expect(calendar(page).getByText('W', { exact: true })).toBeVisible()
    await expect(calendar(page).getByText('52', { exact: true })).toHaveCount(0)
  })

  test('events beyond the first page of the answer are loaded', async ({ context, seedStorage, openNewTab }) => {
    const api = await fakeCalendarApi(context, {
      primary: [event('First', at(20, 9), at(20, 10)), event('Second', at(20, 11), at(20, 12)), event('Third', at(20, 13), at(20, 14))],
    })
    api.pageSize = 1
    await seedStorage({ pages: [makePage([calendarWidget()])] })
    const page = await openNewTab({ time: NOW })

    await showDay(page, 20)
    await expect(page.getByText('First')).toBeVisible()
    await expect(page.getByText('Third')).toBeVisible()
  })

  test('a failed load says so instead of showing an empty calendar', async ({ context, seedStorage, openNewTab }) => {
    const api = await fakeCalendarApi(context, { primary: [event('Dentist', at(20, 9), at(20, 10))] })
    api.status.primary = 500
    await seedStorage({ pages: [makePage([calendarWidget()])] })
    const page = await openNewTab({ time: NOW })

    await expect(calendar(page).getByText('Something went wrong')).toBeVisible()
    const requests = api.requests.length
    api.status = {}
    await calendar(page).getByRole('button', { name: 'Try again' }).click()
    await showDay(page, 20)
    await expect(page.getByText('Dentist')).toBeVisible()
    expect(requests, 'requests before trying again').toBe(1)
  })

  test('one failing calendar is reported and the others stay visible', async ({ context, seedStorage, openNewTab }) => {
    const api = await fakeCalendarApi(context, { primary: [event('Dentist', at(20, 9), at(20, 10))], team: [] })
    api.status.team = 500
    await seedStorage({ pages: [makePage([calendarWidget({ selectedCalendars: ['primary', 'team'] })])] })
    const page = await openNewTab({ time: NOW })

    await showDay(page, 20)
    await expect(page.getByText('Dentist')).toBeVisible()
    await expect(calendar(page).getByText('1 calendar not loaded')).toBeVisible()
  })

  test('an expired token is replaced without asking the user', async ({ context, seedStorage, openNewTab }) => {
    const api = await fakeCalendarApi(context, { primary: [] })
    await seedStorage({ pages: [makePage([calendarWidget()])] })
    const page = await openNewTab({ time: NOW })
    await expect(calendar(page)).toContainText('January 2026')

    api.events.primary = [event('Dentist', at(20, 9), at(20, 10))]
    api.rejectNext = 1
    await calendar(page).getByRole('button', { name: 'Refresh' }).click()
    await expect.poll(() => api.rejectNext).toBe(0)
    await page.waitForTimeout(300)
    await showDay(page, 20)
    await expect(page.getByText('Dentist')).toBeVisible()
  })

  test('a refresh is not lost when the user changes the month meanwhile', async ({ context, seedStorage, openNewTab }) => {
    const api = await fakeCalendarApi(context, { primary: [] })
    await seedStorage({ pages: [makePage([calendarWidget()])] })
    const page = await openNewTab({ time: NOW })
    await expect(calendar(page)).toContainText('January 2026')

    api.events.primary = [event('New meeting', at(20, 9), at(20, 10))]
    const held = gate()
    api.hold = held.wait
    const before = api.requests.length
    await calendar(page).getByRole('button', { name: 'Refresh' }).click()
    await expect.poll(() => api.requests.filter((url) => url.pathname.endsWith('/events')).length).toBe(2)
    expect(api.requests.length).toBeGreaterThan(before)
    await arrow(page, 'Next').click()
    held.open()
    await page.waitForTimeout(300)
    await arrow(page, 'Previous').click()
    await showDay(page, 20)
    await expect(page.getByText('New meeting')).toBeVisible()
  })

  test('today moves on when the tab is still open the next day', async ({ context, seedStorage, openNewTab }) => {
    await fakeCalendarApi(context, { primary: [] })
    await seedStorage({ pages: [makePage([calendarWidget()])] })
    const page = await openNewTab({ time: NOW })
    const today = calendar(page).locator('.today-cell, [aria-current="date"]')
    await expect(today).toHaveText('15')

    await page.clock.setFixedTime(new Date(2026, 0, 16, 9))
    await comeBackToTab(page)
    await expect(today).toHaveText('16')
  })

  test('the agenda, the day dialog and the week view show the events', async ({ context, seedStorage, openNewTab }) => {
    await fakeCalendarApi(context, {
      primary: [
        event('Design critique', at(15, 10), at(15, 11)),
        event('Sprint sync', at(15, 14, 30), at(15, 15)),
        ...[1, 2, 3, 4, 5, 6].map((n) => event(`Talk ${n}`, at(20, 8 + n), at(20, 9 + n))),
        event('Retro', at(17, 16), at(17, 17)),
      ],
    })
    await seedStorage({ pages: [makePage([calendarWidget()])] })
    const page = await openNewTab({ time: NOW })
    const card = calendar(page)

    await expect(card.getByRole('button', { name: /2:30\sPM Sprint sync/ })).toBeVisible()
    await showDay(page, 20)
    await expect(card.getByText('Talk 6')).toBeHidden()
    await card.getByRole('button', { name: '2 more' }).click()
    const dialog = page.getByRole('dialog', { name: 'Tuesday, January 20, 2026' })
    await expect(dialog.getByText('Talk 6')).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(dialog).toBeHidden()

    await card.getByRole('button', { name: 'Week view' }).click()
    await card.getByRole('button', { name: 'Today' }).click()
    await expect(card).toContainText('Jan 11 - Jan 17, 2026')
    await expect(card.getByText('Retro')).toBeVisible()
    await expect(card.getByText('Talk 1')).toBeHidden()
  })
})

test.describe('google tasks', () => {
  test.use({ allowedErrors: [/Failed to load resource|Google Tasks|(toggling|saving) task/i] })

  test('checking and renaming a task keep its notes and due date', async ({ context, seedStorage, openNewTab }) => {
    const kept = { notes: 'Two litres', due: '2026-01-20T00:00:00.000Z' }
    const api = await fakeTasksApi(context, { one: [{ id: 'a', title: 'Buy milk', status: 'needsAction', ...kept }] })
    await seedStorage({ pages: [makePage([tasksWidget])] })
    const page = await openNewTab({ time: NOW })

    await open(page, 'Buy milk').click()
    await expect.poll(() => api.writes.length).toBe(1)
    await expect.poll(() => api.lists.one[0]).toMatchObject({ title: 'Buy milk', status: 'completed', ...kept })

    await row(page, 'Buy milk').hover()
    await row(page, 'Buy milk')
      .getByRole('button', { name: 'Edit task' })
      .or(tasks(page).locator('button:has(.lucide-pencil)'))
      .click()
    await page.keyboard.press('Control+a')
    await page.keyboard.type('Buy oat milk')
    await page.keyboard.press('Enter')
    await expect.poll(() => api.lists.one[0]).toMatchObject({ title: 'Buy oat milk', status: 'completed', ...kept })
  })

  test('tasks beyond the first page of the answer are loaded', async ({ context, seedStorage, openNewTab }) => {
    await fakeTasksApi(context, {
      one: Array.from({ length: 101 }, (_, index) => ({ id: `t${index}`, title: `Task ${index}.`, status: 'needsAction' as const })),
    })
    await seedStorage({ pages: [makePage([tasksWidget])] })
    const page = await openNewTab({ time: NOW })

    await expect(tasks(page).getByText('Task 99.')).toBeAttached()
    await expect(tasks(page).getByText('Task 100.')).toBeAttached()
  })

  test('undoing a failed change leaves the other changes alone', async ({ context, seedStorage, openNewTab }) => {
    const api = await fakeTasksApi(context, {
      one: [{ id: 'a', title: 'Alpha', status: 'needsAction' }, { id: 'b', title: 'Beta', status: 'needsAction' }],
    })
    api.writeStatus.a = 500
    const held = gate()
    api.holdWrite.a = held.wait
    await seedStorage({ pages: [makePage([tasksWidget])] })
    const page = await openNewTab({ time: NOW })

    await open(page, 'Alpha').click()
    await open(page, 'Beta').click()
    await expect(done(page, 'Beta')).toBeVisible()
    held.open()
    await expect(open(page, 'Alpha')).toBeVisible()
    await expect.poll(() => api.lists.one[1].status).toBe('completed')
    await expect(done(page, 'Beta')).toBeVisible()
    await expect(tasks(page).getByRole('button', { name: 'Retry' })).toBeVisible()
  })

  test('a load that started before a change does not undo it on screen', async ({ context, seedStorage, openNewTab }) => {
    const api = await fakeTasksApi(context, { one: [{ id: 'a', title: 'Alpha', status: 'needsAction' }] })
    await seedStorage({ pages: [makePage([tasksWidget])] })
    const page = await openNewTab({ time: NOW })
    await expect(open(page, 'Alpha')).toBeVisible()

    const held = gate()
    api.holdLoad = held.wait
    await comeBackToTab(page)
    await expect.poll(() => api.loads).toBe(2)
    await open(page, 'Alpha').click()
    await expect.poll(() => api.lists.one[0].status).toBe('completed')
    held.open()
    await page.waitForTimeout(400)
    await expect(done(page, 'Alpha')).toBeVisible()
  })

  test('a list that fails to load does not show the tasks of the previous list', async ({ context, seedStorage, openNewTab }) => {
    const api = await fakeTasksApi(context, { one: [{ id: 'a', title: 'Alpha', status: 'needsAction' }], two: [] })
    api.listStatus.two = 500
    await seedStorage({ pages: [makePage([tasksWidget])] })
    const page = await openNewTab({ time: NOW })
    await expect(row(page, 'Alpha')).toBeVisible()

    await chooseList(page, 'two')
    await expect(tasks(page).getByText('Something went wrong')).toBeVisible()
    await expect(row(page, 'Alpha')).toBeHidden()
  })

  test('a new task goes to its own list when the user changes the list meanwhile', async ({ context, seedStorage, openNewTab }) => {
    const api = await fakeTasksApi(context, { one: [], two: [{ id: 'b', title: 'Beta', status: 'needsAction' }] })
    const held = gate()
    api.holdWrite.new = held.wait
    await seedStorage({ pages: [makePage([tasksWidget])] })
    const page = await openNewTab({ time: NOW })

    await tasks(page).getByPlaceholder(/Add a task/).fill('Alpha')
    await page.keyboard.press('Enter')
    await expect.poll(() => api.writes.length).toBe(1)
    await chooseList(page, 'two')
    await expect.poll(() => api.loads).toBe(2)
    held.open()
    await expect(row(page, 'Beta')).toBeVisible()
    await page.waitForTimeout(300)
    await expect(row(page, 'Alpha')).toBeHidden()

    await chooseList(page, 'one')
    await expect(row(page, 'Alpha')).toBeVisible()
  })

  test('the input keeps the focus after adding a task', async ({ context, seedStorage, openNewTab }) => {
    await fakeTasksApi(context, { one: [] })
    await seedStorage({ pages: [makePage([tasksWidget])] })
    const page = await openNewTab({ time: NOW })
    const input = tasks(page).getByPlaceholder(/Add a task/)

    await input.fill('Alpha')
    await input.press('Enter')
    await expect(row(page, 'Alpha')).toBeVisible()
    await expect(input).toHaveValue('')
    await expect(input).toBeFocused()
  })

  test('a load that succeeds in the background clears the error', async ({ context, seedStorage, openNewTab }) => {
    const api = await fakeTasksApi(context, { one: [{ id: 'a', title: 'Alpha', status: 'needsAction' }] })
    api.listStatus.one = 500
    await seedStorage({ pages: [makePage([tasksWidget])] })
    const page = await openNewTab({ time: NOW })
    await expect(tasks(page).getByText('Something went wrong')).toBeVisible()

    api.listStatus = {}
    await comeBackToTab(page)
    await expect(row(page, 'Alpha')).toBeVisible()
    await expect(tasks(page).getByText('Something went wrong')).toBeHidden()
  })

  test('an expired token is replaced without asking the user', async ({ context, seedStorage, openNewTab }) => {
    const api = await fakeTasksApi(context, { one: [{ id: 'a', title: 'Alpha', status: 'needsAction' }] })
    api.rejectNext = 2
    await seedStorage({ pages: [makePage([tasksWidget])] })
    const page = await openNewTab({ time: NOW })

    await expect(row(page, 'Alpha')).toBeVisible()
  })
})
