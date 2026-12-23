import type { BrowserContext, Page as Tab } from '@playwright/test'

import type { BookmarkWidgetConfig, NotesWidgetConfig, Page, Settings, Widget } from '../src/types'
import { expect, test } from './fixtures'
import { makeAIChat, makePage, makeWidget, notesStorageKey } from './seed'
import { stubGoogleAuth } from './stubs'

const OLD = '2026-01-15T12:00:00.000Z'

const settings: Settings = {
  id: 'global-settings',
  theme: 'modern-light',
  grid_columns: 3,
  grid_gap: 24,
  created_at: OLD,
  updated_at: OLD,
}

const notes = (overrides: Partial<Widget> = {}) =>
  makeWidget('notes', { content: '' } as NotesWidgetConfig, { id: 'notes-1', title: 'Notes', ...overrides })

const bookmarks = (urls: string[], overrides: Partial<Widget> = {}) =>
  makeWidget(
    'bookmark',
    { bookmarks: urls.map((url, index) => ({ id: `b${index}`, title: `Link ${index}`, url })) } as BookmarkWidgetConfig,
    { id: 'bookmarks-1', title: 'Links', ...overrides }
  )

const pomodoroConfig = {
  focusDuration: 25,
  shortBreakDuration: 5,
  longBreakDuration: 15,
  sessionsUntilLongBreak: 4,
  autoStartBreaks: false,
  soundEnabled: true,
}

const backup = (data: Record<string, unknown>, version: unknown = '1.0.0') =>
  JSON.stringify({ version, exportDate: OLD, data })

const read = <T>(tab: Tab, key: string): Promise<T> =>
  tab.evaluate(async (name) => (await chrome.storage.local.get(name))[name] as never, key)

const readPages = (tab: Tab) => read<Page[]>(tab, 'pages')
const readWidgetIds = async (tab: Tab) => (await readPages(tab)).map(({ widgets }) => widgets.map(({ id }) => id))

async function openSettings(tab: Tab, section?: string) {
  await tab.getByRole('button', { name: 'Open settings' }).click()
  await expect(tab.getByRole('heading', { name: 'Settings', exact: true })).toBeVisible()
  if (section) await tab.getByRole('button', { name: section, exact: true }).click()
}

async function chooseFile(tab: Tab, content: string) {
  await tab
    .locator('input[type="file"]')
    .setInputFiles({ name: 'backup.json', mimeType: 'application/json', buffer: Buffer.from(content) })
}

async function importFile(tab: Tab, content: string, mode: 'Merge' | 'Replace') {
  await openSettings(tab, 'Sync and backup')
  await chooseFile(tab, content)
  await tab.getByRole('button', { name: new RegExp(`^${mode}`) }).click()
  await tab.getByRole('button', { name: 'Import', exact: true }).click()
  await expect(tab.getByRole('dialog')).toHaveCount(0)
}

async function openConfig(tab: Tab) {
  await tab.locator('[data-widget-id]').first().hover()
  await tab.getByTitle('Widget options').first().click()
  await tab.getByText('Configure', { exact: true }).click()
}

async function stubDrive(context: BrowserContext, data: Record<string, unknown>) {
  await stubGoogleAuth(context)
  const uploads: string[] = []
  const file = { id: 'sync-file', name: 'browser-launchpad-sync.json', modifiedTime: OLD }
  await context.route('https://www.googleapis.com/drive/v3/files**', (route) => {
    const isDownload = new URL(route.request().url()).searchParams.get('alt') === 'media'
    return route.fulfill({
      json: isDownload ? { version: '2.0.0', syncedAt: OLD, data } : { files: [file] },
      headers: { 'access-control-allow-origin': '*' },
    })
  })
  await context.route('https://www.googleapis.com/upload/drive/v3/**', (route) => {
    uploads.push(route.request().postData() ?? '')
    return route.fulfill({ json: file, headers: { 'access-control-allow-origin': '*' } })
  })
  return { uploads }
}

test.beforeEach(async ({ context }) => {
  await context.route('https://www.google.com/s2/favicons*', (route) => route.fulfill({ status: 200, body: '' }))
})

test.describe('appearance', () => {
  test('choosing a theme keeps the spacing and columns that were just set', async ({ seedStorage, openNewTab }) => {
    await seedStorage({ settings, pages: [makePage([])] })
    const tab = await openNewTab()
    await openSettings(tab)
    await tab.locator('#spacing').fill('40')
    await tab.getByRole('button', { name: /Dark Elegance/ }).click()
    await expect(tab.locator('#spacing')).toHaveValue('40')
    await tab.getByRole('button', { name: 'Done' }).click()
    await expect.poll(() => read<Settings>(tab, 'settings')).toMatchObject({ theme: 'dark-elegance', grid_gap: 40 })
  })

  test('the number of columns applies at once and survives a reload', async ({ seedStorage, openNewTab }) => {
    await seedStorage({ settings, pages: [makePage([])] })
    const tab = await openNewTab()
    await openSettings(tab)
    const columns = tab.getByRole('group', { name: 'Columns' })
    await columns.getByRole('button', { name: '5' }).click()
    await expect.poll(async () => (await read<Settings>(tab, 'settings')).grid_columns).toBe(5)
    await tab.reload()
    await openSettings(tab)
    await expect(columns.getByRole('button', { name: '5' })).toHaveAttribute('aria-pressed', 'true')
  })
})

test('Escape in a question closes only the question', async ({ seedStorage, openNewTab }) => {
  await seedStorage({ settings, pages: [makePage([])] })
  const tab = await openNewTab()
  await openSettings(tab, 'About')
  await tab.getByRole('button', { name: 'Reset', exact: true }).click()
  await expect(tab.getByRole('heading', { name: 'Reset to defaults?' })).toBeVisible()
  await tab.keyboard.press('Escape')
  await expect(tab.getByRole('heading', { name: 'Reset to defaults?' })).toBeHidden()
  await expect(tab.getByRole('heading', { name: 'Settings', exact: true })).toBeVisible()
})

test('reset clears the look, and leaves pages and Google alone', async ({
  context,
  seedStorage,
  openNewTab,
}) => {
  await stubDrive(context, { pages: [makePage([notes()])], settings })
  const revoked: string[] = []
  await context.route('https://oauth2.googleapis.com/revoke**', (route) => {
    revoked.push(route.request().url())
    return route.fulfill({ status: 200 })
  })
  await seedStorage({
    settings: { ...settings, theme: 'dark-elegance', grid_columns: 5 },
    pages: [makePage([notes()])],
  })
  const tab = await openNewTab()
  await openSettings(tab, 'About')
  await tab.getByRole('button', { name: 'Reset', exact: true }).click()
  await tab.getByRole('alertdialog').getByRole('button', { name: 'Reset', exact: true }).click()
  await expect
    .poll(() => read<Settings>(tab, 'settings'))
    .toMatchObject({ theme: 'modern-light', grid_columns: 3, grid_gap: 16 })
  expect(await readWidgetIds(tab)).toEqual([['notes-1']])
  expect(revoked).toEqual([])
})

test.describe('Google Drive', () => {
  test('nothing is reported to someone who never connected it', async ({ seedStorage, openNewTab }) => {
    await seedStorage({
      settings,
      pages: [makePage([])],
      google_drive_sync_state: { lastSyncedAt: null, lastRestoredAt: null, lastError: 'OAuth2 not granted or revoked.' },
    })
    const tab = await openNewTab()
    await openSettings(tab, 'Sync and backup')
    await expect(tab.getByRole('button', { name: 'Connect', exact: true })).toBeVisible()
    await expect(tab.getByRole('alert')).toHaveCount(0)
  })

  test('disconnecting asks first and says what stops working', async ({ context, seedStorage, openNewTab }) => {
    await stubDrive(context, { pages: [makePage([notes()])], settings })
    const revoked: string[] = []
    await context.route('https://oauth2.googleapis.com/revoke**', (route) => {
      revoked.push(route.request().url())
      return route.fulfill({ status: 200 })
    })
    await seedStorage({ settings, pages: [makePage([notes()])] })
    const tab = await openNewTab()
    await openSettings(tab, 'Sync and backup')
    await tab.getByRole('button', { name: 'Disconnect' }).click()
    await expect(tab.getByRole('alertdialog')).toContainText('Google Calendar and Google Tasks')
    expect(revoked).toEqual([])
    await tab.getByRole('alertdialog').getByRole('button', { name: 'Disconnect' }).click()
    await expect.poll(() => revoked.length).toBe(1)
  })

  test('restore adds the pages from Drive', async ({ context, seedStorage, openNewTab }) => {
    await stubDrive(context, { pages: [makePage([notes()])], settings: { ...settings, theme: 'dark-elegance' } })
    await seedStorage({ settings, pages: [makePage([], { layout_updated_at: '2025-01-01T00:00:00.000Z' })] })
    const tab = await openNewTab()
    await openSettings(tab, 'Sync and backup')
    await tab.getByRole('button', { name: 'Restore' }).click()
    await tab.getByRole('alertdialog').getByRole('button', { name: 'Restore' }).click()
    await expect.poll(async () => (await read<Settings>(tab, 'settings')).theme).toBe('dark-elegance')
    expect(await readWidgetIds(tab)).toEqual([['notes-1']])
  })
})

test.describe('Google Drive, offline', () => {
  test.use({ allowedErrors: [/status of 503/] })

  test('a disconnect that did not reach Google is reported', async ({ context, seedStorage, openNewTab }) => {
    await stubDrive(context, { pages: [makePage([notes()])], settings })
    await context.route('https://oauth2.googleapis.com/revoke**', (route) => route.fulfill({ status: 503 }))
    await seedStorage({ settings, pages: [makePage([notes()])] })
    const tab = await openNewTab()
    await openSettings(tab, 'Sync and backup')
    await tab.getByRole('button', { name: 'Disconnect' }).click()
    await tab.getByRole('alertdialog').getByRole('button', { name: 'Disconnect' }).click()
    await expect(tab.getByRole('alert')).toContainText('still connected')
    await expect(tab.getByRole('button', { name: 'Disconnect' })).toBeVisible()
  })
})

test.describe('export', () => {
  const exportData = async (tab: Tab) => {
    const download = tab.waitForEvent('download')
    await tab.getByRole('button', { name: 'Export', exact: true }).click()
    const stream = await (await download).createReadStream()
    const chunks: Buffer[] = []
    for await (const chunk of stream) chunks.push(chunk as Buffer)
    return Buffer.concat(chunks).toString()
  }

  test('it holds no key and nothing that belongs to this device', async ({ seedStorage, openNewTab }) => {
    const weather = makeWidget('weather', { city: '', units: 'celsius', apiKey: 'old-weather-key' } as never)
    await seedStorage({
      settings,
      pages: [makePage([weather, notes()])],
      grantedOauthScopes: ['drive'],
      sync_tombstones: { gone: { kind: 'page', id: 'gone', deletedAt: OLD } },
      [notesStorageKey('notes-1')]: { v: 1, updatedAt: OLD, data: { content: 'Remember the milk' } },
    })
    const tab = await openNewTab()
    await openSettings(tab, 'Sync and backup')
    const content = await exportData(tab)
    expect(content).toContain('Remember the milk')
    expect(content).not.toContain('old-weather-key')
    expect(content).not.toContain('grantedOauthScopes')
    expect(content).not.toContain('sync_tombstones')
  })

  test('everything comes back in an empty browser', async ({ seedStorage, openNewTab }) => {
    const pomodoro = makeWidget('pomodoro', pomodoroConfig, { id: 'pomodoro-1' })
    const todo = makeWidget('todo', { items: [], tags: [], sortBy: 'manual', filter: 'all' }, { id: 'todo-1' })
    const stored = {
      settings: { ...settings, theme: 'arctic-frost' },
      pages: [makePage([notes(), todo, pomodoro])],
      [notesStorageKey('notes-1')]: { v: 1, updatedAt: OLD, data: { content: 'Remember the milk' } },
      'todo-list-todo-widget-todo-1': { v: 1, updatedAt: OLD, data: { items: [], tags: ['home'], sortBy: 'manual', filter: 'all' } },
      'pomodoro-history-pomodoro-1': { v: 1, updatedAt: OLD, data: [{ date: '2026-01-15', sessions: [] }] },
    }
    await seedStorage(stored)
    const tab = await openNewTab()
    await openSettings(tab, 'Sync and backup')
    const content = await exportData(tab)

    await tab.evaluate(() => chrome.storage.local.clear())
    await tab.reload()
    await importFile(tab, content, 'Replace')
    expect(await readWidgetIds(tab)).toEqual([['notes-1', 'todo-1', 'pomodoro-1']])
    expect((await read<Settings>(tab, 'settings')).theme).toBe('arctic-frost')
    await expect(tab.getByText('Remember the milk')).toBeVisible()
    expect(await read(tab, 'todo-list-todo-widget-todo-1')).toMatchObject({ data: { tags: ['home'] } })
    expect(await read(tab, 'pomodoro-history-pomodoro-1')).toMatchObject({ data: [{ date: '2026-01-15' }] })
  })
})

test.describe('import', () => {
  test('takes every kind of widget and ordinary text that looks like code', async ({ seedStorage, openNewTab }) => {
    await seedStorage({ settings, pages: [makePage([])] })
    const tasks = makeWidget('google-tasks', { googleConnected: false, showCompleted: true }, { id: 'tasks-1' })
    const text = `<script> and onclick= and eval( ${'long '.repeat(30_000)}`
    const tab = await openNewTab()
    await importFile(
      tab,
      backup({
        pages: [makePage([tasks, notes()], { id: 'page-2', name: 'Work' })],
        [notesStorageKey('notes-1')]: { content: text },
      }),
      'Merge'
    )
    expect(await readWidgetIds(tab)).toEqual([[], ['tasks-1', 'notes-1']])
    expect(await read(tab, notesStorageKey('notes-1'))).toMatchObject({ data: { content: text } })
  })

  test('leaves out only the bookmarks that are not web addresses', async ({ seedStorage, openNewTab }) => {
    await seedStorage({ settings, pages: [makePage([])] })
    const links = bookmarks(['https://example.com/?q=javascript:', 'javascript:alert(1)', 'http://example.org'])
    const tab = await openNewTab()
    await openSettings(tab, 'Sync and backup')
    await chooseFile(tab, backup({ pages: [makePage([links])] }))
    await expect(tab.getByText('1 bookmark without a web address will be left out.')).toBeVisible()
    await tab.getByRole('button', { name: /^Replace/ }).click()
    await tab.getByRole('button', { name: 'Import', exact: true }).click()
    await expect(tab.getByRole('dialog')).toHaveCount(0)
    const [{ widgets }] = await readPages(tab)
    expect((widgets[0].config as BookmarkWidgetConfig).bookmarks.map(({ url }) => url)).toEqual([
      'https://example.com/?q=javascript:',
      'http://example.org',
    ])
  })

  test('leaves out AI Chat and its key from an older backup, and says so', async ({ seedStorage, openNewTab }) => {
    await seedStorage({ settings, pages: [makePage([])] })
    const tab = await openNewTab()
    await openSettings(tab, 'Sync and backup')
    await chooseFile(
      tab,
      backup({
        pages: [makePage([makeAIChat('chat-1'), notes()])],
        ai_config: { activeProvider: 'openai', openai: { apiKey: 'sk-secret', model: 'gpt-4o' } },
      })
    )
    await expect(tab.getByText('1 page and 1 widget')).toBeVisible()
    await expect(tab.getByText('1 AI Chat widget will be left out.')).toBeVisible()
    await tab.getByRole('button', { name: /^Replace/ }).click()
    await tab.getByRole('button', { name: 'Import', exact: true }).click()
    await expect(tab.getByRole('dialog')).toHaveCount(0)
    expect(await readWidgetIds(tab)).toEqual([['notes-1']])
    expect(await read(tab, 'ai_config')).toBeUndefined()
  })

  test('merge keeps the newer notes and a widget that moved to another page', async ({
    seedStorage,
    openNewTab,
  }) => {
    const key = notesStorageKey('notes-1')
    await seedStorage({
      settings,
      pages: [makePage([]), makePage([notes()], { id: 'page-2', name: 'Work', order: 1 })],
      [key]: { v: 1, updatedAt: '2026-02-01T00:00:00.000Z', data: { content: 'New text' } },
    })
    const tab = await openNewTab()
    await importFile(
      tab,
      backup({
        settings: { ...settings, theme: 'dark-elegance' },
        pages: [makePage([notes(), notes({ id: 'notes-2' })])],
        [key]: { v: 1, updatedAt: OLD, data: { content: 'Old text' } },
      }),
      'Merge'
    )
    expect(await read(tab, key)).toMatchObject({ data: { content: 'New text' } })
    expect(await readWidgetIds(tab)).toEqual([['notes-2'], ['notes-1']])
    expect((await read<Settings>(tab, 'settings')).theme).toBe('modern-light')
  })

  test('the next Drive sync does not undo it', async ({ context, seedStorage, openNewTab }) => {
    const deletedAt = '2026-03-01T00:00:00.000Z'
    const current = makePage([notes()])
    const tombstones = {
      'page-2': { kind: 'page', id: 'page-2', deletedAt },
      'notes-2': { kind: 'widget', id: 'notes-2', deletedAt },
    }
    const { uploads } = await stubDrive(context, { pages: [current], settings, tombstones })
    await seedStorage({ settings, pages: [current], sync_tombstones: tombstones })
    const tab = await openNewTab()
    await importFile(
      tab,
      backup({ pages: [makePage([notes({ id: 'notes-2' })], { id: 'page-2', name: 'Work' })] }),
      'Replace'
    )
    await expect.poll(() => uploads.at(-1) ?? '').toContain('"notes-2"')
    const uploadCount = uploads.length
    await tab.reload()
    await expect.poll(() => uploads.length).toBeGreaterThan(uploadCount)
    const pages = await readPages(tab)
    expect(pages.map(({ id, widgets }) => [id, widgets.map((widget) => widget.id)])).toEqual([['page-2', ['notes-2']]])
  })

  test('ids that are used twice become unique', async ({ seedStorage, openNewTab }) => {
    await seedStorage({ settings, pages: [makePage([])] })
    const tab = await openNewTab()
    await importFile(
      tab,
      backup({
        pages: [makePage([notes(), notes({ title: 'Second' })]), makePage([notes()], { name: 'Copy', order: 1 })],
      }),
      'Replace'
    )
    const pages = await readPages(tab)
    const ids = pages.flatMap(({ id, widgets }) => [id, ...widgets.map((widget) => widget.id)])
    expect(ids).toHaveLength(5)
    expect(new Set(ids).size).toBe(5)
    expect(pages.every(({ id, widgets }) => widgets.every((widget) => widget.page_id === id))).toBe(true)
  })

  test('more pages than the limit all arrive and can be opened', async ({ seedStorage, openNewTab }) => {
    await seedStorage({ settings, pages: [makePage([])] })
    const pages = Array.from({ length: 12 }, (_, order) => makePage([], { id: `p${order}`, name: `Tab ${order}`, order }))
    const tab = await openNewTab()
    await importFile(tab, backup({ pages }), 'Replace')
    await tab.getByRole('button', { name: 'Tab 11', exact: true }).click()
    expect(await readPages(tab)).toHaveLength(12)
  })

  for (const [name, content, message] of [
    ['is not JSON', '{ "version": ', 'can’t be read'],
    ['is something else', '{"name":"package","version":"1.0.0"}', 'not a Launchpad backup'],
    ['has a number as version', backup({ pages: [] }, 1), 'not a Launchpad backup'],
    ['is from a newer version', backup({ pages: [] }, '2.0.0'), 'has version 2.0.0'],
    ['has a broken page', backup({ pages: [{ id: 'page-9', name: 'Broken' }] }), 'Page 1 in this file is broken'],
    ['has an unknown widget', backup({ pages: [makePage([notes({ type: 'radio' as never })])] }), 'unknown type “radio”'],
  ]) {
    test(`a file that ${name} is refused and changes nothing`, async ({ seedStorage, openNewTab }) => {
      await seedStorage({ settings, pages: [makePage([notes()])] })
      const tab = await openNewTab()
      await openSettings(tab, 'Sync and backup')
      await chooseFile(tab, content)
      await expect(tab.getByRole('alert')).toContainText(message)
      expect(await readWidgetIds(tab)).toEqual([['notes-1']])
    })
  }
})

test.describe('widget configuration', () => {
  test('a number can be cleared and typed again, and only a valid one is saved', async ({
    seedStorage,
    openNewTab,
  }) => {
    await seedStorage({ settings, pages: [makePage([makeWidget('pomodoro', pomodoroConfig)])] })
    const tab = await openNewTab()
    await openConfig(tab)
    const focus = tab.locator('input[type="number"]').first()
    await focus.fill('')
    await expect(focus).toHaveValue('')
    await focus.fill('-5')
    await tab.getByRole('button', { name: /^Save/ }).click()
    await expect(focus).toBeFocused()
    await expect(tab.getByText('Enter a whole number from 1 to 120 minutes')).toBeVisible()
    await focus.fill('50')
    await tab.getByRole('button', { name: /^Save/ }).click()
    await expect
      .poll(async () => (await readPages(tab))[0].widgets[0].config)
      .toEqual({ ...pomodoroConfig, focusDuration: 50 })
  })

  test('typing 15 as the X page time gives 15', async ({ seedStorage, openNewTab, context }) => {
    await context.route('https://x.com/**', (route) => route.fulfill({ status: 401 }))
    const config = { refreshMinutes: 5, timelineType: 'following', tweetsPerPage: 3, scrollIntervalSeconds: 5 } as const
    await seedStorage({ settings, pages: [makePage([makeWidget('x-timeline', config)])] })
    const tab = await openNewTab()
    await openConfig(tab)
    const seconds = tab.locator('input[type="number"]').last()
    await seconds.press('ControlOrMeta+A')
    await seconds.pressSequentially('15')
    await expect(seconds).toHaveValue('15')
  })

  test('saving keeps what changed in the widget while the dialog was open', async ({ seedStorage, openNewTab }) => {
    await seedStorage({ settings, pages: [makePage([bookmarks(['https://example.com'])])] })
    const tab = await openNewTab()
    await openConfig(tab)
    await tab.locator('input[type="text"]').last().fill('My links')
    await seedStorage({ pages: [makePage([bookmarks(['https://example.com', 'https://example.org'])])] })
    await expect(tab.locator('[data-widget-id]').getByText('Link 1')).toBeVisible()
    await expect(tab.locator('input[type="text"]').last()).toHaveValue('My links')
    await tab.getByRole('button', { name: /^Save/ }).click()
    await expect.poll(async () => (await readPages(tab))[0].widgets[0].title).toBe('My links')
    const [widget] = (await readPages(tab))[0].widgets
    expect((widget.config as BookmarkWidgetConfig).bookmarks).toHaveLength(2)
  })

  test('the clock offers every time zone', async ({ seedStorage, openNewTab }) => {
    const clock = makeWidget('clock', { timezone: '', format12Hour: true, showSeconds: true })
    await seedStorage({ settings, pages: [makePage([clock])] })
    const tab = await openNewTab()
    await openConfig(tab)
    const zones = tab.locator('select').filter({ has: tab.locator('option[value="Europe/Paris"]') })
    await zones.selectOption('Europe/Amsterdam')
    await tab.getByRole('button', { name: /^Save/ }).click()
    await expect
      .poll(async () => (await readPages(tab))[0].widgets[0].config)
      .toEqual({ timezone: 'Europe/Amsterdam', format12Hour: true, showSeconds: true })
  })

  test('opening and saving changes nothing', async ({ seedStorage, openNewTab, context }) => {
    await context.route('https://x.com/**', (route) => route.fulfill({ status: 401 }))
    const page = makePage([
      makeWidget('clock', { timezone: 'Asia/Calcutta', format12Hour: false, showSeconds: false }),
      makeWidget('weather', { city: '', units: 'fahrenheit' }),
      makeWidget('pomodoro', pomodoroConfig),
      makeWidget('calendar', { viewMode: 'week', firstDayOfWeek: 1, showWeekNumbers: true, googleConnected: false }),
      makeWidget('google-tasks', { googleConnected: false, showCompleted: false }),
      makeWidget('x-timeline', { refreshMinutes: 9, timelineType: 'foryou', tweetsPerPage: 4, scrollIntervalSeconds: 7 }),
      makeWidget('kanban', { columns: [], cards: [] }),
      notes(),
    ])
    await seedStorage({ settings, pages: [page] })
    const tab = await openNewTab()
    for (const { title, config } of page.widgets) {
      const card = tab.locator('[data-widget-id]').filter({ has: tab.getByText(title, { exact: true }) }).first()
      await card.hover()
      await card.getByTitle('Widget options').click()
      await tab.getByText('Configure', { exact: true }).click()
      const dialog = tab.getByRole('dialog', { name: /^Configure/ })
      await expect(dialog.getByLabel('Title')).toHaveValue(title)
      await dialog.getByRole('button', { name: 'Save' }).click()
      await expect(dialog).toBeHidden()
      const saved = (await readPages(tab))[0].widgets.find((widget) => widget.title === title)
      expect(saved?.config).toEqual(config)
    }
  })
})
