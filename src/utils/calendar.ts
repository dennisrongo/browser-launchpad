import {
  addDays,
  eachDayOfInterval,
  endOfMonth,
  endOfWeek,
  format,
  getWeek,
  isSameDay,
  isSameMonth,
  isToday,
  parseISO,
  startOfDay,
  startOfMonth,
  startOfWeek,
} from 'date-fns'

import type { CalendarEvent, CalendarWidgetConfig } from '../types'

type FirstDayOfWeek = CalendarWidgetConfig['firstDayOfWeek']

export interface CalendarDay {
  date: Date
  isCurrentMonth: boolean
  isToday: boolean
  events: CalendarEvent[]
}

export function getMonthGrid(date: Date, weekStartsOn: FirstDayOfWeek, events: CalendarEvent[]): CalendarDay[][] {
  const days = eachDayOfInterval({
    start: startOfWeek(startOfMonth(date), { weekStartsOn }),
    end: endOfWeek(endOfMonth(date), { weekStartsOn }),
  }).map((day) => ({
    date: day,
    isCurrentMonth: isSameMonth(day, date),
    isToday: isToday(day),
    events: getEventsForDay(events, day),
  }))

  const weeks: CalendarDay[][] = []
  for (let i = 0; i < days.length; i += 7) weeks.push(days.slice(i, i + 7))
  return weeks
}

export function getWeekGrid(date: Date, weekStartsOn: FirstDayOfWeek, events: CalendarEvent[]): CalendarDay[] {
  return eachDayOfInterval({
    start: startOfWeek(date, { weekStartsOn }),
    end: endOfWeek(date, { weekStartsOn }),
  }).map((day) => ({
    date: day,
    isCurrentMonth: true,
    isToday: isToday(day),
    events: getEventsForDay(events, day),
  }))
}

/** Events that touch the day, all-day events first. An event's end is exclusive. */
export function getEventsForDay(events: CalendarEvent[], day: Date): CalendarEvent[] {
  const dayStart = startOfDay(day)
  const nextDay = addDays(dayStart, 1)

  return events
    .filter((event) => {
      const start = parseISO(event.start)
      return start < nextDay && (start >= dayStart || parseISO(event.end) > dayStart)
    })
    .sort(
      (a, b) => Number(b.allDay) - Number(a.allDay) || parseISO(a.start).getTime() - parseISO(b.start).getTime()
    )
}

export function formatMonthYear(date: Date): string {
  return format(date, 'MMMM yyyy')
}

export function formatWeekRange(date: Date, weekStartsOn: FirstDayOfWeek): string {
  const weekStart = startOfWeek(date, { weekStartsOn })
  const weekEnd = endOfWeek(date, { weekStartsOn })
  return `${format(weekStart, 'MMM d')} - ${format(weekEnd, 'MMM d, yyyy')}`
}

const formatTime = (date: Date) => date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })

/** The short time in front of an event in the agenda of one day. */
export function formatAgendaTime(event: CalendarEvent, day: Date): string {
  if (event.allDay) return 'All day'
  const start = parseISO(event.start)
  const end = parseISO(event.end)
  if (isSameDay(start, day)) return formatTime(start)
  return isSameDay(end, day) ? `-${formatTime(end)}` : 'All day'
}

export function formatEventTime(event: CalendarEvent): string {
  const start = parseISO(event.start)
  const end = parseISO(event.end)

  if (event.allDay) {
    const lastDay = addDays(end, -1)
    return lastDay > start ? `All day, ${format(start, 'MMM d')} - ${format(lastDay, 'MMM d')}` : 'All day'
  }
  return isSameDay(start, end)
    ? `${formatTime(start)} - ${formatTime(end)}`
    : `${format(start, 'MMM d')}, ${formatTime(start)} - ${format(end, 'MMM d')}, ${formatTime(end)}`
}

/** ISO 8601 numbers for weeks from Monday, otherwise week 1 is the week with January 1. */
export function getWeekNumber(date: Date, weekStartsOn: FirstDayOfWeek): number {
  return getWeek(date, { weekStartsOn, firstWeekContainsDate: weekStartsOn === 1 ? 4 : 1 })
}

export function getDayAbbreviations(firstDayOfWeek: FirstDayOfWeek): string[] {
  const days = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa']
  return [...days.slice(firstDayOfWeek), ...days.slice(0, firstDayOfWeek)]
}

/** The colors a user can give an event in Google Calendar. */
const EVENT_COLORS: Record<string, string> = {
  '1': '#7986cb',
  '2': '#33b679',
  '3': '#8e24aa',
  '4': '#e67c73',
  '5': '#f6c026',
  '6': '#f5511d',
  '7': '#039be5',
  '8': '#616161',
  '9': '#3f51b5',
  '10': '#0b8043',
  '11': '#d60000',
}

export function getEventColor(event: CalendarEvent): string {
  return EVENT_COLORS[event.colorId ?? ''] ?? 'var(--accent)'
}
