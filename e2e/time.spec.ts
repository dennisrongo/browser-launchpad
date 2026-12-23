import type { BrowserContext, Page } from '@playwright/test'

import type { ClockWidgetConfig, PomodoroSession, PomodoroWidgetConfig, WeatherWidgetConfig } from '../src/types'
import { test, expect } from './fixtures'
import { makePage, makeWidget } from './seed'
import { stubWeather } from './stubs'

const T0 = new Date('2026-01-15T12:00:00Z')
const MINUTE = 60_000
const after = (minutes: number) => new Date(T0.getTime() + minutes * MINUTE)

const card = (page: Page, id: string) => page.locator(`[data-widget-id="${id}"]`)

test.describe('pomodoro', () => {
  const defaults: PomodoroWidgetConfig = {
    focusDuration: 25,
    shortBreakDuration: 5,
    longBreakDuration: 15,
    sessionsUntilLongBreak: 4,
    autoStartBreaks: false,
    soundEnabled: false,
  }
  const pomodoro = (id: string, config: Partial<PomodoroWidgetConfig> = {}) =>
    makeWidget('pomodoro', { ...defaults, ...config }, { id, title: `Timer ${id}` })

  const button = (page: Page, id: string, name: string) => card(page, id).getByRole('button', { name, exact: true })
  const skip = (page: Page, id: string) => card(page, id).getByTitle('Skip', { exact: true })

  const readSessions = (page: Page, id: string): Promise<PomodoroSession[]> =>
    page.evaluate(async (key) => {
      const stored = (await chrome.storage.local.get(key))[key]
      return (stored?.data ?? []).flatMap((day: { sessions: unknown[] }) => day.sessions)
    }, `pomodoro-history-${id}`)

  const readCompletedCounts = (page: Page) =>
    page.evaluate(async () =>
      Object.values(await chrome.storage.local.get(null)).flatMap((value) => value?.completedSessions ?? [])
    )

  test('two widgets keep their own time', async ({ seedStorage, openNewTab }) => {
    await seedStorage({ pages: [makePage([pomodoro('a'), pomodoro('b')])] })
    const page = await openNewTab({ time: T0 })
    await button(page, 'b', 'Start').click()
    await expect(button(page, 'b', 'Pause')).toBeVisible()

    await page.clock.setFixedTime(after(5))
    await page.reload()

    await expect(card(page, 'b')).toContainText('20:00')
    await expect(card(page, 'a')).toContainText('25:00')
    await expect(button(page, 'a', 'Start')).toBeVisible()
  })

  test('a timer saved under the old shared key is taken over and recorded when it ended with no tab open', async ({
    seedStorage,
    openNewTab,
  }) => {
    await seedStorage({
      pages: [makePage([pomodoro('a')])],
      pomodoro_timer_state: {
        remaining: 60_000,
        sessionType: 'focus',
        completedSessions: 1,
        isRunning: true,
        endTime: after(-60).getTime(),
        sessionStartTime: after(-85).getTime(),
      },
    })
    const page = await openNewTab({ time: T0 })

    await expect(card(page, 'a')).toContainText('05:00')
    await expect(card(page, 'a')).toContainText('Short break')
    expect(await readSessions(page, 'a')).toMatchObject([
      { type: 'focus', startedAt: after(-85).toISOString(), completedAt: after(-60).toISOString(), wasCompleted: true },
    ])
    expect(await page.evaluate(() => chrome.storage.local.get('pomodoro_timer_state'))).toEqual({})
  })

  test('a pause keeps the start of the session and is not counted as focus time', async ({ seedStorage, openNewTab }) => {
    await seedStorage({ pages: [makePage([pomodoro('a')])] })
    const page = await openNewTab({ time: T0 })
    await button(page, 'a', 'Start').click()
    await page.clock.setFixedTime(after(10))
    await expect(card(page, 'a')).toContainText('15:00')
    await button(page, 'a', 'Pause').click()
    await page.clock.setFixedTime(after(30))
    await expect(card(page, 'a')).toContainText('15:00')
    await button(page, 'a', 'Start').click()
    await expect(button(page, 'a', 'Pause')).toBeVisible()
    await page.clock.setFixedTime(after(45))

    await expect.poll(() => readSessions(page, 'a')).toMatchObject([
      { startedAt: T0.toISOString(), completedAt: after(45).toISOString(), duration: 25 * MINUTE },
    ])
  })

  test('a skipped session does not count as completed', async ({ seedStorage, openNewTab }) => {
    await seedStorage({ pages: [makePage([pomodoro('a')])] })
    const page = await openNewTab({ time: T0 })
    await button(page, 'a', 'Start').click()
    await page.clock.setFixedTime(after(10))
    await expect(card(page, 'a')).toContainText('15:00')
    await skip(page, 'a').click()

    await expect(card(page, 'a')).toContainText('05:00')
    await expect.poll(() => readSessions(page, 'a')).toMatchObject([{ wasCompleted: false, duration: 10 * MINUTE }])
    expect(await readCompletedCounts(page)).toEqual([0])
  })

  test('a new duration applies to a timer that has not started', async ({ seedStorage, openNewTab }) => {
    await seedStorage({ pages: [makePage([pomodoro('a')])] })
    const page = await openNewTab({ time: T0 })
    await expect(card(page, 'a')).toContainText('25:00')

    await seedStorage({ pages: [makePage([pomodoro('a', { focusDuration: 50 })])] })
    await expect(card(page, 'a')).toContainText('50:00')
  })

  test('two open tabs show the same timer and record a session once', async ({ seedStorage, openNewTab }) => {
    await seedStorage({ pages: [makePage([pomodoro('a')])] })
    const first = await openNewTab({ time: T0 })
    await button(first, 'a', 'Start').click()
    await expect(button(first, 'a', 'Pause')).toBeVisible()
    const second = await openNewTab({ time: T0 })
    await expect(button(second, 'a', 'Pause')).toBeVisible()

    await Promise.all([first.clock.setFixedTime(after(25)), second.clock.setFixedTime(after(25))])
    await expect(card(first, 'a')).toContainText('05:00')
    await expect(card(second, 'a')).toContainText('05:00')
    await first.waitForTimeout(500)
    expect(await readSessions(first, 'a')).toHaveLength(1)

    await button(second, 'a', 'Start').click()
    await expect(button(first, 'a', 'Pause')).toBeVisible()
  })

  test('a running timer does not keep writing to storage', async ({ seedStorage, openNewTab }) => {
    await seedStorage({ pages: [makePage([pomodoro('a')])] })
    const page = await openNewTab()
    await button(page, 'a', 'Start').click()
    await expect(button(page, 'a', 'Pause')).toBeVisible()

    const writes = await page.evaluate(async () => {
      let count = 0
      chrome.storage.onChanged.addListener(() => count++)
      await new Promise((done) => setTimeout(done, 1500))
      return count
    })
    expect(writes).toBeLessThanOrEqual(1)
    await expect(card(page, 'a')).toContainText('24:5')
  })

  test('auto-start starts the break but not the next focus session', async ({ seedStorage, openNewTab }) => {
    await seedStorage({ pages: [makePage([pomodoro('a', { autoStartBreaks: true })])] })
    const page = await openNewTab({ time: T0 })
    await button(page, 'a', 'Start').click()
    await expect(button(page, 'a', 'Pause')).toBeVisible()
    await page.clock.setFixedTime(after(25))
    await expect(card(page, 'a')).toContainText('05:00')
    await expect(button(page, 'a', 'Pause')).toBeVisible()

    await page.clock.setFixedTime(after(30))
    await expect(card(page, 'a')).toContainText('25:00')
    await expect(button(page, 'a', 'Start')).toBeVisible()
  })

  test('the fourth focus session earns the long break', async ({ seedStorage, openNewTab }) => {
    await seedStorage({
      pages: [makePage([pomodoro('a')])],
      'pomodoro-timer-a': { sessionType: 'focus', completedSessions: 3, remaining: 0, endTime: null, sessionStartTime: null },
    })
    const page = await openNewTab({ time: T0 })
    await expect(card(page, 'a')).toContainText('3 of 4 sessions')
    await button(page, 'a', 'Start').click()
    await expect(button(page, 'a', 'Pause')).toBeVisible()
    await page.clock.setFixedTime(after(25))

    await expect(card(page, 'a')).toContainText('Long break')
    await expect(card(page, 'a')).toContainText('15:00')
    await expect(card(page, 'a')).toContainText('4 of 4 sessions · 1 today')
  })

  test('history lists the day and the sound choice is saved', async ({ seedStorage, openNewTab }) => {
    await seedStorage({ pages: [makePage([pomodoro('a')])] })
    const page = await openNewTab({ time: T0 })
    await button(page, 'a', 'Start').click()
    await expect(button(page, 'a', 'Pause')).toBeVisible()
    await page.clock.setFixedTime(after(25))
    await expect(card(page, 'a')).toContainText('1 today')

    await button(page, 'a', 'Focus history').click()
    const dialog = page.getByRole('dialog', { name: 'Focus history' })
    await expect(dialog.getByRole('button', { name: 'January 15, 1 focus session', exact: true })).toBeVisible()
    await expect(dialog.getByRole('listitem')).toContainText('Completed')
    await expect(dialog.getByRole('listitem')).toContainText('25m')
    await dialog.getByRole('button', { name: 'January 14, 0 focus sessions' }).click()
    await expect(dialog).toContainText('No focus sessions on this day')
    await page.keyboard.press('Escape')
    await expect(dialog).toBeHidden()

    await button(page, 'a', 'Turn sound on').click()
    await expect(button(page, 'a', 'Turn sound off')).toBeVisible()
    await page.reload()
    await expect(button(page, 'a', 'Turn sound off')).toBeVisible()
  })
})

test.describe('clock', () => {
  const clock = (id: string, config: Partial<ClockWidgetConfig> = {}) =>
    makeWidget(
      'clock',
      { variant: 'modern', timezone: 'UTC', format12Hour: false, showSeconds: false, ...config },
      { id, title: `Clock ${id}` }
    )

  test('24-hour clocks show 00 at midnight', async ({ seedStorage, openNewTab }) => {
    await seedStorage({ pages: [makePage([clock('modern'), clock('text', { variant: 'text' })])] })
    const page = await openNewTab({ time: new Date('2026-01-15T00:05:00Z') })

    await expect(card(page, 'modern')).toContainText('00:05')
    await expect(card(page, 'text')).toContainText('00:05')
  })

  test('the modern clock follows the font size and style', async ({ seedStorage, openNewTab }) => {
    await seedStorage({
      pages: [
        makePage([
          clock('small', { fontSize: 'small' }),
          clock('xlarge', { fontSize: 'xlarge', fontStyle: 'digital' }),
        ]),
      ],
    })
    const page = await openNewTab({ time: T0 })
    const font = (id: string) =>
      card(page, id)
        .getByText('12:00', { exact: true })
        .evaluate((element) => {
          const { fontSize, fontFamily } = getComputedStyle(element)
          return { size: parseFloat(fontSize), family: fontFamily }
        })

    const small = await font('small')
    const xlarge = await font('xlarge')
    expect(xlarge.size).toBeGreaterThan(small.size)
    expect(xlarge.family).toContain('mono')
    expect(small.family).toContain('Inter')
  })

  test('shows the zone, its offset and the distance from here', async ({ seedStorage, openNewTab }) => {
    await seedStorage({
      pages: [
        makePage([
          clock('kolkata', { timezone: 'Asia/Kolkata' }),
          clock('paris', { timezone: 'Europe/Paris', variant: 'text' }),
          clock('face', { timezone: 'America/New_York', variant: 'face' }),
        ]),
      ],
    })
    const page = await openNewTab({ time: T0 })
    await expect(card(page, 'kolkata')).toContainText('Kolkata')
    await expect(card(page, 'kolkata')).toContainText('IST · UTC+5:30')
    await expect(card(page, 'paris')).toContainText('Paris · CET · UTC+1')
    await expect(card(page, 'face')).toContainText('EST · UTC-5')
    await expect(card(page, 'face').getByRole('img', { name: '07:00' })).toBeVisible()
  })

  test('an unknown time zone falls back to local time', async ({ seedStorage, openNewTab }) => {
    await seedStorage({ pages: [makePage([clock('a', { timezone: 'Mars/Olympus' })])] })
    const page = await openNewTab({ time: T0 })
    await expect(card(page, 'a')).toContainText('Local time')
  })
})

test.describe('weather', () => {
  const weather = (config: Partial<WeatherWidgetConfig> = {}) =>
    makePage([makeWidget('weather', { city: 'Testville', units: 'celsius', ...config }, { id: 'w', title: 'Local' })])

  const stubPlaces = async (context: BrowserContext, results: Record<string, string>[]) => {
    await stubWeather(context)
    await context.route('https://geocoding-api.open-meteo.com/v1/search*', (route) =>
      route.fulfill({ json: { results: results.map((place) => ({ latitude: 1, longitude: 2, ...place })) } })
    )
  }

  test('a city with a state and a country finds the right place', async ({ context, seedStorage, openNewTab }) => {
    await stubPlaces(context, [
      { name: 'Paris', country: 'France', country_code: 'FR', admin1: 'Ile-de-France' },
      { name: 'Paris', country: 'United States', country_code: 'US', admin1: 'Texas' },
    ])
    await seedStorage({ pages: [weather({ city: 'Paris, Texas, USA' })] })
    const page = await openNewTab({ time: T0 })
    await expect(card(page, 'w')).toContainText('Paris, US')
  })

  test('shows today in the condition line and only later days in the forecast', async ({
    context,
    seedStorage,
    openNewTab,
  }) => {
    await stubWeather(context)
    await seedStorage({ pages: [weather({ forecastDays: 3, show: { sunrise: true, humidity: false } })] })
    const page = await openNewTab({ time: T0 })
    const widget = card(page, 'w')

    await expect(widget).toContainText('partly cloudy · H 24° L 14°')
    await expect(widget.getByTitle(/^Fri: light rain, low 13°, 70% chance of rain$/)).toContainText('20°')
    await expect(widget.getByTitle(/^Sat: /)).toBeVisible()
    await expect(widget.getByTitle(/^Thu: /)).toHaveCount(0)
    await expect(widget).toContainText('Sunrise 6:45 AM')
    await expect(widget).not.toContainText('Humidity')
  })

  test('the tiles show the chance of rain for the next hours', async ({ context, seedStorage, openNewTab }) => {
    let requested = new URLSearchParams()
    await stubWeather(context)
    await context.route('https://api.open-meteo.com/v1/forecast*', (route) => {
      requested = new URL(route.request().url()).searchParams
      const chances = [0, 0, 10, 20, 25, 30, 45, 50, 60, 74, 75, 90, 60, 20, 5, 0]
      return route.fulfill({
        json: {
          current: { temperature_2m: 18, weather_code: 3 },
          daily: {},
          hourly: {
            time: chances.map((_, hour) => `2026-01-15T${String(hour).padStart(2, '0')}:00`),
            precipitation_probability: chances,
          },
        },
      })
    })
    await seedStorage({ pages: [weather()] })
    const page = await openNewTab({ time: T0 })

    const tiles = card(page, 'w').getByRole('img', { name: 'Chance of rain, next 16 hours: up to 90% at 11:00 AM' })
    await expect(tiles.locator('.w-tile')).toHaveCount(16)
    await expect(tiles.getByTitle('4:00 AM: 25% chance of rain')).toHaveClass(/tone-2/)
    await expect(tiles.getByTitle('11:00 AM: 90% chance of rain')).toHaveClass(/tone-4/)
    const colors = await tiles
      .locator('.w-tile')
      .evaluateAll((elements) => new Set(elements.map((element) => getComputedStyle(element).backgroundColor)).size)
    expect(colors).toBe(4)
    expect(requested.get('hourly')).toBe('precipitation_probability')
    expect(requested.get('forecast_hours')).toBe('16')
  })

  test('a slow answer for the previous city never replaces the new one', async ({ context, seedStorage, openNewTab }) => {
    let release = () => {}
    const held = new Promise<void>((resolve) => (release = resolve))
    await stubWeather(context)
    await context.route('https://geocoding-api.open-meteo.com/v1/search*', async (route) => {
      const name = new URL(route.request().url()).searchParams.get('name') ?? ''
      if (name === 'Slowtown') await held
      await route.fulfill({ json: { results: [{ name, country_code: 'US', latitude: 1, longitude: 2 }] } })
    })
    await seedStorage({ pages: [weather({ city: 'Slowtown' })] })
    const page = await openNewTab({ time: T0 })
    await expect(card(page, 'w')).toContainText('Loading weather...')

    await seedStorage({ pages: [weather({ city: 'Fastville' })] })
    await expect(card(page, 'w')).toContainText('Fastville, US')
    release()
    await page.waitForTimeout(300)
    await expect(card(page, 'w')).toContainText('Fastville, US')
  })

  test('a city that does not exist can be changed from the card', async ({ context, seedStorage, openNewTab }) => {
    await stubPlaces(context, [])
    await seedStorage({ pages: [weather({ city: 'Nowhereville' })] })
    const page = await openNewTab({ time: T0 })
    await expect(card(page, 'w')).toContainText('City "Nowhereville" not found')

    await card(page, 'w').getByRole('button', { name: 'Change city' }).click()
    await expect(page.getByRole('dialog')).toBeVisible()
  })
})
