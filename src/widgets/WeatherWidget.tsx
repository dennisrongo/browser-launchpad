import { useCallback, useEffect, useRef, useState } from 'react'

import { RefreshCw } from 'lucide-react'

import type { WeatherDetailKey, WeatherWidgetConfig } from '../types'
import { WidgetActions, WidgetSubtitle } from '../components/WidgetSlots'
import { readWidgetCache, widgetCacheKey, writeWidgetCache } from '../services/widgetCache'
import { logger } from '../utils/logger'
import {
  fetchWeather,
  formatClockTime,
  formatForecastDay,
  resolveWeatherDetails,
  WEATHER_DETAIL_OPTIONS,
} from '../utils/weather'
import type { WeatherData } from '../utils/weather'

interface WeatherWidgetProps {
  widgetId: string
  config: WeatherWidgetConfig
  onConfigure: () => void
}

interface Reading {
  data: WeatherData
  fetchedAt: number
}

interface Result {
  key: string
  reading: Reading | null
  error: string | null
}

const REFRESH_MS = 10 * 60 * 1000
// Below 25%, below 50%, below 75% and higher. Spelled out so Tailwind keeps the classes.
const RAIN_TONES = ['tone-1', 'tone-2', 'tone-3', 'tone-4']

function getDetailValue(key: WeatherDetailKey, data: WeatherData): string | undefined {
  const withUnit = (value: number | undefined, unit: string) => (value === undefined ? undefined : `${value}${unit}`)

  switch (key) {
    case 'feelsLike':
      return withUnit(data.feelsLike, '°')
    case 'humidity':
      return withUnit(data.humidity, '%')
    case 'wind':
      return withUnit(data.windSpeed, ` ${data.windUnit}`)
    case 'precipitation':
      return withUnit(data.precipitationChance, '%')
    case 'uvIndex':
      return withUnit(data.uvIndex, '')
    case 'sunrise':
      return data.sunrise && formatClockTime(data.sunrise)
    case 'sunset':
      return data.sunset && formatClockTime(data.sunset)
    case 'highLow':
      return undefined // part of the condition line
  }
}

function RainMatrix({ hours }: { hours: WeatherData['hourlyRain'] }) {
  if (hours.length === 0) return null
  const peak = hours.reduce((highest, hour) => (hour.chance > highest.chance ? hour : highest))
  const summary =
    peak.chance === 0
      ? `No rain expected in the next ${hours.length} hours`
      : `Chance of rain, next ${hours.length} hours: up to ${peak.chance}% at ${formatClockTime(peak.time)}`

  return (
    <div className="weather-matrix shrink-0" role="img" aria-label={summary} title={summary}>
      {hours.map(({ time, chance }) => (
        <span
          key={time}
          className={`w-tile ${RAIN_TONES[Math.min(3, Math.floor(chance / 25))]}`}
          title={`${formatClockTime(time)}: ${chance}% chance of rain`}
        />
      ))}
    </div>
  )
}

export function WeatherWidget({ widgetId, config, onConfigure }: WeatherWidgetProps) {
  const city = config.city?.trim() ?? ''
  const units = config.units || 'celsius'
  const forecastDays = config.forecastDays ?? 0
  const cacheKey = widgetCacheKey('weather', widgetId, city.toLowerCase(), units, forecastDays)
  const latestKeyRef = useRef(cacheKey)
  latestKeyRef.current = cacheKey

  const [result, setResult] = useState<Result | null>(null)
  const [refreshing, setRefreshing] = useState(false)
  // A result for another city or unit is never shown, not even for one frame.
  const { reading, error } =
    result?.key === cacheKey ? result : { reading: readWidgetCache<WeatherData>(cacheKey), error: null }

  const load = useCallback(async () => {
    if (!city) return
    setRefreshing(true)
    let next: Pick<Result, 'error'> & { reading?: Reading }
    try {
      const data = await fetchWeather(city, units, forecastDays)
      next = { reading: { data, fetchedAt: writeWidgetCache('weather', widgetId, cacheKey, data) }, error: null }
    } catch (err) {
      logger.error('Failed to fetch weather:', err)
      next = { error: err instanceof Error ? err.message : 'Failed to fetch weather data' }
    }
    if (latestKeyRef.current !== cacheKey) return
    setResult((previous) => ({
      key: cacheKey,
      reading: next.reading ?? (previous?.key === cacheKey ? previous.reading : readWidgetCache<WeatherData>(cacheKey)),
      error: next.error,
    }))
    setRefreshing(false)
  }, [cacheKey, city, forecastDays, units, widgetId])

  useEffect(() => {
    const hit = readWidgetCache<WeatherData>(cacheKey)
    setResult({ key: cacheKey, reading: hit, error: null })
    setRefreshing(false)
    if (!hit?.fresh) void load()

    const refreshIfVisible = () => {
      if (document.visibilityState === 'visible' && !readWidgetCache(cacheKey)?.fresh) void load()
    }
    const interval = setInterval(refreshIfVisible, REFRESH_MS)
    document.addEventListener('visibilitychange', refreshIfVisible)
    return () => {
      clearInterval(interval)
      document.removeEventListener('visibilitychange', refreshIfVisible)
    }
  }, [cacheKey, load])

  if (!city) {
    return (
      <div className="empty">
        <p className="empty-title">No city yet</p>
        <p className="empty-text">Pick a city to see its weather</p>
        <button type="button" className="btn btn-ghost btn-sm" onClick={onConfigure}>
          Configure city
        </button>
      </div>
    )
  }

  if (!reading && error && !refreshing) {
    return (
      <div className="empty" role="alert">
        <p className="empty-title">No weather for {city}</p>
        <p className="empty-text">{error}</p>
        <div className="flex gap-1.5">
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => void load()}>
            Retry
          </button>
          <button type="button" className="btn btn-plain btn-sm" onClick={onConfigure}>
            Change city
          </button>
        </div>
      </div>
    )
  }

  if (!reading) {
    return (
      <div role="status">
        <div className="skeleton h-[34px] w-16" />
        <p className="weather-cond">Loading weather...</p>
      </div>
    )
  }

  const { data, fetchedAt } = reading
  const shown = resolveWeatherDetails(config)
  const details = WEATHER_DETAIL_OPTIONS.filter(({ key }) => shown[key]).flatMap(({ key, label }) => {
    const value = getDetailValue(key, data)
    return value === undefined ? [] : [{ key, label, value }]
  })
  const updatedAt = new Date(fetchedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })

  return (
    <>
      <WidgetSubtitle>{data.location}</WidgetSubtitle>
      <WidgetActions>
        <button
          type="button"
          className="icon-btn"
          title="Refresh"
          aria-label="Refresh weather"
          disabled={refreshing}
          onClick={() => void load()}
        >
          <RefreshCw size={13} className={refreshing ? 'animate-spin' : ''} />
        </button>
      </WidgetActions>

      <div className="weather-top">
        <div className="min-w-0">
          <div className="weather-temp" title={`${data.temperature}°${units === 'celsius' ? 'C' : 'F'}`}>
            <span>{data.temperature}</span>°
          </div>
          <div className="weather-cond">
            <span className="inline-block first-letter:uppercase">{data.condition}</span>
            {shown.highLow && data.high !== undefined && data.low !== undefined && ` · H ${data.high}° L ${data.low}°`}
          </div>
        </div>
        <RainMatrix hours={data.hourlyRain} />
      </div>

      {data.forecast.length > 0 && (
        <div
          className="weather-forecast mb-3"
          style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(68px, 1fr))' }}
        >
          {data.forecast.map(({ date, condition, high, low, precipitationChance }) => {
            const summary = [
              condition,
              low !== undefined && `low ${low}°`,
              precipitationChance !== undefined && `${precipitationChance}% chance of rain`,
            ]
              .filter(Boolean)
              .join(', ')
            return (
              <div key={date} className="forecast-day" title={`${formatForecastDay(date)}: ${summary}`}>
                <span>{formatForecastDay(date)}</span>
                <span className="sr-only">{summary}, high</span>
                <span>{high ?? '--'}°</span>
              </div>
            )
          })}
        </div>
      )}

      <div className="meta flex flex-wrap gap-x-3 gap-y-1">
        {details.map(({ key, label, value }) => (
          <span key={key}>
            {label} <span className="text-ink-secondary">{value}</span>
          </span>
        ))}
        {error ? (
          <span className="text-danger" title={error}>
            Update failed, showing {updatedAt}
          </span>
        ) : (
          <span>Updated {updatedAt}</span>
        )}
      </div>
    </>
  )
}
