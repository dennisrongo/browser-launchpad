export interface TimeZoneOption {
  value: string
  label: string
}

const COMMON_ZONES = [
  'America/New_York',
  'America/Chicago',
  'America/Denver',
  'America/Phoenix',
  'America/Los_Angeles',
  'Europe/London',
  'Europe/Paris',
  'Europe/Berlin',
  'Europe/Moscow',
  'Asia/Dubai',
  'Asia/Kolkata',
  'Asia/Singapore',
  'Asia/Hong_Kong',
  'Asia/Shanghai',
  'Asia/Tokyo',
  'Australia/Sydney',
  'Australia/Melbourne',
  'Pacific/Auckland',
]

const ALL_ZONES = (Intl as unknown as { supportedValuesOf: (key: 'timeZone') => string[] }).supportedValuesOf('timeZone')

/** "America/New_York" becomes "New York, America" so the list can be searched by city. */
function toOption(value: string): TimeZoneOption {
  const [region, ...city] = value.replace(/_/g, ' ').split('/')
  return { value, label: city.length > 0 ? `${city.reverse().join(', ')}, ${region}` : region }
}

const byLabel = (a: TimeZoneOption, b: TimeZoneOption) => a.label.localeCompare(b.label)

export const commonTimeZones = ['UTC', ...COMMON_ZONES].map(toOption)

/** Every other zone, plus the saved one when the browser lists it under a different name. */
export function getOtherTimeZones(saved: string): TimeZoneOption[] {
  const others = new Set([...ALL_ZONES, ...(saved ? [saved] : [])])
  commonTimeZones.forEach(({ value }) => others.delete(value))
  return Array.from(others, toOption).sort(byLabel)
}
