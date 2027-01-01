import { test, expect } from '@playwright/test'
import type { CareerState, PublicDriver } from '@f1/shared'
import { careerMarks } from '../../apps/web/src/config/career-marks'
for (const width of [390, 1280]) {
  test('career search, unlock, restore and finish at ' + width, async ({ page }) => {
    await page.setViewportSize({ width, height: 850 })
    await page.addInitScript(() =>
      localStorage.setItem('driver-guess:release-notes', 'custom-games-v1'),
    )
    const id = '00000000-0000-4000-8000-000000000000'
    const driver = (name: string): PublicDriver => ({
      id: 'jolpica:driver:' + name,
      externalId: name,
      givenName: 'Test',
      familyName: name,
      displayNameZh: null,
    })
    const g: CareerState = {
      id,
      datasetVersion: 'fixture',
      status: 'playing',
      difficulty: 'normal',
      guesses: [],
      hints: [],
      stages: Object.keys(careerMarks).map((constructorId) => ({
        constructorId,
        name: constructorId.split(':').pop()!,
      })),
    }
    await page.route('**/api/**', async (route) => {
      const path = new URL(route.request().url()).pathname
      if (path.endsWith('/capabilities'))
        return route.fulfill({
          json: { contract: 'modes-v1', quick: true, daily: true, enabled: true, matching: true },
        })
      if (path.endsWith('/modes/session'))
        return route.fulfill({
          json: { contract: 'modes-v1', principalId: id, csrfToken: 'a'.repeat(64) },
        })
      if (path.endsWith('/drivers'))
        return route.fulfill({
          json: {
            datasetVersion: 'fixture',
            statsAsOf: '2026-12-06',
            drivers: [driver(g.guesses.length ? 'Correct' : 'Other')],
          },
        })
      if (path.includes('/quick/career')) {
        if (path.endsWith('/guess')) {
          const hit = route.request().postDataJSON().driverId === driver('Correct').id
          g.guesses.push({ driver: driver(hit ? 'Correct' : 'Other'), stages: g.stages })
          if (hit) {
            g.status = 'won'
            g.answer = driver('Correct')
          } else g.hints.push({ key: 'decades', value: '2000s' })
        }
        return route.fulfill({ json: g })
      }
      return route.fulfill({ status: 404, json: {} })
    })
    await page.goto('/career')
    await page.getByRole('button', { name: '进入普通模式' }).click()
    await expect(page.locator('.path-grid img')).toHaveCount(g.stages.length)
    await expect
      .poll(() =>
        page
          .locator('.path-grid img')
          .evaluateAll((imgs) => imgs.every((i) => (i as HTMLImageElement).naturalWidth > 0)),
      )
      .toBe(true)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      width,
    )
    const panel = page.locator('.path-panel').first()
    const attempts = page.locator('.attempts')
    const theme = await page.locator('html').getAttribute('data-theme')
    for (const mode of ['dark', 'light']) {
      await page.evaluate((value) => (document.documentElement.dataset.theme = value), mode)
      await expect(attempts).toHaveCSS(
        'background-color',
        await panel.evaluate((el) => getComputedStyle(el).backgroundColor),
      )
      expect(await attempts.evaluate((el) => el.clientWidth)).toBe(
        await panel.evaluate((el) => el.clientWidth),
      )
    }
    await page.evaluate(
      (value) => (document.documentElement.dataset.theme = value),
      theme ?? 'light',
    )
    if (process.env.CAREER_PREVIEW === '1') {
      g.stages = ['McLaren', 'Mercedes', 'Ferrari'].map((name) => ({
        constructorId: 'jolpica:constructor:' + name.toLowerCase(),
        name,
      }))
      await page.reload()
      await expect(page.locator('.path-grid img')).toHaveCount(3)
      await page.screenshot({
        path: 'local-private/verification/career-' + width + '.png',
        animations: 'disabled',
        fullPage: true,
      })
    }
    const submit = page.getByRole('button', { name: '提交猜测' })
    await expect(submit.locator('svg')).toHaveCount(0)
    await expect(page.locator('.segments .available')).toHaveCount(5)
    for (const query of ['Other', 'Correct']) {
      const input = page.getByRole('combobox')
      await input.fill(query)
      await expect(page.getByRole('option')).toHaveCount(1)
      await input.press('Enter')
      if (query === 'Other') await submit.click()
      else await input.press('Enter')
      if (query === 'Other') {
        await expect(page.locator('.clues')).toContainText('2000s')
        await expect(page.locator('.segments .available')).toHaveCount(4)
        await expect(page.locator('.clues .open')).toHaveCount(1)
        if (process.env.CAREER_PREVIEW === '1') {
          await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }))
          await page.screenshot({
            path: 'local-private/verification/career-unlocked-' + width + '.png',
            animations: 'disabled',
            fullPage: true,
          })
        }
        await page.reload()
        await expect(page.locator('summary')).toContainText('Other')
      }
    }
    await expect(page.locator('.finish')).toContainText('Correct')
  })
}
