import type { BrowserContext, Page as BrowserPage, Request, Route } from '@playwright/test'
import type { Page, Settings, TombstoneStore, Widget } from '../src/types'
import { test as base, expect } from './fixtures'
import { makeAIChat, makePage, makeWidget, notesStorageKey } from './seed'
import { stubGoogleAuth } from './stubs'

type LocalData = Record<string, unknown> & { pages?: Page[]; settings?: Settings; sync_tombstones?: TombstoneStore }
type CloudFile = {
  version: string
  syncedAt: string
  data: Omit<LocalData, 'sync_tombstones'> & {
    tombstones?: TombstoneStore
    separateStore?: Record<string, unknown>
    bookmarkPages?: Page[]
  }
}
type Answer = { status: number; body: unknown }

const DRIVE_URL = /^https:\/\/www\.googleapis\.com\/(upload\/)?drive\/v3\/files/
const FILE_NAME = 'browser-launchpad-sync.json'

// Each number is a later moment, all of them well before the test runs.
const at = (hour: number) => new Date(Date.UTC(2026, 0, 15, hour)).toISOString()

const makeSettings = (overrides: Partial<Settings> = {}): Settings => ({
  id: 'global-settings',
  theme: 'modern-light',
  grid_columns: 3,
  grid_gap: 16,
  created_at: at(0),
  updated_at: at(1),
  ...overrides,
})

const note = (id: string, overrides: Partial<Widget> = {}) => makeWidget('notes', { content: '' }, { id, ...overrides })
const blob = (content: string, hour: number) => ({ v: 1, updatedAt: at(hour), data: { content } })
const tombstone = (kind: 'page' | 'widget', id: string, hour: number): TombstoneStore => ({
  [id]: { kind, id, deletedAt: at(hour) },
})

const makeCloudFile = (data: Partial<CloudFile['data']>): CloudFile => ({
  version: '2.0.0',
  syncedAt: at(2),
  data: { settings: makeSettings(), separateStore: {}, tombstones: {}, ...data },
})

const widgetIds = (pages: Page[] = []) =>
  Object.fromEntries(pages.map((page) => [page.id, page.widgets.map(({ id }) => id).sort()]))

class FakeDrive {
  files: { id: string; modifiedTime: string; content: string }[] = []
  uploads = 0
  intercept: ((request: Request) => Promise<Answer | void> | Answer | void) | null = null
  private clock = 0

  put(content: unknown, id = 'cloud-file') {
    const modifiedTime = new Date(Date.UTC(2026, 0, 16, 0, 0, this.clock++)).toISOString()
    this.files = [
      ...this.files.filter((file) => file.id !== id),
      { id, modifiedTime, content: typeof content === 'string' ? content : JSON.stringify(content) },
    ]
  }

  get file(): CloudFile {
    const [newest] = [...this.files].sort((a, b) => b.modifiedTime.localeCompare(a.modifiedTime))
    return JSON.parse(newest.content) as CloudFile
  }

  async handle(route: Route) {
    const request = route.request()
    const answer = (await this.intercept?.(request)) ?? this.answer(request)
    const body = typeof answer.body === 'string' ? answer.body : JSON.stringify(answer.body)
    await route.fulfill({ status: answer.status, contentType: 'application/json', body })
  }

  private answer(request: Request): Answer {
    const id = new URL(request.url()).pathname.split('/files/')[1]
    if (request.method() === 'GET') {
      if (id) return { status: 200, body: this.files.find((file) => file.id === id)!.content }
      return { status: 200, body: { files: this.files.map((file) => ({ ...file, name: FILE_NAME, content: undefined })) } }
    }
    const [, , payload] = request.postData()!.split(/--browser-launchpad-\d+(?:--)?/)
    const savedId = id ?? `file-${this.files.length + 1}`
    this.uploads += 1
    this.put(payload.slice(payload.indexOf('\r\n\r\n')).trim(), savedId)
    return { status: 200, body: { id: savedId } }
  }
}

/** Calls the sync service of the built extension, found by a text each function logs. */
function callService(page: BrowserPage, text: string, ...args: unknown[]) {
  return page.evaluate(
    async ([needle, params]) => {
      const services = Object.values(await import(chrome.runtime.getURL('googleDriveSync.js')))
      const service = services.find((item) => typeof item === 'function' && item.toString().includes(needle))
      if (!service) throw new Error(`No exported function contains "${needle}"`)
      return service(...params)
    },
    [text, args] as [string, unknown[]]
  )
}

const pull = (page: BrowserPage) => callService(page, 'Google Drive auto-pull failed')
const push = (page: BrowserPage) => callService(page, 'Google Drive sync failed')

type SyncFixtures = {
  drive: FakeDrive
  /** An extension page without the app, so only the test itself starts a sync. */
  openBlankTab: () => Promise<BrowserPage>
  /** Makes the browser the device with this data. */
  useDevice: (data: LocalData) => Promise<BrowserPage>
  readLocal: () => Promise<LocalData>
}

const worker = async (context: BrowserContext) => context.serviceWorkers()[0] ?? context.waitForEvent('serviceworker')

const test = base.extend<SyncFixtures>({
  drive: async ({ context }, use) => {
    const drive = new FakeDrive()
    await stubGoogleAuth(context)
    await context.route(DRIVE_URL, (route) => drive.handle(route))
    await use(drive)
  },
  openBlankTab: async ({ context, extensionId }, use) => {
    await use(async () => {
      const page = await context.newPage()
      await page.goto(`chrome-extension://${extensionId}/manifest.json`)
      return page
    })
  },
  useDevice: async ({ context, openBlankTab }, use) => {
    let tab: BrowserPage | null = null
    await use(async (data) => {
      const serviceWorker = await worker(context)
      const next = await openBlankTab()
      await tab?.close()
      tab = next
      await serviceWorker.evaluate(async (items) => {
        await chrome.storage.local.clear()
        await chrome.storage.local.set(items)
      }, data)
      return tab
    })
  },
  readLocal: async ({ context }, use) => {
    await use(async () => (await worker(context)).evaluate(() => chrome.storage.local.get(null) as Promise<LocalData>))
  },
})

test.describe('two devices', () => {
  test('an upload also shows the other device’s changes here', async ({ drive, useDevice, readLocal }) => {
    drive.put(
      makeCloudFile({
        pages: [makePage([note('from-a')]), makePage([], { id: 'page-a', name: 'Page of A', order: 1 })],
        separateStore: { [notesStorageKey('from-a')]: blob('written on A', 2) },
      })
    )
    const tab = await useDevice({ pages: [makePage([note('from-b')])], settings: makeSettings() })

    await push(tab)
    await pull(tab)

    const expected = { 'page-1': ['from-a', 'from-b'], 'page-a': [] }
    expect(widgetIds(drive.file.data.pages)).toEqual(expected)
    const local = await readLocal()
    expect(widgetIds(local.pages)).toEqual(expected)
    expect(local[notesStorageKey('from-a')]).toEqual(blob('written on A', 2))
  })

  test('changes made offline are uploaded by the next tab, after which nothing is sent again', async ({
    drive,
    useDevice,
    readLocal,
  }) => {
    drive.put(makeCloudFile({ pages: [makePage([note('shared')])] }))
    const deviceB = {
      pages: [makePage([note('shared'), note('offline')], { updated_at: at(20), layout_updated_at: at(20) })],
      settings: makeSettings(),
      [notesStorageKey('offline')]: blob('written offline', 3),
    }

    await pull(await useDevice(deviceB))

    expect(widgetIds(drive.file.data.pages)).toEqual({ 'page-1': ['offline', 'shared'] })
    expect(drive.file.data.separateStore?.[notesStorageKey('offline')]).toEqual(blob('written offline', 3))
    expect(drive.uploads).toBe(1)

    const syncedB = await readLocal()
    await pull(await useDevice({ pages: [makePage([note('shared')])], settings: makeSettings() }))
    expect((await readLocal()).pages).toEqual(syncedB.pages)
    await push(await useDevice(syncedB))
    await pull(await useDevice(syncedB))
    expect(drive.uploads).toBe(1)
  })

  test('pages added on both devices get the same order everywhere', async ({ drive, useDevice, readLocal }) => {
    const home = makePage([])
    const pageA = makePage([], { id: 'page-a', order: 1 })
    const pageB = makePage([], { id: 'page-b', order: 1 })
    drive.put(makeCloudFile({ pages: [home, pageB] }))

    await push(await useDevice({ pages: [home, pageA], settings: makeSettings() }))
    const deviceA = await readLocal()
    await pull(await useDevice({ pages: [home, pageB], settings: makeSettings() }))

    expect(deviceA.pages?.map(({ id }) => id)).toEqual(['page-1', 'page-a', 'page-b'])
    expect((await readLocal()).pages).toEqual(deviceA.pages)
    expect(drive.uploads).toBe(1)
  })

  test('opening a tab does not count as an edit: a rename elsewhere wins', async ({ drive, useDevice, readLocal }) => {
    drive.put(makeCloudFile({ pages: [makePage([note('a')])] }))
    const stale = { pages: [makePage([note('b')])], settings: makeSettings() }
    await pull(await useDevice(stale))
    await push(await useDevice(await readLocal()))

    const renamed = makePage([note('a')], { name: 'Renamed on A', updated_at: at(20) })
    await push(await useDevice({ pages: [renamed], settings: makeSettings() }))

    expect((await readLocal()).pages?.[0].name).toBe('Renamed on A')
    expect(drive.file.data.pages?.[0].name).toBe('Renamed on A')
  })

  test('a page deleted on one device does not come back from another', async ({ drive, useDevice, readLocal }) => {
    const pages = [makePage([]), makePage([note('w')], { id: 'page-2', name: 'Old', order: 1 })]
    drive.put(makeCloudFile({ pages }))
    const tabB = await useDevice({ pages, settings: makeSettings({ grid_columns: 4, updated_at: at(3) }) })
    await pull(tabB)
    await push(tabB)

    await push(
      await useDevice({
        pages: [pages[0]],
        settings: makeSettings(),
        sync_tombstones: tombstone('page', 'page-2', 20),
      })
    )

    expect(widgetIds(drive.file.data.pages)).toEqual({ 'page-1': [] })
    expect(widgetIds((await readLocal()).pages)).toEqual({ 'page-1': [] })
  })

  test('a deleted widget stays deleted, an edit after the deletion keeps it', async ({
    drive,
    useDevice,
    readLocal,
  }) => {
    drive.put(
      makeCloudFile({
        pages: [makePage([])],
        tombstones: { ...tombstone('widget', 'old', 15), ...tombstone('widget', 'edited', 15) },
      })
    )
    const tab = await useDevice({
      pages: [makePage([note('old', { updated_at: at(14) }), note('edited', { updated_at: at(16) })])],
      settings: makeSettings(),
      [notesStorageKey('old')]: blob('gone', 3),
      [notesStorageKey('edited')]: blob('kept', 3),
    })

    await push(tab)

    expect(widgetIds(drive.file.data.pages)).toEqual({ 'page-1': ['edited'] })
    expect(widgetIds((await readLocal()).pages)).toEqual({ 'page-1': ['edited'] })
    expect(drive.file.data.separateStore).toEqual({ [notesStorageKey('edited')]: blob('kept', 3) })
  })

  test('a widget moved to another page is not left on the old one', async ({ drive, useDevice, readLocal }) => {
    const before = [makePage([note('moved')]), makePage([], { id: 'page-2', order: 1 })]
    drive.put(makeCloudFile({ pages: before }))
    const layoutTime = { updated_at: at(20), layout_updated_at: at(20) }
    const moved = [
      makePage([], layoutTime),
      makePage([note('moved', { page_id: 'page-2', updated_at: at(20) })], { id: 'page-2', order: 1, ...layoutTime }),
    ]

    await push(await useDevice({ pages: moved, settings: makeSettings() }))
    expect(widgetIds(drive.file.data.pages)).toEqual({ 'page-1': [], 'page-2': ['moved'] })

    await pull(await useDevice({ pages: before, settings: makeSettings() }))
    expect(widgetIds((await readLocal()).pages)).toEqual({ 'page-1': [], 'page-2': ['moved'] })
  })

  test('a page rename does not undo a newer layout from the other device', async ({ drive, useDevice, readLocal }) => {
    const order = async () => (await readLocal()).pages?.[0].widgets.sort((a, b) => a.order - b.order).map(({ id }) => id)
    const dragged = makePage([note('two'), note('one')], { updated_at: at(18), layout_updated_at: at(18) })
    drive.put(makeCloudFile({ pages: [makePage([note('one'), note('two')], { name: 'Renamed', updated_at: at(20) })] }))

    await push(await useDevice({ pages: [dragged], settings: makeSettings() }))
    expect(await order()).toEqual(['two', 'one'])
    expect(drive.file.data.pages?.[0]).toMatchObject({ name: 'Renamed', layout_updated_at: at(18) })

    const olderDrag = makePage([note('one'), note('two')], { updated_at: at(16), layout_updated_at: at(16) })
    await push(await useDevice({ pages: [olderDrag], settings: makeSettings() }))
    expect(await order()).toEqual(['two', 'one'])
  })

  test('when each device deletes the page the other one kept, a page is left', async ({
    drive,
    useDevice,
    readLocal,
  }) => {
    const pageA = makePage([note('a')], { id: 'page-a', updated_at: at(13) })
    const pageB = makePage([note('b')], { id: 'page-b' })
    drive.put(makeCloudFile({ pages: [pageA], tombstones: tombstone('page', 'page-b', 15) }))

    await push(
      await useDevice({ pages: [pageB], settings: makeSettings(), sync_tombstones: tombstone('page', 'page-a', 16) })
    )
    expect(widgetIds(drive.file.data.pages)).toEqual({ 'page-a': ['a'] })
    expect(widgetIds((await readLocal()).pages)).toEqual({ 'page-a': ['a'] })

    await pull(
      await useDevice({ pages: [pageA], settings: makeSettings(), sync_tombstones: tombstone('page', 'page-b', 15) })
    )
    expect(widgetIds((await readLocal()).pages)).toEqual({ 'page-a': ['a'] })
  })

  test('the newest note wins in both directions', async ({ drive, useDevice, readLocal }) => {
    const pages = [makePage([note('n1'), note('n2')])]
    const [key1, key2] = ['n1', 'n2'].map(notesStorageKey)
    drive.put(makeCloudFile({ pages, separateStore: { [key1]: blob('new', 9), [key2]: blob('old', 2) } }))

    await push(
      await useDevice({ pages, settings: makeSettings(), [key1]: blob('old', 3), [key2]: blob('new', 9) })
    )

    const newest = { [key1]: blob('new', 9), [key2]: blob('new', 9) }
    expect(await readLocal()).toMatchObject(newest)
    expect(drive.file.data.separateStore).toEqual(newest)
  })

  test('an old note saved by title does not turn up in a new widget', async ({ drive, useDevice, readLocal }) => {
    const legacyKey = notesStorageKey('Notes')
    const pages = [makePage([note('migrated', { title: 'Notes' })])]
    drive.put(makeCloudFile({ pages, separateStore: { [legacyKey]: { content: 'private' } } }))

    await push(
      await useDevice({ pages, settings: makeSettings(), [notesStorageKey('migrated')]: blob('private', 3) })
    )
    await pull(await useDevice(await readLocal()))

    expect(await readLocal()).not.toHaveProperty(legacyKey)
    expect(drive.file.data.separateStore).toEqual({ [notesStorageKey('migrated')]: blob('private', 3) })
  })
})

test.describe('settings', () => {
  const pages = [makePage([])]

  test('newer local settings survive a pull', async ({ drive, useDevice, readLocal }) => {
    drive.put(makeCloudFile({ pages, settings: makeSettings({ theme: 'dark-elegance', updated_at: at(5) }) }))
    await pull(await useDevice({ pages, settings: makeSettings({ grid_columns: 5, updated_at: at(9) }) }))
    expect((await readLocal()).settings).toMatchObject({ theme: 'modern-light', grid_columns: 5 })
  })

  test('an upload does not replace newer settings in Drive', async ({ drive, useDevice, readLocal }) => {
    drive.put(makeCloudFile({ pages, settings: makeSettings({ theme: 'dark-elegance', updated_at: at(9) }) }))
    await push(await useDevice({ pages: [makePage([note('n')])], settings: makeSettings({ updated_at: at(5) }) }))
    expect(drive.file.data.settings?.theme).toBe('dark-elegance')
    expect((await readLocal()).settings?.theme).toBe('dark-elegance')
  })

  test('the untouched defaults of a new device do not replace the user’s settings', async ({
    drive,
    useDevice,
    readLocal,
  }) => {
    drive.put(makeCloudFile({ pages, settings: makeSettings({ theme: 'dark-elegance' }) }))
    await push(await useDevice({ pages, settings: makeSettings({ created_at: at(20), updated_at: at(20) }) }))
    expect(drive.file.data.settings?.theme).toBe('dark-elegance')
    expect((await readLocal()).settings?.theme).toBe('dark-elegance')
  })

  test('settings imported on a device that syncs already reach Drive', async ({ drive, useDevice, readLocal }) => {
    drive.put(makeCloudFile({ pages, settings: makeSettings({ theme: 'dark-elegance' }) }))
    await pull(await useDevice({ pages, settings: makeSettings() }))

    const imported = makeSettings({ grid_columns: 5, created_at: at(20), updated_at: at(20) })
    await pull(await useDevice({ ...(await readLocal()), settings: imported }))

    expect((await readLocal()).settings).toEqual(imported)
    expect(drive.file.data.settings).toEqual(imported)
  })
})

test.describe('failures and races', () => {
  test.use({ allowedErrors: [/Failed to load resource|Google Drive/] })

  test('a failed download does not overwrite the file in Drive', async ({ drive, useDevice }) => {
    drive.put(makeCloudFile({ pages: [makePage([note('only-in-drive')])] }))
    drive.intercept = (request) =>
      request.url().includes('alt=media') ? { status: 503, body: { error: { code: 503, message: 'Backend Error' } } } : undefined
    const tab = await useDevice({ pages: [makePage([note('local')])], settings: makeSettings() })

    await push(tab).catch(() => undefined)

    expect(widgetIds(drive.file.data.pages)).toEqual({ 'page-1': ['only-in-drive'] })
  })

  test('an unreadable file is replaced instead of blocking sync forever', async ({ drive, useDevice }) => {
    drive.put('{"version":')
    await push(await useDevice({ pages: [makePage([note('local')])], settings: makeSettings() }))
    expect(widgetIds(drive.file.data.pages)).toEqual({ 'page-1': ['local'] })
  })

  test('an expired token is renewed during a sync', async ({ drive, useDevice }) => {
    drive.put(makeCloudFile({ pages: [makePage([])] }))
    let isExpired = true
    drive.intercept = (request) => {
      if (request.method() !== 'PATCH' || !isExpired) return
      isExpired = false
      return { status: 401, body: { error: { code: 401, message: 'Invalid Credentials' } } }
    }
    await push(await useDevice({ pages: [makePage([note('local')])], settings: makeSettings() }))
    expect(widgetIds(drive.file.data.pages)).toEqual({ 'page-1': ['local'] })
  })

  test('a Drive error is stored as readable text', async ({ drive, useDevice, readLocal }) => {
    drive.intercept = () => ({ status: 403, body: { error: { code: 403, message: 'The Drive storage quota is full.' } } })
    await push(await useDevice({ pages: [makePage([])], settings: makeSettings() })).catch(() => undefined)
    expect((await readLocal()).google_drive_sync_state).toMatchObject({ lastError: 'The Drive storage quota is full.' })
  })

  test('without Drive connected an edit records no sync error', async ({ drive, useDevice, readLocal }) => {
    const tab = await useDevice({ pages: [makePage([])], settings: makeSettings() })
    await tab.evaluate(() => {
      chrome.identity.getAuthToken = () => Promise.reject(new Error('OAuth2 not granted or revoked.'))
    })
    await push(tab).catch(() => undefined)
    expect(await readLocal()).not.toHaveProperty('google_drive_sync_state')

    await tab.evaluate(() => chrome.storage.local.set({ grantedOauthScopes: ['drive'] }))
    await push(tab).catch(() => undefined)
    expect((await readLocal()).google_drive_sync_state).toMatchObject({ lastError: 'OAuth2 not granted or revoked.' })
    expect(drive.uploads).toBe(0)
  })

  test('a widget deleted during an upload stays deleted', async ({ drive, useDevice, readLocal }) => {
    const pages = [makePage([note('keep'), note('deleted')])]
    drive.put(makeCloudFile({ pages: [makePage([note('keep')])] }))
    const tab = await useDevice({ pages, settings: makeSettings() })
    drive.intercept = async (request) => {
      if (request.method() !== 'PATCH') return
      drive.intercept = null
      await tab.evaluate((items) => chrome.storage.local.set(items), {
        pages: [makePage([note('keep')])],
        sync_tombstones: tombstone('widget', 'deleted', 20),
      })
    }

    await push(tab)
    await push(tab)

    expect((await readLocal()).sync_tombstones).toEqual(tombstone('widget', 'deleted', 20))
    expect(widgetIds(drive.file.data.pages)).toEqual({ 'page-1': ['keep'] })
  })

  test('two tabs that sync at once create one file', async ({ drive, useDevice, openBlankTab }) => {
    const tab = await useDevice({ pages: [makePage([note('n')])], settings: makeSettings() })
    const otherTab = await openBlankTab()
    drive.intercept = async (request) => {
      // Gives the other tab time to look for the file before this one creates it.
      if (request.method() === 'POST') await new Promise((resolve) => setTimeout(resolve, 1000))
    }
    await Promise.all([push(tab), push(otherTab)])
    expect(drive.files).toHaveLength(1)
  })

  test('two tabs opened on a new device both keep what is in Drive', async ({ drive, openNewTab, readLocal }) => {
    const cloudPages = [makePage([note('n')], { name: 'From Drive' })]
    drive.put(makeCloudFile({ pages: cloudPages, settings: makeSettings({ theme: 'dark-elegance' }) }))
    let release = () => undefined as void
    const downloadHeld = new Promise<void>((resolve) => {
      release = resolve
    })
    drive.intercept = async (request) => {
      if (request.url().includes('alt=media')) await downloadHeld
    }
    const tabs = [await openNewTab(), await openNewTab()]
    await tabs[1].waitForTimeout(500)
    release()

    for (const tab of tabs) await expect(tab.getByRole('button', { name: 'From Drive', exact: true })).toBeVisible()
    await tabs[1].waitForTimeout(2500)
    const local = await readLocal()
    expect(widgetIds(local.pages)).toEqual({ 'page-1': ['n'] })
    expect(local.settings?.theme).toBe('dark-elegance')
    expect(drive.file.data.settings?.theme).toBe('dark-elegance')
  })

  test('settings imported before the first sync beat the ones in Drive', async ({
    drive,
    seedStorage,
    openNewTab,
    useDevice,
    readLocal,
  }) => {
    drive.intercept = () => ({ status: 500, body: '{}' })
    await seedStorage({ pages: [makePage([])], settings: makeSettings() })
    const tab = await openNewTab()
    await tab.getByRole('button', { name: 'Open settings' }).click()
    await tab.getByRole('button', { name: 'Sync and backup', exact: true }).click()
    const backup = { version: '1.0.0', data: { pages: [makePage([])], settings: makeSettings({ theme: 'plum-blossom' }) } }
    await tab
      .locator('input[type="file"]')
      .setInputFiles({ name: 'backup.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(backup)) })
    await tab.getByRole('button', { name: /^Replace/ }).click()
    await tab.getByRole('button', { name: 'Import', exact: true }).click()
    await expect.poll(async () => (await readLocal()).settings?.theme).toBe('plum-blossom')
    const imported = await readLocal()
    await tab.close()

    drive.intercept = null
    drive.put(makeCloudFile({ pages: [makePage([])], settings: makeSettings({ updated_at: at(5) }) }))
    await pull(await useDevice(imported))
    expect((await readLocal()).settings?.theme).toBe('plum-blossom')
    expect(drive.file.data.settings?.theme).toBe('plum-blossom')
  })

  test('a file that was removed from Drive is made again by the next sync', async ({ drive, useDevice }) => {
    const tab = await useDevice({ pages: [makePage([note('n')])], settings: makeSettings() })
    await push(tab)
    drive.files = []
    await pull(tab)
    await push(tab)
    expect(drive.files).toHaveLength(1)
  })

  test('an edit made while a pull is being saved is kept', async ({ drive, seedStorage, openNewTab, readLocal }) => {
    await seedStorage({ pages: [makePage([])], settings: makeSettings() })
    drive.put(makeCloudFile({ pages: [makePage([]), makePage([], { id: 'page-2', name: 'From Drive', order: 1 })] }))
    let release = () => undefined as void
    const downloadHeld = new Promise<void>((resolve) => {
      release = resolve
    })
    drive.intercept = async (request) => {
      if (request.url().includes('alt=media')) await downloadHeld
    }
    const page = await openNewTab()
    await page.getByRole('button', { name: /edit/i }).first().click()
    const addPage = page.getByRole('button', { name: 'Add page' })
    await expect(addPage).toBeVisible()
    await page.evaluate(() => {
      const { local } = chrome.storage
      const get = local.get.bind(local) as (...args: unknown[]) => Promise<unknown> | void
      const slow = <T>(result: T) => new Promise<T>((resolve) => setTimeout(() => resolve(result), 600))
      ;(local as { get: unknown }).get = (keys: unknown, callback?: (result: unknown) => void) => {
        if (!JSON.stringify(keys ?? '').includes('pages')) return get(keys, ...(callback ? [callback] : []))
        document.title = 'reading pages'
        const result = (get(keys) as Promise<unknown>).then(slow)
        if (!callback) return result
        void result.then(callback)
      }
    })

    release()
    await expect(page).toHaveTitle('reading pages')
    await addPage.click()

    await expect.poll(async () => (await readLocal()).pages?.map(({ name }) => name)).toContain('New Page')
    await page.waitForTimeout(2000)
    expect((await readLocal()).pages?.map(({ name }) => name)).toContain('New Page')
  })
})

test.describe('file format', () => {
  test('the bookmark-only file of version 1 is added without removing anything', async ({
    drive,
    useDevice,
    readLocal,
  }) => {
    const bookmarks = (id: string) => makeWidget('bookmark', { bookmarks: [] }, { id })
    const v1Page = makePage([bookmarks('from-v1')], { updated_at: at(20), layout_updated_at: undefined })
    const v1File = {
      version: '1.0.0',
      syncedAt: at(2),
      data: { bookmarkPages: [v1Page], settings: makeSettings() },
    }
    const local = { pages: [makePage([bookmarks('local'), note('note')])], settings: makeSettings() }
    const expected = { 'page-1': ['from-v1', 'local', 'note'] }

    drive.put(v1File)
    await pull(await useDevice(local))
    expect(widgetIds((await readLocal()).pages)).toEqual(expected)

    drive.put(v1File)
    await push(await useDevice(local))
    expect(widgetIds(drive.file.data.pages)).toEqual(expected)
  })

  test('AI Chat from a device with an older version stays out, without uploading back and forth', async ({
    drive,
    useDevice,
    readLocal,
  }) => {
    const settings = makeSettings()
    drive.put(makeCloudFile({ pages: [makePage([note('a'), note('b'), makeAIChat('chat')])], settings }))
    const page = await useDevice({ pages: [makePage([note('a'), note('b')])], settings })
    await pull(page)
    await push(page)
    expect(widgetIds((await readLocal()).pages)).toEqual({ 'page-1': ['a', 'b'] })
    expect((await readLocal()).sync_tombstones).toEqual({})
    expect(drive.uploads).toBe(0)

    await useDevice({ pages: [makePage([note('a'), note('b'), note('c')], { layout_updated_at: at(20) })], settings })
      .then(push)
    expect(widgetIds(drive.file.data.pages)).toEqual({ 'page-1': ['a', 'b', 'c'] })
  })

  test('the file keeps the format of version 2 and never holds an API key', async ({ drive, useDevice }) => {
    const weather = makeWidget('weather', { city: '', units: 'celsius', apiKey: 'sk-secret' } as never, { id: 'weather' })
    await push(
      await useDevice({
        pages: [makePage([weather, note('n')])],
        settings: makeSettings(),
        ai_config: { activeProvider: 'openai', openai: { apiKey: 'sk-secret', model: 'm' } },
        [notesStorageKey('n')]: blob('text', 3),
        sync_tombstones: tombstone('widget', 'gone', 3),
      })
    )

    expect(Object.keys(drive.file).sort()).toEqual(['data', 'syncedAt', 'version'])
    expect(drive.file.version).toBe('2.0.0')
    expect(drive.file.data).toMatchObject({
      pages: [{ id: 'page-1', widgets: [{ id: 'weather', page_id: 'page-1', order: 0 }, { id: 'n', order: 1 }] }],
      settings: makeSettings(),
      separateStore: { [notesStorageKey('n')]: blob('text', 3) },
      tombstones: tombstone('widget', 'gone', 3),
    })
    expect(JSON.stringify(drive.file)).not.toContain('sk-secret')
  })
})

test('a revoked Google permission offers to reconnect', async ({ context, seedStorage, openNewTab }) => {
  await stubGoogleAuth(context)
  await context.addInitScript(() => {
    const { identity } = chrome
    if (identity) identity.getAuthToken = () => Promise.reject(new Error('OAuth2 not granted or revoked.'))
  })
  const tasks = makeWidget('google-tasks', { googleConnected: true, selectedTaskListId: 'one' }, { id: 'tasks' })
  await seedStorage({ pages: [makePage([tasks])], settings: makeSettings() })
  const page = await openNewTab()
  await expect(page.locator('[data-widget-id="tasks"]').getByRole('button', { name: /reconnect/i })).toBeVisible()
})
