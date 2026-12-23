import type { CalendarEvent } from '../types'
import { logger } from '../utils/logger'
import {
  authorizeGoogle,
  getGoogleAccessToken,
  invalidateGoogleToken,
  reconnectGoogle,
  throwForBadResponse,
} from './googleAuth'

const CALENDAR_SCOPES = [
  'https://www.googleapis.com/auth/calendar.readonly',
  'https://www.googleapis.com/auth/calendar.events.readonly',
]

interface ApiEventTime {
  date?: string
  dateTime?: string
}

interface ApiEvent {
  id: string
  summary?: string
  colorId?: string
  start: ApiEventTime
  end: ApiEventTime
}

export function initiateGoogleCalendarAuth(): Promise<string> {
  return authorizeGoogle(CALENDAR_SCOPES)
}

export function reconnectGoogleCalendar(): Promise<string> {
  return reconnectGoogle(CALENDAR_SCOPES)
}

/** Sends a request to a Google API. A cached token that Google no longer accepts is replaced once. */
export async function googleFetch(
  scopes: string[],
  url: string,
  failureLabel: string,
  init?: RequestInit
): Promise<Response> {
  const send = async () => {
    const token = await getGoogleAccessToken(scopes)
    const response = await fetch(url, { ...init, headers: { ...init?.headers, Authorization: `Bearer ${token}` } })
    return { token, response }
  }

  let { token, response } = await send()
  if (response.status === 401) {
    await invalidateGoogleToken(token)
    ;({ token, response } = await send())
  }
  return response.ok ? response : throwForBadResponse(response, token, failureLabel)
}

/** Loads a Google API list, following every page of it. */
export async function fetchAllItems<T>(
  scopes: string[],
  url: string,
  params: Record<string, string>,
  failureLabel: string
): Promise<T[]> {
  const query = new URLSearchParams(params)
  const items: T[] = []
  let nextPageToken: string | undefined
  do {
    if (nextPageToken) query.set('pageToken', nextPageToken)
    const response = await googleFetch(scopes, `${url}?${query}`, failureLabel)
    const page: { items?: T[]; nextPageToken?: string } = await response.json()
    items.push(...(page.items ?? []))
    nextPageToken = page.nextPageToken
  } while (nextPageToken)
  return items
}

async function fetchCalendarEvents(calendarId: string, start: Date, end: Date): Promise<CalendarEvent[]> {
  const items = await fetchAllItems<ApiEvent>(
    CALENDAR_SCOPES,
    `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(calendarId)}/events`,
    {
      timeMin: start.toISOString(),
      timeMax: end.toISOString(),
      singleEvents: 'true',
      orderBy: 'startTime',
      maxResults: '2500',
    },
    'Failed to fetch events'
  )

  return items.map((item) => ({
    id: item.id,
    title: item.summary || 'Untitled event',
    start: item.start.dateTime ?? item.start.date ?? '',
    end: item.end.dateTime ?? item.end.date ?? '',
    allDay: !!item.start.date,
    colorId: item.colorId,
    calendarId,
  }))
}

/** Fails only when no calendar could be loaded; otherwise tells how many are missing. */
export async function fetchGoogleEvents(
  calendarIds: string[],
  start: Date,
  end: Date
): Promise<{ events: CalendarEvent[]; failedCalendars: number }> {
  const results = await Promise.allSettled(calendarIds.map((id) => fetchCalendarEvents(id, start, end)))
  const failures = results.filter((result) => result.status === 'rejected')
  if (failures.length === calendarIds.length) throw failures[0].reason
  failures.forEach((failure) => logger.error('Failed to fetch events of a calendar:', failure.reason))

  return {
    events: results.flatMap((result) => (result.status === 'fulfilled' ? result.value : [])),
    failedCalendars: failures.length,
  }
}

export async function disconnectGoogle(): Promise<void> {
  try {
    await chrome.identity.clearAllCachedAuthTokens()
  } catch (error) {
    logger.error('Error clearing cached Google auth tokens:', error)
  }
}
