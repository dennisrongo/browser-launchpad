import type { BrowserContext, Locator, Page as BrowserPage } from '@playwright/test'

import type { Bookmark, Page, Widget, XTweet } from '../src/types'
import { test, expect } from './fixtures'
import { makePage, makeWidget } from './seed'

const card = (page: BrowserPage, id: string) => page.locator(`[data-widget-id="${id}"]`)

const storedConfig = <T>(page: BrowserPage, widgetId: string): Promise<T> =>
  page.evaluate(async (id) => {
    const pages = (await chrome.storage.local.get('pages')).pages as Page[]
    return pages.flatMap(({ widgets }) => widgets).find((widget) => widget.id === id)?.config as never
  }, widgetId)

const worker = async (context: BrowserContext) => context.serviceWorkers()[0] ?? context.waitForEvent('serviceworker')

test.beforeEach(async ({ context }) => {
  await context.route('https://www.google.com/s2/favicons*', (route) => route.fulfill({ status: 200, body: '' }))
})

test.describe('bookmarks', () => {
  const link = (name: string): Bookmark => ({ id: name, title: name, url: `https://${name}.test` })
  const links = (id: string, bookmarks: Bookmark[], overrides: Partial<Widget> = {}) =>
    makeWidget('bookmark', { bookmarks }, { id, title: `Links ${id}`, ...overrides })
  const stored = async (page: BrowserPage, id: string) =>
    (await storedConfig<{ bookmarks: Bookmark[] }>(page, id)).bookmarks
  const titles = async (page: BrowserPage, id: string) => (await stored(page, id)).map(({ title }) => title)
  const openAddForm = async (page: BrowserPage, id: string) => {
    await card(page, id).getByTitle('Widget options').click()
    await page.getByText(/^add bookmark$/i).last().click()
  }
  const urlField = (page: BrowserPage) => page.getByPlaceholder('https://example.com')
  const titleField = (page: BrowserPage) => page.getByPlaceholder(/^(Title|Page title)$/)
  const addButton = (page: BrowserPage) => page.getByRole('button', { name: 'Add', exact: true })

  // Answers title requests with this HTML after a delay, in the background worker.
  const stubSite = async (context: BrowserContext, html: string, delay = 0, contentType = 'text/html') =>
    (await worker(context)).evaluate(
      ([body, ms, type]) => {
        globalThis.fetch = async () => {
          await new Promise((resolve) => setTimeout(resolve, ms))
          const bytes = Uint8Array.from(body, (char) => char.charCodeAt(0))
          return new Response(bytes, { headers: { 'Content-Type': type } })
        }
      },
      [html, delay, contentType] as const
    )

  const drag = async (page: BrowserPage, from: Locator, to: Locator, position: { x: number; y: number }) => {
    await from.hover()
    await page.mouse.down()
    const box = await to.boundingBox()
    if (!box) throw new Error('drop target is not visible')
    await page.mouse.move(box.x + position.x, box.y + position.y, { steps: 8 })
    await page.mouse.move(box.x + position.x + 1, box.y + position.y, { steps: 2 })
    await page.mouse.up()
  }

  test('Add right after typing the address saves, the title follows', async ({ context, seedStorage, openNewTab }) => {
    await seedStorage({ pages: [makePage([links('a', [])])] })
    const page = await openNewTab()
    await stubSite(context, '<title>Example Domain</title>', 400)
    await openAddForm(page, 'a')
    await urlField(page).pressSequentially('https://example.com')
    await addButton(page).click()

    await expect.poll(() => stored(page, 'a'), { timeout: 3000 }).toHaveLength(1)
    await expect.poll(() => titles(page, 'a')).toEqual(['Example Domain'])
    expect((await stored(page, 'a'))[0].url).toBe('https://example.com')
  })

  test('a title that arrives late does not replace a typed one', async ({ context, seedStorage, openNewTab }) => {
    await seedStorage({ pages: [makePage([links('a', [])])] })
    const page = await openNewTab()
    await stubSite(context, '<title>Example Domain</title>', 500)
    await openAddForm(page, 'a')
    await urlField(page).fill('https://example.com')
    await titleField(page).click()
    await titleField(page).fill('Mine')
    await page.waitForTimeout(900)

    await expect(titleField(page)).toHaveValue('Mine')
    await addButton(page).click()
    await expect.poll(() => titles(page, 'a')).toEqual(['Mine'])
  })

  test('an address without a protocol gets one', async ({ context, seedStorage, openNewTab }) => {
    await seedStorage({ pages: [makePage([links('a', [])])] })
    const page = await openNewTab()
    await stubSite(context, '')
    await openAddForm(page, 'a')
    await urlField(page).fill('example.com')
    await titleField(page).fill('Example')
    await addButton(page).click()
    await expect.poll(async () => (await stored(page, 'a')).map(({ url }) => url)).toEqual(['https://example.com'])
  })

  test('an address that is not a web page is explained', async ({ seedStorage, openNewTab }) => {
    await seedStorage({ pages: [makePage([links('a', [])])] })
    const page = await openNewTab()
    await openAddForm(page, 'a')
    for (const address of ['javascript:alert(1)', 'not a site']) {
      await urlField(page).fill(address)
      await expect(page.getByText('Enter a web address')).toBeHidden()
      await addButton(page).click()
      await expect(page.getByText('Enter a web address')).toBeVisible()
    }
    expect(await stored(page, 'a')).toEqual([])
  })

  test('stored addresses are only linked when they are web pages', async ({ seedStorage, openNewTab }) => {
    await seedStorage({
      pages: [
        makePage([
          links('a', [
            { id: '1', title: 'Script', url: 'javascript:alert(1)' },
            { id: '2', title: 'Bare', url: 'example.com' },
          ]),
        ]),
      ],
    })
    const page = await openNewTab()
    await expect(card(page, 'a').locator('a', { hasText: 'Bare' })).toHaveAttribute('href', 'https://example.com')
    await expect(card(page, 'a').locator('a', { hasText: 'Script' })).not.toHaveAttribute('href')
  })

  test('fetched titles are decoded', async ({ context, seedStorage, openNewTab }) => {
    await seedStorage({ pages: [makePage([links('a', [])])] })
    const page = await openNewTab()
    await stubSite(context, '<title>\n  Q&amp;A &#8211; Caf\u00e9\n  help </title>', 0, 'text/html; charset=iso-8859-1')
    await openAddForm(page, 'a')
    await urlField(page).fill('https://example.com')
    await titleField(page).click()
    await expect(titleField(page)).toHaveValue('Q&A \u2013 Caf\u00e9 help')
  })

  test('edit and delete from the tile menu', async ({ context, seedStorage, openNewTab }) => {
    await seedStorage({ pages: [makePage([links('a', [link('one'), link('two')])])] })
    const page = await openNewTab()
    await stubSite(context, '')
    await card(page, 'a').getByRole('button', { name: 'one options' }).click()
    await page.getByRole('menuitem', { name: 'Edit' }).click()
    await titleField(page).fill('First')
    await page.getByRole('button', { name: 'Save' }).click()
    await expect.poll(() => titles(page, 'a')).toEqual(['First', 'two'])

    await card(page, 'a').getByRole('button', { name: 'two options' }).click()
    await page.getByRole('menuitem', { name: 'Delete' }).click()
    await page.getByRole('alertdialog').getByRole('button', { name: 'Delete' }).click()
    await expect.poll(() => titles(page, 'a')).toEqual(['First'])
  })

  test('drag reorders, also to the free space at the end', async ({ seedStorage, openNewTab }) => {
    await seedStorage({ pages: [makePage([links('a', ['one', 'two', 'three'].map(link))])] })
    const page = await openNewTab()
    const tile = (name: string) => card(page, 'a').getByRole('link', { name })

    await drag(page, tile('three'), tile('one'), { x: 5, y: 10 })
    await expect.poll(() => titles(page, 'a')).toEqual(['three', 'one', 'two'])

    const last = await tile('two').boundingBox()
    await drag(page, tile('three'), tile('two'), { x: (last?.width ?? 0) + 30, y: 20 })
    await expect.poll(() => titles(page, 'a')).toEqual(['one', 'two', 'three'])
  })

  test('drag moves a bookmark to another widget and back', async ({ seedStorage, openNewTab }) => {
    await seedStorage({
      pages: [makePage([links('a', ['one', 'two'].map(link)), links('b', [link('other')], { column: 1 })])],
    })
    const page = await openNewTab()
    const tile = (id: string, name: string) => card(page, id).getByRole('link', { name })

    await drag(page, tile('a', 'one'), tile('b', 'other'), { x: 3, y: 3 })
    await expect.poll(() => titles(page, 'b')).toEqual(['one', 'other'])
    expect(await titles(page, 'a')).toEqual(['two'])

    await drag(page, tile('b', 'one'), tile('a', 'two'), { x: 3, y: 3 })
    await expect.poll(() => titles(page, 'a')).toEqual(['one', 'two'])
    const opacity = await tile('a', 'one').evaluate((element) => {
      let value = 1
      for (let node: Element | null = element; node; node = node.parentElement) value *= Number(getComputedStyle(node).opacity)
      return value
    })
    expect(opacity).toBe(1)
  })

  test('a card can be dropped on a bookmark widget', async ({ seedStorage, openNewTab }) => {
    const notes = makeWidget('notes', { content: '' }, { id: 'notes', title: 'Scratch pad' })
    const target = links('b', ['one', 'two', 'three'].map(link), { column: 1 })
    await seedStorage({ pages: [makePage([notes, target])] })
    const page = await openNewTab()

    const tile = card(page, 'b').getByRole('link', { name: 'two' })
    await drag(page, card(page, 'notes').getByText('Scratch pad'), tile, { x: 10, y: 10 })
    const column = () =>
      page.evaluate(async () => {
        const [{ widgets }] = (await chrome.storage.local.get('pages')).pages as Page[]
        return widgets.find(({ id }) => id === 'notes')?.column
      })
    await expect.poll(column).toBe(1)
  })
})

test.describe('X timeline', () => {
  const T0 = new Date('2026-01-15T12:00:00.000Z')
  const timeline = (config = {}) =>
    makeWidget(
      'x-timeline',
      { refreshMinutes: 5, timelineType: 'following', tweetsPerPage: 1, scrollIntervalSeconds: 30, ...config },
      { id: 'x', title: 'My feed' }
    )

  const result = ({ id, text, authorHandle }: Pick<XTweet, 'id' | 'text' | 'authorHandle'>) => ({
    itemContent: {
      tweet_results: {
        result: {
          rest_id: id,
          core: { user_results: { result: { legacy: { screen_name: authorHandle, name: 'Ann Lee' } } } },
          legacy: { full_text: text, created_at: 'Thu Jan 15 11:55:00 +0000 2026' },
        },
      },
    },
  })
  const post = (id: string, text = `Post ${id}`) => result({ id, text, authorHandle: 'ann' })
  const entry = (item: object) => ({ content: { __typename: 'TimelineTimelineItem', ...item } })
  const answer = (entries: object[]) => ({ data: { home: { home_timeline_urt: { instructions: [{ entries }] } } } })
  const posts = (count: number) => answer(Array.from({ length: count }, (_, index) => entry(post(String(index + 1)))))

  type XStub = { status: number; body: unknown; delay: number; requests: number }
  type StubWorker = typeof globalThis & { x: XStub }

  const stubX = async (context: BrowserContext, changes: Partial<XStub>) =>
    (await worker(context)).evaluate((next) => {
      const scope = globalThis as StubWorker
      scope.x = { ...(scope.x ?? { status: 200, body: {}, delay: 0, requests: 0 }), ...next }
      globalThis.fetch = async (input) => {
        if (!String(input).startsWith('https://x.com/')) throw new Error(`not stubbed: ${String(input)}`)
        const { status, body, delay } = scope.x
        scope.x.requests++
        await new Promise((resolve) => setTimeout(resolve, delay))
        return new Response(JSON.stringify(body), { status })
      }
    }, changes)
  const requestCount = async (context: BrowserContext) =>
    (await worker(context)).evaluate(() => (globalThis as StubWorker).x.requests)
  const signIn = (context: BrowserContext) =>
    context.addCookies(
      ['auth_token', 'ct0'].map((name) => ({ name, value: 'test', domain: '.x.com', path: '/', secure: true }))
    )
  const refresh = (page: BrowserPage) => card(page, 'x').getByTitle('Refresh timeline')
  const goToPage2 = (page: BrowserPage) => card(page, 'x').getByTitle(/^(Page 2|Next page)$/).click()

  test('a refresh keeps the posts and the page on screen', async ({ context, seedStorage, openNewTab }) => {
    await signIn(context)
    await stubX(context, { body: posts(3) })
    await seedStorage({ pages: [makePage([timeline()])] })
    const page = await openNewTab()
    await expect(card(page, 'x')).toContainText('Post 1')
    await goToPage2(page)
    await expect(card(page, 'x')).toContainText('Post 2')

    await stubX(context, { delay: 400 })
    await refresh(page).click()
    await page.waitForTimeout(150)
    await expect(card(page, 'x')).toContainText('Post 2', { timeout: 200 })
    await expect(refresh(page)).toBeEnabled()
    await expect(card(page, 'x')).toContainText('Post 2')
  })

  test('a failed refresh keeps the posts', async ({ context, seedStorage, openNewTab }) => {
    await signIn(context)
    await stubX(context, { body: posts(1) })
    await seedStorage({
      pages: [makePage([timeline()]), makePage([], { id: 'page-2', name: 'Work', order: 1 })],
    })
    const page = await openNewTab()
    await expect(card(page, 'x')).toContainText('Post 1')

    await stubX(context, { status: 503 })
    await refresh(page).click()
    await expect(card(page, 'x')).toContainText('503')
    await expect(card(page, 'x')).toContainText('Post 1')

    await page.getByRole('button', { name: 'Work', exact: true }).click()
    await page.getByRole('button', { name: 'Home', exact: true }).click()
    await expect(card(page, 'x')).toContainText('Post 1')
  })

  test('shows a page that exists when the list gets shorter', async ({ context, seedStorage, openNewTab }) => {
    await signIn(context)
    await stubX(context, { body: posts(3) })
    await seedStorage({ pages: [makePage([timeline()])] })
    const page = await openNewTab()
    await goToPage2(page)
    await expect(card(page, 'x')).toContainText('Post 2')

    // More posts on a page leaves fewer pages.
    await seedStorage({ pages: [makePage([timeline({ tweetsPerPage: 10 })])] })
    await expect(card(page, 'x')).toContainText('Post 3')
  })

  test('decodes entities and only links real links', async ({ context, seedStorage, openNewTab }) => {
    await signIn(context)
    await stubX(context, { body: answer([entry(post('1', 'https is safe &amp; 1 &lt; 2 https://t.co/a @bob me@mail.test'))]) })
    await seedStorage({ pages: [makePage([timeline()])] })
    const page = await openNewTab()

    await expect(card(page, 'x')).toContainText('https is safe & 1 < 2')
    const hrefs = await card(page, 'x')
      .locator('p a')
      .evaluateAll((anchors) => anchors.map((anchor) => anchor.getAttribute('href')))
    expect(hrefs).toEqual(['https://t.co/a', 'https://x.com/bob'])
  })

  test('shows conversation posts and leaves ads out', async ({ context, seedStorage, openNewTab }) => {
    const ad = { itemContent: { ...post('9', 'Buy this').itemContent, promotedMetadata: {} } }
    const module = { __typename: 'TimelineTimelineModule', items: [{ item: post('1', 'In a thread') }, { item: ad }] }
    await signIn(context)
    await stubX(context, { body: answer([entry(ad), { content: module }]) })
    await seedStorage({ pages: [makePage([timeline({ tweetsPerPage: 10 })])] })
    const page = await openNewTab()
    await expect(card(page, 'x')).toContainText('In a thread')
    await expect(card(page, 'x')).not.toContainText('Buy this')
  })

  test('an answer without a timeline is an error, not an empty feed', async ({ context, seedStorage, openNewTab }) => {
    await signIn(context)
    await stubX(context, { body: { errors: [{ message: 'Query not found' }] } })
    await seedStorage({ pages: [makePage([timeline()])] })
    const page = await openNewTab()
    await expect(card(page, 'x')).toContainText('cannot read')
  })

  test('asks to sign in without a session and recovers', async ({ context, seedStorage, openNewTab }) => {
    await stubX(context, { body: posts(1) })
    await seedStorage({ pages: [makePage([timeline()])] })
    const page = await openNewTab()
    await expect(card(page, 'x')).toContainText('Sign in to X')
    expect(await requestCount(context)).toBe(0)

    await signIn(context)
    await card(page, 'x').getByRole('button', { name: 'Check again' }).click()
    await expect(card(page, 'x')).toContainText('Post 1')
  })

  test('a hidden tab does not refresh until it is shown', async ({ context, seedStorage, extensionId }) => {
    await signIn(context)
    await stubX(context, { body: posts(1) })
    await seedStorage({ pages: [makePage([timeline({ refreshMinutes: 1 })])] })
    const page = await context.newPage()
    await page.clock.install({ time: T0 })
    await page.goto(`chrome-extension://${extensionId}/newtab.html`)
    await expect(card(page, 'x')).toContainText('Post 1')
    const setHidden = (hidden: boolean) =>
      page.evaluate((value) => {
        Object.defineProperty(document, 'hidden', { value, configurable: true })
        document.dispatchEvent(new Event('visibilitychange'))
      }, hidden)

    const before = await requestCount(context)
    await setHidden(true)
    await page.clock.runFor(3 * 60 * 1000)
    expect(await requestCount(context)).toBe(before)

    await setHidden(false)
    await expect.poll(() => requestCount(context)).toBe(before + 1)
  })
})
