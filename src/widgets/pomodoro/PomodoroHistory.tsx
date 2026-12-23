import { useState } from 'react'

import { addMonths, eachDayOfInterval, endOfMonth, format, isSameDay, isSameMonth, isToday, startOfMonth } from 'date-fns'
import { ChevronLeft, ChevronRight } from 'lucide-react'

import type { PomodoroDayHistory } from '../../types'
import { Dialog } from '../../components/Dialog'
import { historyDayKey } from './timer'

interface PomodoroHistoryProps {
  history: PomodoroDayHistory[]
  onClose: () => void
}

const WEEKDAYS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa']

function formatDuration(ms: number): string {
  const totalMinutes = Math.round(ms / 60_000)
  const hours = Math.floor(totalMinutes / 60)
  return hours > 0 ? `${hours}h ${totalMinutes % 60}m` : `${totalMinutes}m`
}

const countLabel = (count: number) => `${count} focus session${count === 1 ? '' : 's'}`

export function PomodoroHistory({ history, onClose }: PomodoroHistoryProps) {
  const [month, setMonth] = useState(() => startOfMonth(new Date()))
  const [selectedDate, setSelectedDate] = useState(() => new Date())

  const getFocusSessions = (date: Date) => {
    const key = historyDayKey(date)
    return history.find((day) => day.date === key)?.sessions.filter(({ type }) => type === 'focus') ?? []
  }

  const sessions = getFocusSessions(selectedDate)
  const completed = sessions.filter(({ wasCompleted }) => wasCompleted)
  const focusTime = completed.reduce((total, { duration }) => total + duration, 0)
  const stats = [
    { label: 'Focus time', value: formatDuration(focusTime) },
    { label: 'Completed', value: completed.length },
    { label: 'Average', value: formatDuration(completed.length > 0 ? focusTime / completed.length : 0) },
  ]

  return (
    <Dialog title="Focus history" onClose={onClose} width={360}>
      <div className="cal-head">
        <span className="cal-month">{format(month, 'MMMM yyyy')}</span>
        <div className="cal-nav">
          <button type="button" aria-label="Previous month" onClick={() => setMonth(addMonths(month, -1))}>
            <ChevronLeft size={12} />
          </button>
          <button
            type="button"
            aria-label="Next month"
            className="disabled:cursor-not-allowed disabled:opacity-45"
            disabled={isSameMonth(month, new Date())}
            onClick={() => setMonth(addMonths(month, 1))}
          >
            <ChevronRight size={12} />
          </button>
        </div>
      </div>

      <div className="cal-grid">
        {WEEKDAYS.map((weekday) => (
          <div key={weekday} className="cal-dow">
            {weekday}
          </div>
        ))}
        {eachDayOfInterval({ start: month, end: endOfMonth(month) }).map((day, index) => {
          const count = getFocusSessions(day).filter(({ wasCompleted }) => wasCompleted).length
          const isSelected = isSameDay(day, selectedDate)
          const dots = count >= 5 ? 3 : count >= 3 ? 2 : count >= 1 ? 1 : 0
          return (
            <button
              key={day.getTime()}
              type="button"
              className={`cal-day !h-8 flex-col gap-0.5 hover:bg-subtle ${isToday(day) ? 'today' : ''} ${
                isSelected ? 'ring-1 ring-inset ring-ink-secondary' : ''
              }`}
              style={index === 0 ? { gridColumnStart: day.getDay() + 1 } : undefined}
              aria-label={`${format(day, 'MMMM d')}, ${countLabel(count)}`}
              aria-pressed={isSelected}
              onClick={() => setSelectedDate(day)}
            >
              {format(day, 'd')}
              <span className="flex h-1 gap-0.5">
                {Array.from({ length: dots }, (_, dot) => (
                  <span key={dot} className="h-1 w-1 rounded-full bg-accent" />
                ))}
              </span>
            </button>
          )
        })}
      </div>

      <div className="divider pt-3">
        <h3 className="text-sm font-medium">{format(selectedDate, 'MMMM d, yyyy')}</h3>
        {sessions.length === 0 ? (
          <p className="mt-1 text-xs text-ink-secondary">No focus sessions on this day</p>
        ) : (
          <>
            <dl className="mt-2 grid grid-cols-3 gap-2">
              {stats.map(({ label, value }) => (
                <div key={label} className="forecast-day flex-col !items-start">
                  <dt className="text-ink-secondary">{label}</dt>
                  <dd className="tabular font-semibold">{value}</dd>
                </div>
              ))}
            </dl>
            <ul className="mt-3 flex flex-col gap-1.5 text-xs">
              {sessions.map(({ id, startedAt, completedAt, duration, wasCompleted }) => (
                <li key={id} className="tabular flex gap-3">
                  <span className="flex-1">
                    {format(new Date(startedAt), 'h:mm')} to {format(new Date(completedAt), 'h:mm a')}
                  </span>
                  <span className="text-ink-secondary">{wasCompleted ? 'Completed' : 'Skipped'}</span>
                  <span className="w-12 text-right font-medium">{formatDuration(duration)}</span>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </Dialog>
  )
}
