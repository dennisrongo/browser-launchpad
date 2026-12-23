import type { Page as BrowserPage } from '@playwright/test'

import type { Page, Widget } from '../src/types'
import { test, expect } from './fixtures'
import { makeAIChat, makePage, makeWidget } from './seed'

const clock = (id: string, title: string, column = 0): Widget =>
  makeWidget('clock', { variant: 'text', timezone: 'UTC', format12Hour: false, showSeconds: false }, { id, title, column })

const bookmarks = (id: string, title: string, sites: string[] = []): Widget =>
  makeWidget(
    'bookmark',
    { bookmarks: sites.map((site) => ({ id: `${id}-${site}`, title: site, url: `https://${site}.test` })) },
    { id, title }
  )

const threePages = (): Page[] => [
  makePage([clock('a', 'Alpha clock')]),
  makePage([clock('b', 'Beta clock')], { id: 'page-2', name: 'Work', order: 1 }),
  makePage([clock('c', 'Gamma clock')], { id: 'page-3', name: 'Play', order: 2 }),
]

const storedPages = (page: BrowserPage): Promise<Page[]> =>
  page.evaluate(async () => (await chrome.storage.local.get('pages')).pages)

const card = (page: BrowserPage, id: string) => page.locator(`[data-widget-id="${id}"]`)

test.beforeEach(async ({ context }) => {
  await context.route('https://www.google.com/s2/favicons*', (route) => route.fulfill({ status: 200, body: '' }))
})

test('arrow keys switch pages only when nothing else claims them', async ({ seedStorage, openNewTab }) => {
  await seedStorage({ pages: threePages() })
  const page = await openNewTab()
  await expect(card(page, 'a')).toBeVisible()

  await page.keyboard.press('Alt+Shift+ArrowRight')
  await page.keyboard.press('Control+ArrowRight')
  await expect(card(page, 'a')).toBeVisible()

  await page.keyboard.press('ArrowRight')
  await expect(card(page, 'b')).toBeVisible()
  await page.keyboard.press('ArrowLeft')
  await page.keyboard.press('ArrowLeft')
  await expect(card(page, 'c')).toBeVisible()

  await page.getByRole('button', { name: 'Open settings' }).click()
  await page.keyboard.press('ArrowRight')
  await page.getByRole('button', { name: 'Close settings' }).click()
  await expect(card(page, 'c')).toBeVisible()
})

test('the open page survives another tab deleting pages', async ({ seedStorage, openNewTab }) => {
  await seedStorage({ pages: threePages() })
  const page = await openNewTab()
  await page.getByRole('button', { name: 'Play', exact: true }).click()
  await expect(card(page, 'c')).toBeVisible()

  await seedStorage({ pages: threePages().slice(0, 1) })
  await expect(card(page, 'a')).toBeVisible()
})

test('the open page stays open when another tab reorders pages', async ({ seedStorage, openNewTab }) => {
  await seedStorage({ pages: threePages() })
  const page = await openNewTab()
  await page.getByRole('button', { name: 'Work', exact: true }).click()
  await expect(card(page, 'b')).toBeVisible()

  const [home, work, play] = threePages()
  await seedStorage({ pages: [{ ...work, order: 0 }, { ...home, order: 1 }, { ...play, order: 2 }] })
  await expect(page.getByRole('button', { name: /^(Work|Home|Play)$/ }).first()).toHaveText('Work')
  await expect(card(page, 'b')).toBeVisible()
})

test('pages can be added, renamed, reordered and deleted', async ({ seedStorage, openNewTab }) => {
  await seedStorage({ pages: threePages() })
  const page = await openNewTab()
  await page.getByRole('button', { name: 'Edit pages' }).click()

  await page.getByRole('button', { name: 'Add page' }).click()
  await expect.poll(async () => (await storedPages(page)).length).toBe(4)

  await page.getByRole('button', { name: 'Rename Work' }).click()
  await page.getByRole('textbox', { name: 'Page name' }).fill('Office')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('button', { name: 'Office', exact: true })).toBeVisible()

  await page
    .getByRole('button', { name: 'Play', exact: true })
    .dragTo(page.getByRole('button', { name: 'Home', exact: true }))
  await expect
    .poll(async () => [...(await storedPages(page))].sort((x, y) => x.order - y.order).map(({ name }) => name).slice(0, 3))
    .toEqual(['Play', 'Home', 'Office'])

  await page.getByRole('button', { name: 'Delete Home' }).click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete page' }).click()
  await expect(page.getByRole('button', { name: 'Home', exact: true })).toBeHidden()
  await expect.poll(async () => (await storedPages(page)).map(({ name }) => name)).not.toContain('Home')
  const tombstones = await page.evaluate(async () => (await chrome.storage.local.get('sync_tombstones')).sync_tombstones)
  expect(Object.values(tombstones)).toEqual([expect.objectContaining({ kind: 'page', id: 'page-1' })])
})

test('a widget can be dragged to another column and stays there', async ({ seedStorage, openNewTab }) => {
  await seedStorage({ pages: [makePage([clock('a', 'Alpha'), clock('b', 'Beta'), clock('c', 'Gamma', 1)])] })
  const page = await openNewTab()
  await expect(card(page, 'a')).toBeVisible()

  const target = (await card(page, 'c').boundingBox())!
  await card(page, 'a').locator('.widget-title').hover()
  await page.mouse.down()
  await page.mouse.move(target.x + 60, target.y + 10, { steps: 8 })
  await page.mouse.move(target.x + 60, target.y + 5, { steps: 3 })
  await expect(page.locator('.drop-indicator')).toBeVisible()
  await page.mouse.up()

  const layout = async () =>
    (await storedPages(page))[0].widgets
      .map(({ id, column, order }) => ({ id, column, order }))
      .sort((x, y) => x.column - y.column || x.order - y.order)
      .map(({ id, column }) => `${column}:${id}`)
  await expect.poll(layout).toEqual(['0:b', '1:a', '1:c'])
  await expect(page.locator('.drop-indicator')).toBeHidden()

  await page.reload()
  await expect(page.locator('.column').nth(1).locator('[data-widget-id]').first()).toHaveAttribute('data-widget-id', 'a')
})

test('the widget menu renames, clones, moves and deletes', async ({ seedStorage, openNewTab }) => {
  await seedStorage({ pages: threePages() })
  const page = await openNewTab()
  const openMenu = async (id: string, item: string) => {
    await card(page, id).getByRole('button', { name: /options|menu/i }).click()
    await page.getByRole('menuitem', { name: item }).click()
  }

  await openMenu('a', 'Rename')
  await page.keyboard.press('Control+A')
  await page.keyboard.type('Main clock')
  await page.keyboard.press('Enter')
  await expect(card(page, 'a').getByText('Main clock')).toBeVisible()

  await openMenu('a', 'Clone')
  await expect(page.locator('[data-widget-id]')).toHaveCount(2)

  await openMenu('a', 'Move')
  await page.getByRole('dialog').getByRole('button', { name: /Work/ }).click()
  await expect(card(page, 'a')).toBeHidden()
  await expect
    .poll(async () => (await storedPages(page)).find(({ id }) => id === 'page-2')?.widgets.map(({ id }) => id))
    .toEqual(expect.arrayContaining(['a', 'b']))

  const clone = await page.locator('[data-widget-id]').first().getAttribute('data-widget-id')
  await openMenu(clone!, 'Delete')
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete widget' }).click()
  await expect(page.getByText('No widgets yet')).toBeVisible()
})

test('widgets deleted in two tabs at once are both remembered', async ({ seedStorage, openNewTab }) => {
  await seedStorage({ pages: [makePage([clock('a', 'Alpha'), clock('b', 'Beta'), clock('c', 'Gamma')])] })
  const tabs = [await openNewTab(), await openNewTab()]
  for (const [index, id] of ['a', 'b'].entries()) {
    await card(tabs[index], id).getByRole('button', { name: /options|menu/i }).click()
    await tabs[index].getByRole('menuitem', { name: 'Delete' }).click()
  }
  await Promise.all(
    tabs.map((tab) => tab.getByRole('alertdialog').getByRole('button', { name: 'Delete widget' }).click())
  )
  await expect
    .poll(() => tabs[0].evaluate(async () => Object.keys((await chrome.storage.local.get('sync_tombstones')).sync_tombstones ?? {})))
    .toEqual(expect.arrayContaining(['a', 'b']))
})

test('every widget type can be added', async ({ context, seedStorage, openNewTab }) => {
  await context.route(/^https?:\/\//, (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '{}' }))
  await seedStorage({ pages: [makePage([])] })
  const page = await openNewTab()
  const names = [
    'Bookmarks', 'To-do', 'Calendar', 'Google Tasks', 'Clock', 'Weather', 'Pomodoro', 'Notes', 'Kanban',
    'X Timeline',
  ]
  for (const [index, name] of names.entries()) {
    await page.getByRole('button', { name: 'Add widget', exact: true }).click()
    await page.getByRole('dialog').getByRole('button', { name: new RegExp(`^${name}`) }).click()
    await expect(page.locator('[data-widget-id]')).toHaveCount(index + 1)
  }
  await expect(page.getByText('Something went wrong')).toHaveCount(0)
})

test('AI Chat widgets and the OpenAI key of an older version are removed', async ({ seedStorage, openNewTab }) => {
  await seedStorage({
    pages: [
      makePage([clock('a', 'Alpha clock'), makeAIChat('chat-1'), clock('b', 'Beta clock')]),
      makePage([makeAIChat('chat-2')], { id: 'page-2', name: 'Work', order: 1 }),
    ],
    ai_config: { activeProvider: 'openai', openai: { apiKey: 'sk-secret', model: 'gpt-4o' } },
  })
  const page = await openNewTab()
  await expect(page.locator('[data-widget-id]')).toHaveCount(2)
  await expect(card(page, 'a')).toBeVisible()
  await expect(card(page, 'b')).toBeVisible()

  await page.getByRole('button', { name: 'Work', exact: true }).click()
  await expect(page.getByText('No widgets yet')).toBeVisible()

  const stored = await page.evaluate(() => chrome.storage.local.get(null))
  expect((stored.pages as Page[]).map(({ widgets }) => widgets.map(({ id }) => id))).toEqual([['a', 'b'], []])
  expect(stored).not.toHaveProperty('ai_config')
  expect(JSON.stringify(stored)).not.toMatch(/sk-|Old question/)
})

test('bookmark search finds, opens and reports nothing found', async ({ context, seedStorage, openNewTab }) => {
  await context.route('https://github.test/**', (route) => route.fulfill({ status: 200, contentType: 'text/html', body: '<p>opened</p>' }))
  await seedStorage({
    pages: [
      makePage([bookmarks('x', 'Links', ['github'])]),
      makePage([bookmarks('y', 'More', ['gitlab'])], { id: 'page-2', name: 'Work', order: 1 }),
    ],
  })
  const page = await openNewTab()
  const search = page.getByRole('combobox', { name: 'Search bookmarks' })
  await expect(search).toBeVisible()
  await page.keyboard.press('/')
  await expect(search).toBeFocused()

  await search.fill('git')
  await expect(page.getByRole('option')).toHaveCount(2)
  await expect(page.getByRole('option', { name: /gitlab/ })).toContainText('Work')

  const [opened] = await Promise.all([context.waitForEvent('page'), page.keyboard.press('Enter')])
  await expect(opened.getByText('opened')).toBeVisible()
  await opened.close()

  await search.fill('zzz')
  await expect(page.getByText(/No bookmarks match/)).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(search).toHaveValue('')
})

test.describe('when storage can not be read', () => {
  test.use({ allowedErrors: [/storage|error boundary|could not be read/i] })

  test('nothing is overwritten and a reload is offered', async ({ context, seedStorage, openNewTab }) => {
    await seedStorage({ pages: threePages() })
    await context.addInitScript(() => {
      const { local } = chrome.storage
      const get = local.get.bind(local) as (...args: unknown[]) => unknown
      ;(local as { get: unknown }).get = (keys: unknown, ...rest: unknown[]) => {
        if (JSON.stringify(keys).includes('pages') && !document.title.startsWith('failed')) {
          document.title = 'failed once'
          throw new Error('Disk read failed')
        }
        return get(keys, ...rest)
      }
    })
    const page = await openNewTab()
    await expect(page).toHaveTitle('failed once')
    await page.waitForTimeout(800)
    expect((await storedPages(page)).map(({ id }) => id)).toEqual(['page-1', 'page-2', 'page-3'])
    await expect(page.getByRole('button', { name: 'Reload' })).toBeVisible()
  })
})
