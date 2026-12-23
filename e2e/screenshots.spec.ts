import { mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'

import { NOW, prepareDemo } from './demo'
import { test } from './fixtures'

// Not a check: writes pictures of a demo dashboard, and the README pictures
// into <folder>/readme. Run it with
//   SCREENSHOTS=<folder> [SCREENSHOT_THEMES=modern-light,dark-elegance] npx playwright test e2e/screenshots.spec.ts
const outDir = process.env.SCREENSHOTS
const themes = (process.env.SCREENSHOT_THEMES ?? 'modern-light').split(',')
const widths = (process.env.SCREENSHOT_WIDTHS ?? '1440').split(',').map(Number)

test.skip(!outDir, 'set SCREENSHOTS to a folder to write screenshots')

for (const theme of themes) {
  for (const width of widths) {
    test(`${theme} at ${width}px`, async ({ context, seedStorage, openNewTab }) => {
      const dir = resolve(outDir as string)
      mkdirSync(dir, { recursive: true })
      const shot = (name: string) => join(dir, `${theme}-${width}-${name}.png`)

      await prepareDemo(context, seedStorage, theme)
      const page = await openNewTab({ time: NOW })
      await page.setViewportSize({ width, height: 960 })
      await page.waitForTimeout(1500)
      await page.screenshot({ path: shot('1-home'), fullPage: true })

      await page.getByRole('button', { name: 'Work', exact: true }).click()
      await page.waitForTimeout(1200)
      await page.screenshot({ path: shot('2-states'), fullPage: true })

      await page.getByRole('button', { name: 'Personal', exact: true }).click()
      await page.getByRole('button', { name: 'Edit pages' }).click()
      await page.waitForTimeout(400)
      await page.screenshot({ path: shot('3-empty-edit') })

      await page.getByRole('button', { name: 'Add widget', exact: true }).click()
      await page.waitForTimeout(400)
      await page.screenshot({ path: shot('4-add-widget') })
      await page.keyboard.press('Escape')

      await page.getByRole('button', { name: 'Open settings' }).click()
      await page.waitForTimeout(400)
      await page.screenshot({ path: shot('5-settings') })
    })
  }
}

test('README pictures', async ({ context, seedStorage, openNewTab }) => {
  const dir = resolve(outDir as string, 'readme')
  mkdirSync(dir, { recursive: true })
  await prepareDemo(context, seedStorage, 'modern-light')
  const page = await openNewTab({ time: NOW })
  await page.setViewportSize({ width: 1280, height: 800 })
  const shot = async (name: string) => {
    await page.waitForTimeout(400)
    await page.screenshot({ path: join(dir, `${name}.png`) })
  }

  await page.waitForTimeout(1200)
  await shot('1')
  await page.getByRole('button', { name: 'Open settings' }).click()
  await shot('2')
  await page.getByText('Sync and backup', { exact: true }).click()
  await shot('3')
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Add widget', exact: true }).click()
  await shot('4')
})
