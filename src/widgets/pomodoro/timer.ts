import { format, subDays } from 'date-fns'

import type { PomodoroDayHistory, PomodoroSession, PomodoroWidgetConfig, VersionedBlob } from '../../types'
import { getFromStorage, pomodoroHistoryStorage, removeFromStorage, setToStorage, widgetAuxKeys } from '../../services/storage'
import { makeVersionedBlob, toVersionedBlob } from '../../utils/versionedBlob'

type SessionType = PomodoroSession['type']
export type TimerAction = 'start' | 'pause' | 'reset' | 'skip'

/** Running while endTime is set, paused when only sessionStartTime is set, otherwise not started. */
export interface TimerState {
  sessionType: SessionType
  completedSessions: number
  remaining: number
  endTime: number | null
  sessionStartTime: number | null
  plannedDuration?: number
}

interface TimerStep {
  state: TimerState
  sessions: PomodoroSession[]
}

const LEGACY_TIMER_KEY = 'pomodoro_timer_state'
const TIMER_LOCK = 'pomodoro-timer'
const HISTORY_RETENTION_DAYS = 30

export const initialTimer: TimerState = {
  sessionType: 'focus',
  completedSessions: 0,
  remaining: 0,
  endTime: null,
  sessionStartTime: null,
}

export const timerStorageKey = (widgetId: string) => `pomodoro-timer-${widgetId}`

export const historyDayKey = (date: Date) => format(date, 'yyyy-MM-dd')

export const parseHistory = (stored: unknown): PomodoroDayHistory[] =>
  toVersionedBlob<PomodoroDayHistory[] | null>(stored, '').data ?? []

const getDuration = (type: SessionType, config: PomodoroWidgetConfig): number =>
  60_000 *
  { focus: config.focusDuration, shortBreak: config.shortBreakDuration, longBreak: config.longBreakDuration }[type]

const getPlannedDuration = (state: TimerState, config: PomodoroWidgetConfig): number =>
  state.plannedDuration ?? getDuration(state.sessionType, config)

export function getRemaining(state: TimerState, config: PomodoroWidgetConfig, now: number): number {
  if (state.endTime !== null) return Math.max(0, state.endTime - now)
  return state.sessionStartTime === null ? getDuration(state.sessionType, config) : state.remaining
}

function start(state: TimerState, config: PomodoroWidgetConfig, now: number): TimerState {
  return {
    ...state,
    endTime: now + getRemaining(state, config, now),
    sessionStartTime: state.sessionStartTime ?? now,
    plannedDuration: getPlannedDuration(state, config),
  }
}

function endSession(step: TimerStep, config: PomodoroWidgetConfig, endedAt: number, wasCompleted: boolean): TimerStep {
  const { state } = step
  const isFocus = state.sessionType === 'focus'
  const completedSessions = state.completedSessions + (isFocus && wasCompleted ? 1 : 0)
  const isLongBreakDue = wasCompleted && completedSessions % config.sessionsUntilLongBreak === 0
  const next: TimerState = {
    ...initialTimer,
    completedSessions,
    sessionType: isFocus ? (isLongBreakDue ? 'longBreak' : 'shortBreak') : 'focus',
  }
  const plannedDuration = getPlannedDuration(state, config)

  return {
    state: isFocus && wasCompleted && config.autoStartBreaks ? start(next, config, endedAt) : next,
    sessions:
      state.sessionStartTime === null
        ? step.sessions
        : [
            ...step.sessions,
            {
              id: crypto.randomUUID(),
              type: state.sessionType,
              startedAt: new Date(state.sessionStartTime).toISOString(),
              completedAt: new Date(endedAt).toISOString(),
              duration: plannedDuration - getRemaining(state, config, endedAt),
              plannedDuration,
              wasCompleted,
            },
          ],
  }
}

function applyAction(step: TimerStep, action: TimerAction, config: PomodoroWidgetConfig, now: number): TimerStep {
  const { state, sessions } = step
  switch (action) {
    case 'start':
      return state.endTime === null ? { state: start(state, config, now), sessions } : step
    case 'pause':
      return state.endTime === null
        ? step
        : { state: { ...state, remaining: getRemaining(state, config, now), endTime: null }, sessions }
    case 'reset':
      return {
        state: { ...initialTimer, sessionType: state.sessionType, completedSessions: state.completedSessions },
        sessions,
      }
    case 'skip':
      return endSession(step, config, now, false)
  }
}

async function readTimer(widgetId: string): Promise<TimerState> {
  const key = timerStorageKey(widgetId)
  const { data } = await getFromStorage<Record<string, TimerState | undefined>>([key, LEGACY_TIMER_KEY])
  if (data?.[key]) return data[key]

  // Every widget used to share one key. The first widget to load takes it over.
  const legacy = data?.[LEGACY_TIMER_KEY]
  if (!legacy) return initialTimer
  await setToStorage({ [key]: legacy })
  await removeFromStorage(LEGACY_TIMER_KEY)
  return legacy
}

async function addToHistory(widgetId: string, sessions: PomodoroSession[]): Promise<VersionedBlob> {
  const { data } = await pomodoroHistoryStorage.get(widgetId)
  const oldestDay = historyDayKey(subDays(new Date(), HISTORY_RETENTION_DAYS))
  const days = new Map(parseHistory(data).map((day) => [day.date, day.sessions]))
  for (const session of sessions) {
    const date = historyDayKey(new Date(session.startedAt))
    days.set(date, [...(days.get(date) ?? []), session])
  }
  return makeVersionedBlob(
    [...days]
      .filter(([date]) => date >= oldestDay)
      .sort(([a], [b]) => b.localeCompare(a))
      .map(([date, daySessions]) => ({ date, sessions: daySessions }))
  )
}

/**
 * Ends every session whose time is up, then applies the action. Runs under a
 * lock, so with several tabs open a finished session is recorded only once.
 */
export async function updateTimer(
  widgetId: string,
  config: PomodoroWidgetConfig,
  action?: TimerAction
): Promise<{ state: TimerState; hasFinished: boolean }> {
  const now = Date.now()
  return navigator.locks.request(TIMER_LOCK, async () => {
    const stored = await readTimer(widgetId)

    let step: TimerStep = { state: stored, sessions: [] }
    while (step.state.endTime !== null && step.state.endTime <= now) {
      step = endSession(step, config, step.state.endTime, true)
    }
    const hasFinished = step.sessions.length > 0
    if (action) step = applyAction(step, action, config, now)

    if (step.state !== stored) {
      await setToStorage({
        [timerStorageKey(widgetId)]: step.state,
        ...(step.sessions.length > 0 && {
          [widgetAuxKeys.pomodoroHistory(widgetId)]: await addToHistory(widgetId, step.sessions),
        }),
      })
    }
    return { state: step.state, hasFinished }
  })
}
