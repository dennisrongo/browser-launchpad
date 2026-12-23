import type { Page, Settings, TombstoneStore, Widget } from '../types'

import { logger } from '../utils/logger'
import {
  clearGrantedScopes,
  getGrantedScopes,
  getManifestScopes,
  isReauthRequiredError,
  setGrantedScopes,
} from '../utils/authScopes'
import { dropRetiredWidgets } from '../utils/retiredWidgets'
import { stableStringify } from '../utils/stableStringify'
import { mergeVersionedBlob, toVersionedBlob } from '../utils/versionedBlob'
import { withTabRestore } from './googleAuth'
import { widgetAuxKeys, withStorageLock } from './storage'
import { isTombstonedNewerThan, mergeTombstoneStores, TOMBSTONE_KEY } from './tombstones'

const GOOGLE_DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.appdata'
const GOOGLE_DRIVE_SYNC_STATE_KEY = 'google_drive_sync_state'
const GOOGLE_DRIVE_SYNC_FILE_NAME = 'browser-launchpad-sync.json'
const GOOGLE_DRIVE_SYNC_VERSION = '2.0.0'
const REQUEST_TIMEOUT_MS = 120_000
const EPOCH = new Date(0).toISOString()
const GOOGLE_DRIVE_MANIFEST_CLIENT_ID_PLACEHOLDER =
  'REPLACE_WITH_GOOGLE_EXTENSION_CLIENT_ID.apps.googleusercontent.com'

const DEFAULT_GOOGLE_DRIVE_SYNC_STATE: GoogleDriveSyncState = {
  lastSyncedAt: null,
  lastError: null,
  syncFileId: null,
}

interface GoogleDriveFile {
  id: string
  name: string
  modifiedTime?: string
}

interface GoogleDriveFileListResponse {
  files?: GoogleDriveFile[]
}

// OAuth endpoints answer with a string, the Drive API with an object.
interface GoogleErrorResponse {
  error?: string | { message?: string }
  error_description?: string
}

interface GoogleDriveSyncFileResponse {
  id: string
  name?: string
  modifiedTime?: string
}

export interface GoogleDriveManifestConfig {
  clientId: string
  isConfigured: boolean
  scopes: string[]
}

export interface GoogleDriveSyncState {
  lastSyncedAt: string | null
  lastError: string | null
  syncFileId: string | null
}

export interface GoogleDriveSyncPayload {
  version: string
  syncedAt: string
  data: {
    pages?: Page[]
    settings: Settings
    separateStore?: Record<string, unknown>
    tombstones?: TombstoneStore
    // Legacy v1 payloads stored only bookmark widgets under bookmarkPages.
    bookmarkPages?: Page[]
  }
}

interface SyncData {
  pages: Page[]
  settings: Settings
  separateStore: Record<string, unknown>
  tombstones: TombstoneStore
}

type LocalData = Omit<SyncData, 'settings'> & { settings?: Settings; isFirstSync: boolean }

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function isPage(value: unknown): value is Page {
  return (
    isRecord(value) &&
    Array.isArray(value.widgets) &&
    typeof value.id === 'string' &&
    typeof value.name === 'string' &&
    typeof value.order === 'number' &&
    typeof value.created_at === 'string'
  )
}

function isSettings(value: unknown): value is Settings {
  if (!isRecord(value)) {
    return false
  }

  return (
    typeof value.id === 'string' &&
    typeof value.theme === 'string' &&
    typeof value.grid_columns === 'number' &&
    typeof value.grid_gap === 'number' &&
    typeof value.created_at === 'string' &&
    typeof value.updated_at === 'string'
  )
}

function isGoogleDriveSyncPayload(value: unknown): value is GoogleDriveSyncPayload {
  if (!isRecord(value) || !isRecord(value.data)) {
    return false
  }

  const data = value.data

  if (
    typeof value.version !== 'string' ||
    typeof value.syncedAt !== 'string' ||
    !isSettings(data.settings)
  ) {
    return false
  }

  // v2 payload: full pages array (+ optional separateStore).
  // An empty pages array is rejected as corrupt — the app always
  // guarantees at least one page, so an empty backup would otherwise
  // wipe all local data on restore.
  if (Array.isArray(data.pages)) {
    if (data.pages.length === 0) {
      return false
    }
    if (!data.pages.every(isPage)) {
      return false
    }
    if (data.separateStore !== undefined && !isRecord(data.separateStore)) {
      return false
    }
    return true
  }

  // v1 legacy payload: bookmark-only pages
  if (Array.isArray(data.bookmarkPages)) {
    return data.bookmarkPages.every(isPage)
  }

  return false
}

async function parseGoogleError(response: Response): Promise<string> {
  const text = await response.text()

  try {
    const { error, error_description } = JSON.parse(text) as GoogleErrorResponse
    const message = typeof error === 'string' ? error : error?.message
    return error_description || message || text || 'Unknown Google API error'
  } catch {
    return text || 'Unknown Google API error'
  }
}

function getGoogleDriveAuthTokenOptions(
  interactive: boolean
): chrome.identity.TokenDetails {
  return {
    interactive,
    scopes: [GOOGLE_DRIVE_SCOPE],
  }
}

function getGoogleDriveManifestConfigInternal(): GoogleDriveManifestConfig {
  const oauth2 = chrome.runtime.getManifest().oauth2
  const clientId = oauth2?.client_id ?? ''
  const scopes = oauth2?.scopes ?? []
  const isConfigured =
    !!clientId &&
    clientId !== GOOGLE_DRIVE_MANIFEST_CLIENT_ID_PLACEHOLDER &&
    scopes.includes(GOOGLE_DRIVE_SCOPE)

  return {
    clientId,
    isConfigured,
    scopes,
  }
}

async function getAuthToken(interactive: boolean): Promise<string> {
  const manifestConfig = getGoogleDriveManifestConfigInternal()

  if (!manifestConfig.isConfigured) {
    throw new Error(
      'Google Drive OAuth is not configured in manifest.json yet. Add your Chrome Extension OAuth client ID to public/manifest.json and reload the extension.'
    )
  }

  const result = await chrome.identity.getAuthToken(
    getGoogleDriveAuthTokenOptions(interactive)
  )

  if (!result.token) {
    throw new Error(
      interactive
        ? 'Google Drive sign-in did not return an access token.'
        : 'Google Drive is not connected. Open Settings and connect Google Drive first.'
    )
  }

  return result.token
}

async function invalidateAuthToken(token: string): Promise<void> {
  try {
    await chrome.identity.removeCachedAuthToken({ token })
  } catch (error) {
    logger.warn('Failed to remove cached Google Drive token', error)
  }
}

async function googleDriveRequest(url: string, init: RequestInit = {}): Promise<Response> {
  const token = await getAuthToken(false)
  const headers = new Headers(init.headers)
  headers.set('Authorization', `Bearer ${token}`)

  let response = await fetch(url, {
    ...init,
    headers,
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  })

  if (response.status === 401) {
    await invalidateAuthToken(token)

    const freshToken = await getAuthToken(false)
    const retryHeaders = new Headers(init.headers)
    retryHeaders.set('Authorization', `Bearer ${freshToken}`)

    response = await fetch(url, {
      ...init,
      headers: retryHeaders,
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    })
  }

  if (!response.ok) {
    const errorClone = response.clone()
    const errorBody = await errorClone.text()
    if (isReauthRequiredError(errorBody)) {
      logger.warn(
        '[GoogleDrive] API error indicates revoked consent or changed scopes; forcing re-authentication.'
      )
      await forceGoogleDriveReauth()
    }
  }

  return response
}

async function listGoogleDriveAppDataFiles(): Promise<GoogleDriveFile[]> {
  const url = new URL('https://www.googleapis.com/drive/v3/files')
  url.searchParams.set('spaces', 'appDataFolder')
  url.searchParams.set('fields', 'files(id,name,modifiedTime)')
  url.searchParams.set('pageSize', '100')

  const response = await googleDriveRequest(url.toString())

  if (!response.ok) {
    throw new Error(await parseGoogleError(response))
  }

  const data = (await response.json()) as GoogleDriveFileListResponse
  return data.files ?? []
}

async function findGoogleDriveSyncFile(): Promise<GoogleDriveFile | null> {
  const files = await listGoogleDriveAppDataFiles()

  const matchingFiles = files
    .filter((file) => file.name === GOOGLE_DRIVE_SYNC_FILE_NAME)
    .sort((left, right) =>
      (right.modifiedTime ?? '').localeCompare(left.modifiedTime ?? '')
    )

  return matchingFiles[0] ?? null
}

async function uploadGoogleDriveSyncFile(
  payload: GoogleDriveSyncPayload,
  fileId?: string
): Promise<GoogleDriveSyncFileResponse> {
  const boundary = `browser-launchpad-${Date.now()}`
  const metadata = fileId
    ? { name: GOOGLE_DRIVE_SYNC_FILE_NAME }
    : { name: GOOGLE_DRIVE_SYNC_FILE_NAME, parents: ['appDataFolder'] }

  const multipartBody = [
    `--${boundary}`,
    'Content-Type: application/json; charset=UTF-8',
    '',
    JSON.stringify(metadata),
    `--${boundary}`,
    'Content-Type: application/json; charset=UTF-8',
    '',
    JSON.stringify(payload),
    `--${boundary}--`,
  ].join('\r\n')

  const url = new URL(
    fileId
      ? `https://www.googleapis.com/upload/drive/v3/files/${fileId}`
      : 'https://www.googleapis.com/upload/drive/v3/files'
  )
  url.searchParams.set('uploadType', 'multipart')
  url.searchParams.set('fields', 'id,name,modifiedTime')

  const response = await googleDriveRequest(url.toString(), {
    method: fileId ? 'PATCH' : 'POST',
    headers: {
      'Content-Type': `multipart/related; boundary=${boundary}`,
    },
    body: multipartBody,
  })

  if (!response.ok) {
    throw new Error(await parseGoogleError(response))
  }

  return (await response.json()) as GoogleDriveSyncFileResponse
}

// Returns null when the file holds something else than a backup. Any request
// that fails throws instead, so it can never be taken for an empty Drive.
async function downloadSyncData(fileId: string): Promise<SyncData | null> {
  const url = new URL(`https://www.googleapis.com/drive/v3/files/${fileId}`)
  url.searchParams.set('alt', 'media')

  const response = await googleDriveRequest(url.toString())

  if (!response.ok) {
    throw new Error(await parseGoogleError(response))
  }

  const text = await response.text()
  let payload: unknown = null
  try {
    payload = JSON.parse(text)
  } catch (error) {
    logger.warn('The Google Drive sync file is not valid JSON', error)
  }

  if (!isGoogleDriveSyncPayload(payload)) {
    logger.warn('The Google Drive sync file is not valid for Browser Launchpad.')
    return null
  }

  const { pages, bookmarkPages = [], settings, separateStore = {}, tombstones = {} } = payload.data
  return {
    // v1 pages list only the bookmark widgets, so they must not decide the layout.
    pages: preparePagesForSync(
      dropRetiredWidgets(pages ?? bookmarkPages.map((page) => ({ ...page, layout_updated_at: EPOCH })))
    ),
    settings,
    separateStore,
    tombstones,
  }
}

async function findCloudData(): Promise<{ fileId?: string; cloud: SyncData | null }> {
  const file = await findGoogleDriveSyncFile()
  return { fileId: file?.id, cloud: file && (await downloadSyncData(file.id)) }
}

// The title-based keys come from older versions. Widgets read them only while
// their id-based key does not exist.
function getSeparateStoreKeys({ id, title, type }: Widget): string[] {
  switch (type) {
    case 'notes':
      return [widgetAuxKeys.notes(id), widgetAuxKeys.notesLegacy(title)]
    case 'todo':
      return [widgetAuxKeys.todo(id), widgetAuxKeys.todoLegacy(title)]
    case 'pomodoro':
      return [widgetAuxKeys.pomodoroHistory(id)]
    default:
      return []
  }
}

async function readLocalData(cloudPages: Page[] = []): Promise<LocalData> {
  const stored = await chrome.storage.local.get(['pages', 'settings', TOMBSTONE_KEY, GOOGLE_DRIVE_SYNC_STATE_KEY])
  const pages = (stored.pages ?? []) as Page[]
  const storeKeys = [...pages, ...cloudPages].flatMap(({ widgets }) => widgets.flatMap(getSeparateStoreKeys))

  return {
    pages,
    settings: stored.settings as Settings | undefined,
    separateStore: await chrome.storage.local.get(storeKeys),
    tombstones: (stored[TOMBSTONE_KEY] ?? {}) as TombstoneStore,
    isFirstSync: !(stored[GOOGLE_DRIVE_SYNC_STATE_KEY] as GoogleDriveSyncState | undefined)?.lastSyncedAt,
  }
}

const timeOf = (timestamp: string | undefined) => Date.parse(timestamp ?? '') || 0

const getLayoutTime = (page: Page) => page.layout_updated_at ?? page.updated_at

// Every tie goes to the cloud copy: all devices see the same one, so they agree.
const isCloudNewer = (cloudTime: string | undefined, localTime: string | undefined) =>
  timeOf(cloudTime) >= timeOf(localTime)

const compareIds = (a: { id: string }, b: { id: string }) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)

// Page fields and widget content are last-write-wins by updated_at. The layout
// (column and order of all widgets) is merged as a whole: mixing two layouts
// would shuffle the page. Widgets the winning layout does not know go last in
// their column, by id, so every device computes the same order.
function mergePage(local: Page, cloud: Page): Page {
  const layout = isCloudNewer(getLayoutTime(cloud), getLayoutTime(local)) ? cloud : local
  const positions = new Map(
    layout.widgets.map(({ id, column, order }, index) => [id, { column: column ?? 0, order: order ?? index, index }])
  )

  const widgets = new Map(local.widgets.map((widget) => [widget.id, widget]))
  for (const widget of cloud.widgets) {
    const existing = widgets.get(widget.id)
    if (!existing || isCloudNewer(widget.updated_at, existing.updated_at)) widgets.set(widget.id, widget)
  }

  const placed = [...widgets.values()].map((widget) => ({
    widget,
    position: positions.get(widget.id) ?? { column: widget.column ?? 0, order: Number.MAX_SAFE_INTEGER, index: 0 },
  }))
  placed.sort(
    (a, b) =>
      a.position.column - b.position.column ||
      a.position.order - b.position.order ||
      a.position.index - b.position.index ||
      compareIds(a.widget, b.widget)
  )

  return {
    ...(isCloudNewer(cloud.updated_at, local.updated_at) ? cloud : local),
    layout_updated_at: getLayoutTime(layout),
    widgets: placed.map(({ widget, position }) => ({ ...widget, column: position.column })),
  }
}

interface WidgetCopy {
  page: Page
  widget: Widget
}

const compareCopies = (a: WidgetCopy, b: WidgetCopy) =>
  timeOf(a.widget.updated_at) - timeOf(b.widget.updated_at) ||
  timeOf(getLayoutTime(a.page)) - timeOf(getLayoutTime(b.page)) ||
  compareIds(a.page, b.page)

// A widget moved to another page is still on its old page in the other copy of
// the data. Its newest copy decides which page keeps it.
function findNewestCopies(pages: Page[]): Map<string, WidgetCopy> {
  const newest = new Map<string, WidgetCopy>()
  for (const page of pages) {
    for (const widget of page.widgets) {
      const copy = { page, widget }
      const other = newest.get(widget.id)
      if (!other || compareCopies(copy, other) > 0) newest.set(widget.id, copy)
    }
  }
  return newest
}

// Absence is never a deletion: only a tombstone newer than the last edit
// removes a page or a widget. Merging does not count as an edit, so it must
// not touch updated_at, or it would beat real edits and tombstones.
function mergePages(localPages: Page[], cloudPages: Page[], tombstones: TombstoneStore): Page[] {
  const cloudById = new Map(cloudPages.map((page) => [page.id, page]))
  const localIds = new Set(localPages.map(({ id }) => id))
  const merged = [
    ...localPages.map((page) => mergePage(page, cloudById.get(page.id) ?? page)),
    ...cloudPages.filter(({ id }) => !localIds.has(id)).map((page) => mergePage(page, page)),
  ]

  const pages = merged.filter(({ id, updated_at }) => !isTombstonedNewerThan(tombstones, id, updated_at))
  if (pages.length === 0 && merged.length > 0) {
    // Two devices each deleted the page the other one kept. The app needs a
    // page, so the last edited one outlives its tombstone.
    const [last] = merged.sort((a, b) => timeOf(b.updated_at) - timeOf(a.updated_at) || compareIds(a, b))
    pages.push({ ...last, updated_at: tombstones[last.id].deletedAt })
  }

  const newestCopies = findNewestCopies(pages)
  return pages
    .map((page) => {
      const columnLengths = new Map<number, number>()
      const widgets = page.widgets
        .filter((widget) => newestCopies.get(widget.id)?.widget === widget)
        .filter(({ id, updated_at }) => !isTombstonedNewerThan(tombstones, id, updated_at))
        .map((widget) => {
          const order = columnLengths.get(widget.column) ?? 0
          columnLengths.set(widget.column, order + 1)
          return { ...widget, order }
        })
      return { ...page, widgets }
    })
    .sort((a, b) => a.order - b.order || compareIds(a, b))
}

function scrubWidgetConfig(widget: Widget): Widget {
  if (widget.type === 'weather') {
    const config = widget.config as unknown as Record<string, unknown>
    if ('apiKey' in config && config.apiKey) {
      return { ...widget, config: { ...widget.config, apiKey: '' } } as unknown as Widget
    }
  }

  return widget
}

export function preparePagesForSync(pages: Page[]): Page[] {
  return pages.map((page) => ({
    ...page,
    widgets: page.widgets.map((widget) => ({
      ...scrubWidgetConfig(widget),
      page_id: page.id,
    })),
  }))
}

// Per-key last-write-wins for the data of the widgets on the given pages.
// Values without a timestamp come from older versions and count as oldest.
function mergeSeparateStore(
  pages: Page[],
  local: Record<string, unknown>,
  cloud: Record<string, unknown>
): Record<string, unknown> {
  const merged: Record<string, unknown> = {}

  for (const widget of pages.flatMap(({ widgets }) => widgets)) {
    const key = getSeparateStoreKeys(widget).find((candidate) => candidate in local || candidate in cloud)
    if (!key) continue
    const localBlob = toVersionedBlob(local[key] ?? cloud[key], EPOCH)
    const cloudBlob = toVersionedBlob(cloud[key] ?? local[key], EPOCH)
    merged[key] = mergeVersionedBlob(localBlob, cloudBlob)
  }

  return merged
}

// A device that never had its settings changed holds the defaults, stamped with
// the install time. When devices meet for the first time, those must not beat
// the settings the user chose elsewhere.
const areUntouched = ({ created_at, updated_at }: Settings) => timeOf(updated_at) - timeOf(created_at) < 1000

function mergeSettings({ settings: local, isFirstSync }: LocalData, cloud: Settings | undefined): Settings | undefined {
  if (!local || !cloud) return local ?? cloud
  if (isFirstSync && areUntouched(local) !== areUntouched(cloud)) return areUntouched(local) ? cloud : local
  return isCloudNewer(cloud.updated_at, local.updated_at) ? cloud : local
}

function mergeSyncData(local: LocalData, cloud: SyncData | null): SyncData {
  const tombstones = mergeTombstoneStores(local.tombstones, cloud?.tombstones ?? {})
  const pages = mergePages(local.pages, cloud?.pages ?? [], tombstones)
  const settings = mergeSettings(local, cloud?.settings)

  if (!settings || pages.length === 0) {
    throw new Error('Settings are not available yet. Save your settings and try again.')
  }

  return {
    pages,
    settings,
    separateStore: mergeSeparateStore(pages, local.separateStore, cloud?.separateStore ?? {}),
    tombstones,
  }
}

// Widgets carry their position, so their place in the array means nothing.
const serializePages = (pages: Page[]) =>
  stableStringify(pages.map((page) => ({ ...page, widgets: [...page.widgets].sort(compareIds) })))

const serializeSyncData = ({ pages, ...rest }: SyncData) =>
  serializePages(preparePagesForSync(pages)) + stableStringify(rest)

function mergeIntoLocalData(
  cloud: SyncData | null,
  keepLocalSettings = true
): Promise<{ merged: SyncData; didPagesChange: boolean }> {
  return withStorageLock(async () => {
    const local = await readLocalData(cloud?.pages)
    const merged = mergeSyncData(keepLocalSettings ? local : { ...local, settings: undefined }, cloud)
    const didPagesChange = serializePages(merged.pages) !== serializePages(local.pages)

    // One write, so a failure can not leave half of the merge behind.
    await chrome.storage.local.set({
      ...merged.separateStore,
      ...(didPagesChange && { pages: merged.pages }),
      settings: merged.settings,
      [TOMBSTONE_KEY]: merged.tombstones,
    })

    return { merged, didPagesChange }
  })
}

// The local data as of the last sync of this tab. Auto-sync has nothing to do
// while it is unchanged, which also covers the change a sync itself writes.
let lastSyncedData: string | null = null

async function uploadIfChanged(merged: SyncData, cloud: SyncData | null, fileId?: string): Promise<void> {
  const serialized = serializeSyncData(merged)

  if (!cloud || serialized !== serializeSyncData(cloud)) {
    const payload: GoogleDriveSyncPayload = {
      version: GOOGLE_DRIVE_SYNC_VERSION,
      syncedAt: new Date().toISOString(),
      data: { ...merged, pages: preparePagesForSync(merged.pages) },
    }
    fileId = (await uploadGoogleDriveSyncFile(payload, fileId)).id
  }

  lastSyncedData = serialized
  await updateGoogleDriveSyncState({
    lastError: null,
    lastSyncedAt: new Date().toISOString(),
    syncFileId: fileId,
  })
}

// Two tabs syncing at once would both create the file or overwrite each other.
const withSyncLock = (task: () => Promise<void>) => navigator.locks.request('launchpad-drive-sync', task)

export async function getGoogleDriveSyncState(): Promise<GoogleDriveSyncState> {
  try {
    const result = await chrome.storage.local.get(GOOGLE_DRIVE_SYNC_STATE_KEY)

    return {
      ...DEFAULT_GOOGLE_DRIVE_SYNC_STATE,
      ...(result[GOOGLE_DRIVE_SYNC_STATE_KEY] as Partial<GoogleDriveSyncState> | undefined),
    }
  } catch (error) {
    logger.error('Failed to load Google Drive sync state', error)
    return DEFAULT_GOOGLE_DRIVE_SYNC_STATE
  }
}

async function updateGoogleDriveSyncState(
  updates: Partial<GoogleDriveSyncState>
): Promise<GoogleDriveSyncState> {
  const currentState = await getGoogleDriveSyncState()
  const nextState = {
    ...currentState,
    ...updates,
  }

  await chrome.storage.local.set({ [GOOGLE_DRIVE_SYNC_STATE_KEY]: nextState })
  return nextState
}

export async function resetGoogleDriveSyncState(): Promise<void> {
  await chrome.storage.local.remove(GOOGLE_DRIVE_SYNC_STATE_KEY)
}

export async function isGoogleDriveAuthorized(): Promise<boolean> {
  try {
    await getAuthToken(false)
    return true
  } catch {
    return false
  }
}

export async function initiateGoogleDriveAuth(): Promise<string> {
  const token = await withTabRestore(async () => {
    try {
      return await getAuthToken(true)
    } catch (error) {
      const message = error instanceof Error ? error.message : ''
      if (!/invalid credentials|credentials rejected/i.test(message)) throw error
      await chrome.identity.clearAllCachedAuthTokens().catch(() => undefined)
      return getAuthToken(true)
    }
  })
  await updateGoogleDriveSyncState({ lastError: null })
  await setGrantedScopes(getManifestScopes())
  return token
}

export async function forceGoogleDriveReauth(): Promise<void> {
  logger.info('[GoogleDrive] Forcing re-authentication due to scope or consent change.')

  // Asking for consent again works without the old token being revoked.
  await disconnectGoogleDrive().catch(clearGoogleAccess)
  await resetGoogleDriveSyncState()

  try {
    await initiateGoogleDriveAuth()
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'Google Drive re-authentication failed.'
    await updateGoogleDriveSyncState({ lastError: message })
    logger.error('[GoogleDrive] Re-authentication failed.', error)
  }
}

async function reportSyncError(error: unknown, context: string): Promise<void> {
  await updateGoogleDriveSyncState({ lastError: error instanceof Error ? error.message : context })
  logger.error(context, error)
}

/** Brings Drive and this device to the same merged state. Runs after a local change. */
export async function syncLocalDataToGoogleDrive(): Promise<void> {
  try {
    // Without Drive connected there is nothing to sync and nothing to report.
    if (!(await isGoogleDriveAuthorized()) && !(await getGrantedScopes())) return

    await withSyncLock(async () => {
      const local = mergeSyncData(await readLocalData(), null)
      if (serializeSyncData(local) === lastSyncedData) return

      const { fileId, cloud } = await findCloudData()
      const { merged } = await mergeIntoLocalData(cloud)
      await uploadIfChanged(merged, cloud, fileId)
    })
  } catch (error) {
    await reportSyncError(error, 'Google Drive sync failed')
    throw error
  }
}

/** The same merge on request. The settings in Drive replace the local ones. */
export async function restoreLocalDataFromGoogleDrive(): Promise<void> {
  try {
    await withSyncLock(async () => {
      const { fileId, cloud } = await findCloudData()
      if (!cloud) {
        throw new Error(
          fileId
            ? 'The backup in Google Drive is not valid for Browser Launchpad.'
            : 'No Browser Launchpad backup was found in Google Drive yet.'
        )
      }

      const { merged } = await mergeIntoLocalData(cloud, false)
      await uploadIfChanged(merged, cloud, fileId)
    })
  } catch (error) {
    await reportSyncError(error, 'Google Drive restore failed')
    throw error
  }
}

/**
 * The same merge when a tab opens. It also uploads what an earlier sync could
 * not (offline, tab closed too soon). Returns whether the local pages changed.
 */
export async function pullAndMergeFromGoogleDrive(): Promise<boolean> {
  let didPagesChange = false

  try {
    if (!(await isGoogleDriveAuthorized())) return false

    await withSyncLock(async () => {
      const { fileId, cloud } = await findCloudData()
      if (!cloud) {
        lastSyncedData = null
        return
      }

      const result = await mergeIntoLocalData(cloud)
      didPagesChange = result.didPagesChange
      await uploadIfChanged(result.merged, cloud, fileId)
    })
  } catch (error) {
    lastSyncedData = null
    logger.error('Google Drive auto-pull failed', error)
  }

  return didPagesChange
}

async function revokeToken(token: string): Promise<void> {
  const response = await fetch(`https://oauth2.googleapis.com/revoke?token=${token}`, { method: 'POST' })
  // 400 means the token was no longer valid, so there is nothing left to revoke.
  if (!response.ok && response.status !== 400) throw new Error(`Google answered with status ${response.status}.`)
}

/** Ends Google access. Throws when Google could not be told, as access then goes on. */
export async function disconnectGoogleDrive(): Promise<void> {
  try {
    await revokeToken(await getAuthToken(false))
  } catch (error) {
    if (await isGoogleDriveAuthorized()) {
      logger.warn('Failed to revoke Google Drive token', error)
      throw new Error('Google could not be reached, so this device is still connected. Try again when you are online.')
    }
  }
  await clearGoogleAccess()
}

async function clearGoogleAccess(): Promise<void> {
  lastSyncedData = null

  try {
    await chrome.identity.clearAllCachedAuthTokens()
  } catch (error) {
    logger.warn('Failed to clear cached Google auth tokens', error)
  }

  await updateGoogleDriveSyncState({ lastError: null })
  await clearGrantedScopes()
}
