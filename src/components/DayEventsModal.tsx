import { format } from 'date-fns'

import type { CalendarEvent } from '../types'
import { Dialog } from './Dialog'
import { formatEventTime, getEventColor } from '../utils/calendar'

interface DayEventsModalProps {
  date: Date
  events: CalendarEvent[]
  onClose: () => void
}

export function DayEventsModal({ date, events, onClose }: DayEventsModalProps) {
  return (
    <Dialog title={format(date, 'EEEE, MMMM d, yyyy')} onClose={onClose}>
      {events.length === 0 ? (
        <p className="text-sm text-ink-secondary">No events</p>
      ) : (
        <ul className="flex flex-col">
          {events.map((event) => (
            <li
              key={`${event.calendarId}-${event.id}`}
              className="flex items-start gap-2.5 border-t border-line py-2.5 first:border-t-0 first:pt-0 last:pb-0"
            >
              <span className="cal-event-dot mt-[6px]" style={{ background: getEventColor(event) }} />
              <div className="min-w-0">
                <p className="break-words text-sm font-medium text-ink">{event.title}</p>
                <p className="meta">{formatEventTime(event)}</p>
              </div>
            </li>
          ))}
        </ul>
      )}
    </Dialog>
  )
}
