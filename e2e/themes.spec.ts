import type { Page as BrowserPage } from '@playwright/test'

import type { Settings } from '../src/types'
import type { ThemeName } from '../src/utils/theme'
import { themeOptions } from '../src/utils/theme'
import { NOW, prepareDemo } from './demo'
import { expect, test } from './fixtures'

/** Lists the visible text and check marks whose contrast is under the WCAG AA minimum. */
function findFaintText(page: BrowserPage): Promise<string[]> {
  return page.evaluate(() => {
    const context = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!
    const paint = (layers: { color: string; alpha: number }[]) => {
      context.globalAlpha = 1
      context.clearRect(0, 0, 1, 1)
      for (const { color, alpha } of layers) {
        context.globalAlpha = alpha
        context.fillStyle = color
        context.fillRect(0, 0, 1, 1)
      }
      return [...context.getImageData(0, 0, 1, 1).data.slice(0, 3)]
    }
    const luminance = (rgb: number[]) => {
      const [r, g, b] = rgb.map((value) => {
        const channel = value / 255
        return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
      })
      return 0.2126 * r + 0.7152 * g + 0.0722 * b
    }

    const contrastOf = (element: Element, property: 'color' | 'borderTopColor') => {
      const layers: { color: string; alpha: number }[] = []
      let opacity = 1
      for (let node: Element | null = element; node; node = node.parentElement) {
        const style = getComputedStyle(node)
        layers.unshift({ color: style.backgroundColor, alpha: 1 })
        opacity *= Number(style.opacity)
      }
      const back = luminance(paint(layers))
      const front = luminance(paint([...layers, { color: getComputedStyle(element)[property], alpha: opacity }]))
      return (Math.max(front, back) + 0.05) / (Math.min(front, back) + 0.05)
    }

    const root = document.querySelector('[role="dialog"]') ?? document.body
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
    const found = new Set<string>()
    while (walker.nextNode()) {
      const text = walker.currentNode.textContent?.trim()
      const element = walker.currentNode.parentElement
      if (!text || !element?.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue
      // Text that is disabled or crossed out is meant to stand back.
      if (element.closest('script, style, svg, :disabled, .line-through, .done, .muted')) continue

      const { fontSize, fontWeight } = getComputedStyle(element)
      const contrast = contrastOf(element, 'color')
      const size = parseFloat(fontSize)
      const isLarge = size >= 24 || (size >= 18.66 && Number(fontWeight) >= 700)
      if (contrast < (isLarge ? 3 : 4.5)) {
        found.add(`${contrast.toFixed(2)} ${element.tagName.toLowerCase()}.${element.className} "${text.slice(0, 24)}"`)
      }
    }
    for (const check of root.querySelectorAll('.todo-check[aria-checked="false"], .switch[aria-checked="false"]')) {
      const contrast = contrastOf(check, 'borderTopColor')
      if (contrast < 3) found.add(`${contrast.toFixed(2)} outline of ${check.className}`)
    }
    return [...found].sort()
  })
}

test('text is readable in every theme', async ({ context, seedStorage, openNewTab }) => {
  test.slow()
  await prepareDemo(context, seedStorage, 'modern-light')
  const page = await openNewTab({ time: NOW })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await expect(page.getByText('Design critique')).toBeVisible()

  const setTheme = async (theme: ThemeName) => {
    const settings = (await page.evaluate(() => chrome.storage.local.get('settings'))).settings as Settings
    await seedStorage({ settings: { ...settings, theme } })
    const option = themeOptions.find(({ id }) => id === theme)!
    await expect(page.getByRole('main')).toBeAttached()
    await expect
      .poll(() => page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--bg-page').trim()))
      .toBe(option.page)
    // Colours fade from one theme to the next.
    await page.waitForTimeout(400)
  }
  const report: Record<string, string[]> = {}
  const collect = async (place: string) => {
    for (const { id } of themeOptions) {
      await setTheme(id)
      const faint = await findFaintText(page)
      if (faint.length > 0) report[`${id}, ${place}`] = faint
    }
  }

  await collect('home')
  await page.getByRole('button', { name: 'Work', exact: true }).click()
  await expect(page.getByText('Send the invoice')).toBeVisible()
  await collect('empty widgets')
  await page.getByRole('button', { name: 'Open settings' }).click()
  await collect('settings')
  expect(report).toEqual({})
})
