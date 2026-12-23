import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'

import type { ClockWidgetConfig } from '../types'

interface ClockWidgetProps {
  config: ClockWidgetConfig
}

const DIAL_SCALE = { small: 0.75, medium: 0.875, large: 1, xlarge: 1.25 }
const TEXT_SIZE = { small: 24, medium: 32, large: 40, xlarge: 52 }
const FONT_CLASS = {
  modern: 'font-medium',
  classic: 'font-serif font-medium',
  digital: 'font-mono font-medium',
  elegant: 'font-light',
}

const DIAL_SIZE = 122
const DIAL_DIGITS_SIZE = 28

// No single English locale knows every abbreviation (EST, CEST, AEST, IST).
const ABBREVIATION_LOCALES = ['en-US', 'en-GB', 'en-AU', 'en-IN']

const localTimeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone

function isTimeZone(timeZone: string): boolean {
  try {
    return Boolean(timeZone && new Intl.DateTimeFormat('en-US', { timeZone }))
  } catch {
    return false
  }
}

function getPart(date: Date, type: Intl.DateTimeFormatPartTypes, options: Intl.DateTimeFormatOptions, locale = 'en-US') {
  return new Intl.DateTimeFormat(locale, options).formatToParts(date).find((part) => part.type === type)?.value ?? ''
}

function getTime(date: Date, timeZone: string, hour12: boolean) {
  const options: Intl.DateTimeFormatOptions = {
    timeZone,
    hourCycle: hour12 ? 'h12' : 'h23',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }
  return {
    hour: getPart(date, 'hour', options),
    minute: getPart(date, 'minute', options),
    second: getPart(date, 'second', options),
    dayPeriod: getPart(date, 'dayPeriod', options),
  }
}

function getOffsetMinutes(date: Date, timeZone: string): number {
  const [, sign, hours, minutes = '0'] =
    getPart(date, 'timeZoneName', { timeZone, timeZoneName: 'shortOffset' }).match(/([+-])(\d+)(?::(\d+))?/) ?? []
  return hours ? Number(`${sign}1`) * (Number(hours) * 60 + Number(minutes)) : 0
}

function formatOffset(minutes: number): string {
  const hours = Math.floor(Math.abs(minutes) / 60)
  const rest = Math.abs(minutes) % 60
  return `${hours}${rest ? `:${String(rest).padStart(2, '0')}` : ''}`
}

function getZoneLine(date: Date, timeZone: string): string {
  const abbreviation = ABBREVIATION_LOCALES.map((locale) =>
    getPart(date, 'timeZoneName', { timeZone, timeZoneName: 'short' }, locale)
  ).find((name) => name && !/^(UTC|GMT[+-])/.test(name))
  const offset = getOffsetMinutes(date, timeZone)
  const utcOffset = `UTC${offset < 0 ? '-' : '+'}${formatOffset(offset)}`
  return abbreviation ? `${abbreviation} · ${utcOffset}` : utcOffset
}

function getDifference(date: Date, timeZone: string): string | null {
  const minutes = getOffsetMinutes(date, timeZone) - getOffsetMinutes(date, localTimeZone())
  return minutes === 0 ? null : `${formatOffset(minutes)} h ${minutes > 0 ? 'ahead' : 'behind'}`
}

function useNow(): Date {
  const [now, setNow] = useState(() => new Date())

  useEffect(() => {
    let timeout: number
    const tick = () => {
      setNow(new Date())
      timeout = window.setTimeout(tick, 1000 - (Date.now() % 1000))
    }
    tick()
    return () => window.clearTimeout(timeout)
  }, [])

  return now
}

function Dial({ scale, children }: { scale: number; children?: ReactNode }) {
  return (
    <svg className="clock-ring-svg" viewBox="0 0 120 120" aria-hidden="true">
      {Array.from({ length: 60 }, (_, index) => {
        const isMajor = index % 5 === 0
        return (
          <line
            key={index}
            x1="60"
            y1={isMajor ? 10 : 7}
            x2="60"
            y2="3"
            stroke={isMajor ? 'var(--ink-active)' : 'var(--ink-faint)'}
            strokeWidth={(isMajor ? 1.6 : 1) / scale}
            strokeLinecap="round"
            transform={`rotate(${index * 6} 60 60)`}
          />
        )
      })}
      {children}
    </svg>
  )
}

function Hand({ angle, length, width, color }: { angle: number; length: number; width: number; color: string }) {
  return (
    <line
      x1="60"
      y1="60"
      x2="60"
      y2={60 - length}
      stroke={color}
      strokeWidth={width}
      strokeLinecap="round"
      transform={`rotate(${angle} 60 60)`}
    />
  )
}

export function ClockWidget({ config }: ClockWidgetProps) {
  const now = useNow()

  const hasTimeZone = isTimeZone(config.timezone)
  const timeZone = hasTimeZone ? config.timezone : localTimeZone()
  const city = hasTimeZone ? timeZone.split('/').pop()?.replace(/_/g, ' ') : 'Local time'
  const zoneLine = getZoneLine(now, timeZone)

  const { hour, minute, second, dayPeriod } = getTime(now, timeZone, config.format12Hour !== false)
  const fontClass = FONT_CLASS[config.fontStyle ?? 'modern']
  const fontSize = config.fontSize ?? 'large'
  const spokenTime = `${hour}:${minute}${dayPeriod && ` ${dayPeriod}`}`

  if ((config.variant ?? 'text') === 'text') {
    return (
      <div className="flex flex-1 flex-col justify-center" style={{ containerType: 'inline-size' }}>
        <div
          className={`tabular whitespace-nowrap leading-none tracking-tight ${fontClass}`}
          style={{ fontSize: `min(${TEXT_SIZE[fontSize]}px, 14cqi)` }}
        >
          {hour}:{minute}
          {config.showSeconds && `:${second}`}
          {dayPeriod && <span className="text-md font-medium tracking-normal text-ink-faint"> {dayPeriod}</span>}
        </div>
        <div className="clock-tz mt-2">
          {city} · {zoneLine}
        </div>
      </div>
    )
  }

  const scale = DIAL_SCALE[fontSize]
  const minutes = Number(minute) + Number(second) / 60
  const hours = Number(hour) + minutes / 60
  const difference = getDifference(now, timeZone)
  const date = new Intl.DateTimeFormat('en-US', { timeZone, weekday: 'long', month: 'long', day: 'numeric' }).format(now)

  return (
    <div className="clock-body flex-wrap">
      <div className="clock-ring-wrap" style={{ width: DIAL_SIZE * scale, height: DIAL_SIZE * scale }}>
        {config.variant === 'face' ? (
          <div role="img" aria-label={spokenTime} title={spokenTime} className="absolute inset-0">
            <Dial scale={scale}>
              <Hand angle={hours * 30} length={26} width={3} color="var(--ink-active)" />
              <Hand angle={minutes * 6} length={40} width={2} color="var(--ink-active)" />
              {config.showSeconds && (
                <Hand angle={Number(second) * 6} length={44} width={1} color="var(--ink-secondary)" />
              )}
              <circle cx="60" cy="60" r="2.5" fill="var(--ink-active)" />
            </Dial>
          </div>
        ) : (
          <>
            <Dial scale={scale} />
            <div className="clock-digital">
              <span className={`clock-hm ${fontClass}`} style={{ fontSize: DIAL_DIGITS_SIZE * scale }}>
                {dayPeriod ? Number(hour) : hour}:{minute}
              </span>
              <span className="clock-sec">
                {config.showSeconds && (
                  <>
                    <span className="sr-only">:</span>
                    {second}
                  </>
                )}
                {dayPeriod && ` ${dayPeriod}`}
              </span>
            </div>
          </>
        )}
      </div>
      <div className="clock-meta min-w-0 basis-[150px]">
        <div className="clock-city truncate">{city}</div>
        <div className="clock-tz">{zoneLine}</div>
        <div className="clock-pills flex-wrap">
          <span className="mini-pill">{date}</span>
          {difference && <span className="mini-pill">{difference}</span>}
        </div>
      </div>
    </div>
  )
}
