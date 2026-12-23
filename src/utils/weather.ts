import type { WeatherDetailKey, WeatherWidgetConfig } from '../types'
import { logger } from './logger'

interface WeatherForecastDay {
  date: string
  condition: string
  high?: number
  low?: number
  precipitationChance?: number
}

interface HourlyRainChance {
  time: string
  chance: number
}

export interface WeatherData {
  temperature: number
  condition: string
  location: string
  humidity?: number
  windSpeed?: number
  windUnit: string
  feelsLike?: number
  high?: number
  low?: number
  precipitationChance?: number
  uvIndex?: number
  sunrise?: string
  sunset?: string
  hourlyRain: HourlyRainChance[]
  forecast: WeatherForecastDay[]
}

export const WEATHER_DETAIL_OPTIONS: Array<{ key: WeatherDetailKey; label: string }> = [
  { key: 'feelsLike', label: 'Feels like' },
  { key: 'humidity', label: 'Humidity' },
  { key: 'wind', label: 'Wind' },
  { key: 'highLow', label: 'High / low' },
  { key: 'precipitation', label: 'Chance of rain' },
  { key: 'uvIndex', label: 'UV index' },
  { key: 'sunrise', label: 'Sunrise' },
  { key: 'sunset', label: 'Sunset' },
]

const DEFAULT_WEATHER_DETAILS: Record<WeatherDetailKey, boolean> = {
  feelsLike: true,
  humidity: true,
  wind: true,
  highLow: true,
  precipitation: false,
  uvIndex: false,
  sunrise: false,
  sunset: false,
}

export function resolveWeatherDetails(config: Pick<WeatherWidgetConfig, 'show'>): Record<WeatherDetailKey, boolean> {
  return { ...DEFAULT_WEATHER_DETAILS, ...config.show }
}

interface ForecastResponse {
  current?: {
    temperature_2m: number
    apparent_temperature?: number
    relative_humidity_2m?: number
    weather_code: number
    wind_speed_10m?: number
  }
  hourly?: {
    time: string[]
    precipitation_probability: (number | null)[]
  }
  daily?: Partial<{
    time: string[]
    weather_code: number[]
    temperature_2m_max: number[]
    temperature_2m_min: number[]
    precipitation_probability_max: (number | null)[]
    uv_index_max: number[]
    sunrise: string[]
    sunset: string[]
  }>
}

interface GeocodingResult {
  name: string
  latitude: number
  longitude: number
  country?: string
  country_code?: string
  admin1?: string
}

const GEOCODING_URL = 'https://geocoding-api.open-meteo.com/v1/search'
const FORECAST_URL = 'https://api.open-meteo.com/v1/forecast'

// The weather widget draws these as a 4 by 4 grid.
const RAIN_HOURS = 16

const COUNTRY_ALIASES: Record<string, string> = { uk: 'gb', usa: 'us' }

const US_STATES: Record<string, string> = {
  AL: 'Alabama', AK: 'Alaska', AZ: 'Arizona', AR: 'Arkansas', CA: 'California', CO: 'Colorado',
  CT: 'Connecticut', DE: 'Delaware', FL: 'Florida', GA: 'Georgia', HI: 'Hawaii', ID: 'Idaho',
  IL: 'Illinois', IN: 'Indiana', IA: 'Iowa', KS: 'Kansas', KY: 'Kentucky', LA: 'Louisiana',
  ME: 'Maine', MD: 'Maryland', MA: 'Massachusetts', MI: 'Michigan', MN: 'Minnesota',
  MS: 'Mississippi', MO: 'Missouri', MT: 'Montana', NE: 'Nebraska', NV: 'Nevada',
  NH: 'New Hampshire', NJ: 'New Jersey', NM: 'New Mexico', NY: 'New York', NC: 'North Carolina',
  ND: 'North Dakota', OH: 'Ohio', OK: 'Oklahoma', OR: 'Oregon', PA: 'Pennsylvania',
  RI: 'Rhode Island', SC: 'South Carolina', SD: 'South Dakota', TN: 'Tennessee', TX: 'Texas',
  UT: 'Utah', VT: 'Vermont', VA: 'Virginia', WA: 'Washington', WV: 'West Virginia',
  WI: 'Wisconsin', WY: 'Wyoming', DC: 'District of Columbia',
}

const WMO_CODES: Record<number, string> = {
  0: 'clear sky',
  1: 'mainly clear',
  2: 'partly cloudy',
  3: 'overcast',
  45: 'fog',
  48: 'freezing fog',
  51: 'light drizzle',
  53: 'drizzle',
  55: 'heavy drizzle',
  56: 'freezing drizzle',
  57: 'heavy freezing drizzle',
  61: 'light rain',
  63: 'rain',
  65: 'heavy rain',
  66: 'freezing rain',
  67: 'heavy freezing rain',
  71: 'light snow',
  73: 'snow',
  75: 'heavy snow',
  77: 'snow grains',
  80: 'light rain showers',
  81: 'rain showers',
  82: 'violent rain showers',
  85: 'light snow showers',
  86: 'heavy snow showers',
  95: 'thunderstorm',
  96: 'thunderstorm with hail',
  99: 'thunderstorm with heavy hail',
}

const geocodeCache = new Map<string, GeocodingResult>()

function matchesQualifier(result: GeocodingResult, qualifier: string): boolean {
  const wanted = qualifier.toLowerCase()
  const stateName = US_STATES[qualifier.toUpperCase()]?.toLowerCase()
  return (
    result.admin1?.toLowerCase() === wanted ||
    result.country?.toLowerCase() === wanted ||
    result.country_code?.toLowerCase() === (COUNTRY_ALIASES[wanted] ?? wanted) ||
    (!!stateName && result.admin1?.toLowerCase() === stateName)
  )
}

async function getJson<T>(url: string): Promise<T> {
  let response: Response
  try {
    response = await fetch(url)
  } catch (error) {
    logger.error('Weather request failed:', error)
    throw new Error("Couldn't reach the weather service. Check your connection.")
  }

  if (!response.ok) {
    throw new Error(`Weather service error (${response.status})`)
  }

  return response.json()
}

async function geocodeCity(city: string): Promise<GeocodingResult> {
  const cacheKey = city.trim().toLowerCase()
  const cached = geocodeCache.get(cacheKey)
  if (cached) return cached

  const [cityName, ...qualifiers] = city.split(',').map((part) => part.trim()).filter(Boolean)
  if (!cityName) throw new Error(`City "${city}" not found. Check the spelling.`)

  const params = new URLSearchParams({
    name: cityName,
    count: qualifiers.length > 0 ? '20' : '1',
    language: 'en',
    format: 'json',
  })
  const { results = [] } = await getJson<{ results?: GeocodingResult[] }>(`${GEOCODING_URL}?${params}`)

  const match =
    results.find((result) => qualifiers.every((qualifier) => matchesQualifier(result, qualifier))) ?? results[0]
  if (!match) {
    throw new Error(`City "${city}" not found. Check the spelling.`)
  }

  geocodeCache.set(cacheKey, match)
  return match
}

const describeCode = (code: number | undefined): string => WMO_CODES[code ?? -1] ?? 'unknown conditions'

const roundOrUndefined = (value: unknown): number | undefined =>
  typeof value === 'number' ? Math.round(value) : undefined

export async function fetchWeather(
  city: string,
  units: 'celsius' | 'fahrenheit' = 'celsius',
  forecastDays = 0
): Promise<WeatherData> {
  const place = await geocodeCity(city)
  const imperial = units === 'fahrenheit'

  const params = new URLSearchParams({
    latitude: String(place.latitude),
    longitude: String(place.longitude),
    current: 'temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,wind_speed_10m',
    hourly: 'precipitation_probability',
    forecast_hours: String(RAIN_HOURS),
    daily: 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,uv_index_max,sunrise,sunset',
    forecast_days: String(forecastDays + 1),
    temperature_unit: units,
    wind_speed_unit: imperial ? 'mph' : 'kmh',
    timezone: 'auto',
  })
  const { current, hourly, daily } = await getJson<ForecastResponse>(`${FORECAST_URL}?${params}`)
  if (!current) {
    throw new Error('Weather data is unavailable right now')
  }

  // Day 0 is today in the city's own time zone, so the forecast starts at day 1.
  const forecast = (daily?.time ?? []).slice(1, forecastDays + 1).map((date, index) => ({
    date,
    condition: describeCode(daily?.weather_code?.[index + 1]),
    high: roundOrUndefined(daily?.temperature_2m_max?.[index + 1]),
    low: roundOrUndefined(daily?.temperature_2m_min?.[index + 1]),
    precipitationChance: roundOrUndefined(daily?.precipitation_probability_max?.[index + 1]),
  }))

  return {
    temperature: Math.round(current.temperature_2m),
    condition: describeCode(current.weather_code),
    location: `${place.name}, ${place.country_code ?? place.country ?? ''}`.replace(/, $/, ''),
    humidity: current.relative_humidity_2m,
    windSpeed: roundOrUndefined(current.wind_speed_10m),
    windUnit: imperial ? 'mph' : 'km/h',
    feelsLike: roundOrUndefined(current.apparent_temperature),
    high: roundOrUndefined(daily?.temperature_2m_max?.[0]),
    low: roundOrUndefined(daily?.temperature_2m_min?.[0]),
    precipitationChance: roundOrUndefined(daily?.precipitation_probability_max?.[0]),
    uvIndex: roundOrUndefined(daily?.uv_index_max?.[0]),
    sunrise: daily?.sunrise?.[0],
    sunset: daily?.sunset?.[0],
    hourlyRain: (hourly?.time ?? []).flatMap((time, index) => {
      const chance = hourly?.precipitation_probability[index]
      return typeof chance === 'number' ? [{ time, chance }] : []
    }),
    forecast,
  }
}

export function formatClockTime(isoLocal: string | undefined): string {
  const match = isoLocal?.match(/T(\d{2}):(\d{2})/)
  if (!match) return '--'
  const hours = Number(match[1])
  const period = hours >= 12 ? 'PM' : 'AM'
  return `${hours % 12 || 12}:${match[2]} ${period}`
}

export function formatForecastDay(isoDate: string): string {
  const [year, month, day] = isoDate.split('-').map(Number)
  return new Date(year, month - 1, day).toLocaleDateString(undefined, { weekday: 'short' })
}
