import { useEffect, useMemo, useState } from 'react'

import { History, Pause, Play, RotateCcw, SkipForward, Volume2, VolumeX } from 'lucide-react'

import type { PomodoroDayHistory, PomodoroWidgetConfig } from '../types'
import { WidgetActions, WidgetSubtitle } from '../components/WidgetSlots'
import { onStorageChanged, pomodoroHistoryStorage, widgetAuxKeys } from '../services/storage'
import { createWidgetConfig } from '../utils/defaults'
import { PomodoroHistory } from './pomodoro/PomodoroHistory'
import { getRemaining, historyDayKey, initialTimer, parseHistory, timerStorageKey, updateTimer } from './pomodoro/timer'
import type { TimerAction, TimerState } from './pomodoro/timer'

interface PomodoroWidgetProps {
  widgetId: string
  config: PomodoroWidgetConfig
  onConfigChange: (config: PomodoroWidgetConfig) => void
}

const TICK_MS = 250
const SESSION_LABELS = { focus: 'Focus', shortBreak: 'Short break', longBreak: 'Long break' }

function formatTime(ms: number): string {
  const totalSeconds = Math.ceil(ms / 1000)
  const pad = (value: number) => String(value).padStart(2, '0')
  return `${pad(Math.floor(totalSeconds / 60))}:${pad(totalSeconds % 60)}`
}

function playChime(): void {
  const audio = new AudioContext()
  const notes = [659, 880]
  notes.forEach((frequency, index) => {
    const startAt = audio.currentTime + index * 0.25
    const tone = audio.createOscillator()
    const volume = audio.createGain()
    tone.frequency.value = frequency
    volume.gain.setValueAtTime(0.2, startAt)
    volume.gain.exponentialRampToValueAtTime(0.001, startAt + 0.8)
    tone.connect(volume).connect(audio.destination)
    tone.start(startAt)
    tone.stop(startAt + 0.8)
    if (index === notes.length - 1) tone.onended = () => void audio.close()
  })
}

export function PomodoroWidget({ widgetId, config, onConfigChange }: PomodoroWidgetProps) {
  const settings = useMemo(
    () => ({ ...(createWidgetConfig('pomodoro') as PomodoroWidgetConfig), ...config }),
    [config]
  )
  const [timer, setTimer] = useState<TimerState>(initialTimer)
  const [history, setHistory] = useState<PomodoroDayHistory[]>([])
  const [now, setNow] = useState(Date.now)
  const [showHistory, setShowHistory] = useState(false)

  useEffect(() => {
    void updateTimer(widgetId, settings).then(({ state }) => setTimer(state))
  }, [widgetId, settings])

  useEffect(() => {
    const timerKey = timerStorageKey(widgetId)
    const historyKey = widgetAuxKeys.pomodoroHistory(widgetId)
    void pomodoroHistoryStorage.get(widgetId).then(({ data }) => setHistory(parseHistory(data)))

    return onStorageChanged((changes) => {
      if (changes[timerKey]?.newValue) {
        setNow(Date.now())
        setTimer(changes[timerKey].newValue as TimerState)
      }
      if (changes[historyKey]) setHistory(parseHistory(changes[historyKey].newValue))
    })
  }, [widgetId])

  const { endTime } = timer
  useEffect(() => {
    if (endTime === null) return
    const interval = setInterval(async () => {
      setNow(Date.now())
      if (Date.now() < endTime) return
      const { hasFinished } = await updateTimer(widgetId, settings)
      if (hasFinished && settings.soundEnabled) playChime()
    }, TICK_MS)
    return () => clearInterval(interval)
  }, [endTime, widgetId, settings])

  const run = (action: TimerAction) => void updateTimer(widgetId, settings, action)

  const isRunning = endTime !== null
  const cycleLength = settings.sessionsUntilLongBreak
  const cycleCount = timer.sessionType === 'longBreak' ? cycleLength : timer.completedSessions % cycleLength
  const today = historyDayKey(new Date(now))
  const todayCount =
    history
      .find(({ date }) => date === today)
      ?.sessions.filter(({ type, wasCompleted }) => type === 'focus' && wasCompleted).length ?? 0
  const soundLabel = settings.soundEnabled ? 'Turn sound off' : 'Turn sound on'

  return (
    <div className="pomo-body">
      <WidgetSubtitle>{SESSION_LABELS[timer.sessionType]}</WidgetSubtitle>
      <WidgetActions>
        <button type="button" className="icon-btn" title="Skip" aria-label="Skip session" onClick={() => run('skip')}>
          <SkipForward size={14} />
        </button>
        <button
          type="button"
          className="icon-btn"
          title={soundLabel}
          aria-label={soundLabel}
          onClick={() => onConfigChange({ ...settings, soundEnabled: !settings.soundEnabled })}
        >
          {settings.soundEnabled ? <Volume2 size={14} /> : <VolumeX size={14} />}
        </button>
        <button
          type="button"
          className="icon-btn"
          title="History"
          aria-label="Focus history"
          onClick={() => setShowHistory(true)}
        >
          <History size={14} />
        </button>
      </WidgetActions>

      <div className="pomo-time" role="timer">
        {formatTime(getRemaining(timer, settings, now))}
      </div>
      <div className="pomo-controls">
        <button
          type="button"
          className={`pomo-btn ${isRunning ? 'is-running' : ''}`}
          onClick={() => run(isRunning ? 'pause' : 'start')}
        >
          {isRunning ? <Pause size={12} fill="currentColor" /> : <Play size={12} fill="currentColor" />}
          {isRunning ? 'Pause' : 'Start'}
        </button>
        <button type="button" className="pomo-btn" onClick={() => run('reset')}>
          <RotateCcw size={12} />
          Reset
        </button>
      </div>
      <p className="meta">
        {cycleCount} of {cycleLength} sessions
        {todayCount > 0 && ` · ${todayCount} today`}
      </p>

      {showHistory && <PomodoroHistory history={history} onClose={() => setShowHistory(false)} />}
    </div>
  )
}
