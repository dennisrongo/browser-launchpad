import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { addMonths, addWeeks, format, isSameDay, startOfDay } from 'date-fns'
import { CalendarDays, CalendarRange, RefreshCw } from 'lucide-react'

import type { CalendarEvent, CalendarWidgetConfig } from '../types'
import { DayEventsModal } from '../components/DayEventsModal'
import { ServiceErrorState } from '../components/ServiceErrorState'
import { UpdatedAgo } from '../components/UpdatedAgo'
import { WidgetActions } from '../components/WidgetSlots'
import { describeAuthError, onGoogleAuthRestored } from '../services/googleAuth'
import {
  disconnectGoogle,
  fetchGoogleEvents,
  initiateGoogleCalendarAuth,
  reconnectGoogleCalendar,
} from '../services/googleCalendar'
import {
  invalidateWidgetCacheType,
  readWidgetCache,
  widgetCacheKey,
  writeWidgetCache,
} from '../services/widgetCache'
import {
  formatAgendaTime,
  formatMonthYear,
  formatWeekRange,
  getDayAbbreviations,
  getEventColor,
  getEventsForDay,
  getMonthGrid,
  getWeekGrid,
  getWeekNumber,
} from '../utils/calendar'
import { logger } from '../utils/logger'

interface CalendarWidgetProps {
  widgetId: string
  config: CalendarWidgetConfig
  onConfigChange?: (newConfig: CalendarWidgetConfig) => void
}

interface LoadedEvents {
  calendars: string
  month: number
  events: CalendarEvent[]
  fetchedAt: number
  fresh: boolean
  failedCalendars: number
}

const NO_EVENTS: CalendarEvent[] = []
const MAX_DOTS = 3
const MAX_AGENDA_EVENTS = { month: 4, week: 3 }

const getMonthIndex = (date: Date) => date.getFullYear() * 12 + date.getMonth()

/** The month before to the month after, plus the days of other months that their grids show. */
function getFetchWindow(monthIndex: number): [Date, Date] {
  const year = Math.floor(monthIndex / 12)
  const month = monthIndex % 12
  return [new Date(year, month - 1, 1 - 7), new Date(year, month + 2, 1 + 7)]
}

const cacheKeyOf = (widgetId: string, calendars: string, month: number) =>
  widgetCacheKey('calendar', widgetId, calendars, month)

function readCachedEvents(widgetId: string, calendars: string, month: number): LoadedEvents | null {
  const hit = readWidgetCache<CalendarEvent[]>(cacheKeyOf(widgetId, calendars, month))
  return hit && { calendars, month, events: hit.data, fetchedAt: hit.fetchedAt, fresh: hit.fresh, failedCalendars: 0 }
}

/** The current day, also when the tab stays open past midnight. */
function useToday(): Date {
  const [today, setToday] = useState(() => startOfDay(new Date()))

  useEffect(() => {
    const check = () => setToday((day) => (isSameDay(day, new Date()) ? day : startOfDay(new Date())))
    const interval = setInterval(check, 60 * 1000)
    document.addEventListener('visibilitychange', check)
    return () => {
      clearInterval(interval)
      document.removeEventListener('visibilitychange', check)
    }
  }, [])

  return today
}

export function CalendarWidget({ widgetId, config, onConfigChange }: CalendarWidgetProps) {
  const { googleConnected } = config
  const viewMode = config.viewMode ?? 'month'
  const firstDayOfWeek = config.firstDayOfWeek ?? 0
  const showWeekNumbers = config.showWeekNumbers ?? false
  const calendars = config.selectedCalendars?.join(',') || 'primary'

  const today = useToday()
  const [viewDate, setViewDate] = useState<Date | null>(null)
  const [selectedDate, setSelectedDate] = useState<Date | null>(null)
  const [detailsDate, setDetailsDate] = useState<Date | null>(null)
  const shownDate = viewDate ?? today
  const shownMonth = getMonthIndex(shownDate)

  const [loaded, setLoaded] = useState(() =>
    googleConnected ? readCachedEvents(widgetId, calendars, shownMonth) : null
  )
  const [error, setError] = useState<unknown>(null)
  const [loading, setLoading] = useState(false)
  const [authorizing, setAuthorizing] = useState(false)
  const requestRef = useRef(0)

  const current = loaded?.calendars === calendars ? loaded : null
  const covered = current !== null && Math.abs(shownMonth - current.month) <= 1
  const events = current?.events ?? NO_EVENTS

  const loadEvents = useCallback(async () => {
    const requestId = ++requestRef.current
    setError(null)
    setLoading(true)
    try {
      const result = await fetchGoogleEvents(calendars.split(','), ...getFetchWindow(shownMonth))
      if (requestId !== requestRef.current) return
      const fetchedAt = result.failedCalendars
        ? Date.now()
        : writeWidgetCache('calendar', widgetId, cacheKeyOf(widgetId, calendars, shownMonth), result.events)
      setLoaded({ calendars, month: shownMonth, fetchedAt, fresh: true, ...result })
    } catch (err) {
      if (requestId !== requestRef.current) return
      logger.error('Error loading Google Calendar data:', err)
      setError(err)
    } finally {
      if (requestId === requestRef.current) setLoading(false)
    }
  }, [widgetId, calendars, shownMonth])

  const needsLoad = googleConnected && !(covered && current.fresh)

  useEffect(() => {
    if (!needsLoad) return
    const cached = covered ? null : readCachedEvents(widgetId, calendars, shownMonth)
    if (cached) setLoaded(cached)
    if (!cached?.fresh) loadEvents()
  }, [needsLoad, covered, widgetId, calendars, shownMonth, loadEvents])

  useEffect(() => {
    if (!googleConnected) return
    const handleVisibility = () => {
      if (!document.hidden) loadEvents()
    }
    document.addEventListener('visibilitychange', handleVisibility)
    const stopListening = onGoogleAuthRestored(loadEvents)
    return () => {
      document.removeEventListener('visibilitychange', handleVisibility)
      stopListening()
    }
  }, [googleConnected, loadEvents])

  const weeks = useMemo(
    () =>
      viewMode === 'month'
        ? getMonthGrid(shownDate, firstDayOfWeek, events)
        : [getWeekGrid(shownDate, firstDayOfWeek, events)],
    // today: the grid marks the current day
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [viewMode, shownDate, firstDayOfWeek, events, today]
  )

  const authorize = async (request: () => Promise<unknown>) => {
    setAuthorizing(true)
    setError(null)
    try {
      await request()
      invalidateWidgetCacheType('calendar')
      if (!googleConnected) onConfigChange?.({ ...config, googleConnected: true, selectedCalendars: ['primary'] })
    } catch (err) {
      logger.error('Error connecting to Google Calendar:', err)
      setError(err)
    } finally {
      setAuthorizing(false)
    }
  }

  const handleDisconnect = async () => {
    await disconnectGoogle()
    invalidateWidgetCacheType('calendar')
    requestRef.current++
    setLoaded(null)
    setError(null)
    onConfigChange?.({ ...config, googleConnected: false, selectedCalendars: [] })
  }

  const showDate = (date: Date | null) => {
    setViewDate(date)
    setSelectedDate(null)
  }

  const step = (amount: 1 | -1) =>
    showDate(viewMode === 'month' ? addMonths(shownDate, amount) : addWeeks(shownDate, amount))

  const toggleViewMode = () => {
    if (selectedDate) setViewDate(selectedDate)
    onConfigChange?.({ ...config, viewMode: viewMode === 'month' ? 'week' : 'month' })
  }

  const issue = error ? describeAuthError(error, 'Google Calendar') : null

  if (!googleConnected) {
    return (
      <div className="empty">
        <p className="empty-title">Not connected</p>
        <p className="empty-text">See your events from Google Calendar here.</p>
        <button
          type="button"
          className="btn btn-primary btn-sm"
          onClick={() => authorize(initiateGoogleCalendarAuth)}
          disabled={authorizing}
        >
          {authorizing ? 'Connecting...' : 'Connect Google Calendar'}
        </button>
        {issue && (
          <p className="notice notice-error mt-2" role="alert">
            {issue.title}
          </p>
        )}
      </div>
    )
  }

  if (issue && (!current || issue.needsReconnect)) {
    return (
      <ServiceErrorState
        issue={issue}
        busy={authorizing}
        onPrimary={issue.needsReconnect ? () => authorize(reconnectGoogleCalendar) : loadEvents}
        onDisconnect={handleDisconnect}
      />
    )
  }

  if (!current) {
    return (
      <div className="empty">
        <p className="empty-text">Loading calendar...</p>
      </div>
    )
  }

  const days = weeks.flat()
  const focusedDate = selectedDate ?? (viewMode === 'month' ? today : null)
  const agenda = focusedDate
    ? days.filter((day) => isSameDay(day.date, focusedDate))
    : days.filter((day) => day.events.length > 0)
  const hasAgenda = viewMode === 'week' || agenda.length > 0
  const hasAgendaEvents = agenda.some((day) => day.events.length > 0)

  return (
    <>
      <WidgetActions>
        <button
          type="button"
          className="icon-btn"
          onClick={toggleViewMode}
          title={viewMode === 'month' ? 'Week view' : 'Month view'}
          aria-label={viewMode === 'month' ? 'Week view' : 'Month view'}
        >
          {viewMode === 'month' ? <CalendarRange size={13} /> : <CalendarDays size={13} />}
        </button>
        <button type="button" className="icon-btn" onClick={loadEvents} title="Refresh" aria-label="Refresh">
          <RefreshCw size={13} className={loading ? 'motion-safe:animate-spin' : ''} />
        </button>
      </WidgetActions>

      <div className="cal-head gap-2">
        <span className="cal-month min-w-0 truncate">
          {viewMode === 'month' ? formatMonthYear(shownDate) : formatWeekRange(shownDate, firstDayOfWeek)}
        </span>
        <div className="cal-nav shrink-0">
          <button type="button" className="!w-auto px-2 !text-xs" onClick={() => showDate(null)}>
            Today
          </button>
          <button type="button" onClick={() => step(-1)} aria-label={`Previous ${viewMode}`}>
            &lsaquo;
          </button>
          <button type="button" onClick={() => step(1)} aria-label={`Next ${viewMode}`}>
            &rsaquo;
          </button>
        </div>
      </div>

      <div
        className={`cal-grid ${hasAgenda ? '' : '!mb-0'}`}
        style={showWeekNumbers ? { gridTemplateColumns: '18px repeat(7, 1fr)' } : undefined}
      >
        {showWeekNumbers && (
          <span className="cal-dow" title="Week number">
            W
          </span>
        )}
        {getDayAbbreviations(firstDayOfWeek).map((name) => (
          <span key={name} className="cal-dow">
            {name}
          </span>
        ))}
        {weeks.map((week) => (
          <Fragment key={week[0].date.getTime()}>
            {showWeekNumbers && (
              <span className="cal-day muted !text-2xs">{getWeekNumber(week[0].date, firstDayOfWeek)}</span>
            )}
            {week.map((day) => {
              const isSelected = selectedDate !== null && isSameDay(day.date, selectedDate)
              const count = day.events.length
              return (
                <button
                  key={day.date.getTime()}
                  type="button"
                  className={[
                    'cal-day relative',
                    !day.isCurrentMonth && 'muted',
                    day.isToday ? 'today' : 'hover:bg-subtle',
                    isSelected && !day.isToday && 'bg-subtle font-semibold !text-ink',
                  ]
                    .filter(Boolean)
                    .join(' ')}
                  onClick={() => setSelectedDate(isSelected ? null : day.date)}
                  aria-label={`${format(day.date, 'EEEE, MMMM d')}${count ? `, ${count} ${count === 1 ? 'event' : 'events'}` : ''}`}
                  aria-current={day.isToday ? 'date' : undefined}
                  aria-pressed={isSelected}
                >
                  {format(day.date, 'd')}
                  {count > 0 && (
                    <span className="absolute bottom-[2px] left-1/2 flex -translate-x-1/2 gap-[2px]" aria-hidden="true">
                      {day.events.slice(0, MAX_DOTS).map((event) => (
                        <span
                          key={`${event.calendarId}-${event.id}`}
                          className="h-[3px] w-[3px] rounded-full"
                          style={{ background: getEventColor(event) }}
                        />
                      ))}
                    </span>
                  )}
                </button>
              )
            })}
          </Fragment>
        ))}
      </div>

      {hasAgenda && (
        <div className="cal-events">
          {agenda.map((day) => {
            const hidden = day.events.length - MAX_AGENDA_EVENTS[viewMode]
            const needsLabel = viewMode === 'week' || !isSameDay(day.date, today)
            return (
              <Fragment key={day.date.getTime()}>
                {needsLabel && <p className="meta">{format(day.date, 'EEE, MMM d')}</p>}
                {day.events.slice(0, MAX_AGENDA_EVENTS[viewMode]).map((event) => (
                  <button
                    key={`${event.calendarId}-${event.id}`}
                    type="button"
                    className="cal-event w-full rounded-chip text-left hover:bg-subtle"
                    title={event.title}
                    onClick={() => setDetailsDate(day.date)}
                  >
                    <span className="cal-event-dot" style={{ background: getEventColor(event) }} />
                    <span className="cal-event-time">{formatAgendaTime(event, day.date)}</span>{' '}
                    <span className="cal-event-name min-w-0 truncate">{event.title}</span>
                  </button>
                ))}
                {hidden > 0 && (
                  <button
                    type="button"
                    className="meta self-start hover:text-ink"
                    onClick={() => setDetailsDate(day.date)}
                  >
                    {hidden} more
                  </button>
                )}
              </Fragment>
            )
          })}
          {!hasAgendaEvents && (
            <p className="meta">{focusedDate && isSameDay(focusedDate, today) ? 'No events today' : 'No events'}</p>
          )}
        </div>
      )}

      <p className="meta mt-2.5 flex flex-wrap gap-x-2 empty:hidden">
        {issue && (
          <span className="text-danger" title={issue.raw}>
            Update failed
          </span>
        )}
        {current.failedCalendars > 0 && (
          <span className="text-danger">
            {current.failedCalendars} {current.failedCalendars === 1 ? 'calendar' : 'calendars'} not loaded
          </span>
        )}
        <UpdatedAgo fetchedAt={current.fetchedAt} />
      </p>

      {detailsDate && (
        <DayEventsModal
          date={detailsDate}
          events={getEventsForDay(events, detailsDate)}
          onClose={() => setDetailsDate(null)}
        />
      )}
    </>
  )
}
