import { test, expect } from '@playwright/test'
import { installScreenReviewFixtures } from './screen-review-fixtures.mjs'

const position = track => track.evaluate(el => el.getBoundingClientRect().x)
async function expectMovement(track) {
  const x = await position(track)
  await expect.poll(async () => x - await position(track)).toBeGreaterThan(3)
}
async function expectPaused(track) {
  await expect(track).toHaveCSS('animation-play-state', 'paused')
  const x = await position(track)
  // Sample frames after the pause so an animation with a changing transform cannot pass.
  await track.evaluate(el => new Promise(resolve => {
    const start = performance.now()
    const frame = () => performance.now() - start >= 240 ? resolve() : requestAnimationFrame(frame)
    requestAnimationFrame(frame)
  }))
  expect(Math.abs(await position(track) - x)).toBeLessThan(1)
}

for (const reducedMotion of ['no-preference', 'reduce']) {
  test(`Market Overview rotates after explicit resume with motion preference ${reducedMotion}`, async ({page, isMobile}) => {
    await page.emulateMedia({ reducedMotion })
    await installScreenReviewFixtures(page)
    await page.goto(isMobile ? '/markets' : '/')
    const ticker = page.locator('.market-ticker')
    const track = ticker.locator('.market-ticker-track')
    const toggle = ticker.locator('button[aria-pressed]')
    await expect(track).toBeVisible()
    await page.evaluate(() => document.fonts.ready)
    if (reducedMotion === 'reduce') {
      await expect(toggle).toHaveText('재개')
      await expect(toggle).toHaveAttribute('aria-pressed', 'true')
      await expect(track).toHaveCSS('animation-name', 'none')
      await expect(ticker.locator('.market-ticker-window')).toHaveCSS('overflow-x', 'auto')
      await toggle.click()
    }
    await expect(toggle).toHaveText('멈춤')
    await expect(track).toHaveCSS('animation-name', 'market-scroll')
    await expectMovement(track)
    await toggle.click()
    await expect(toggle).toHaveText('재개')
    await expectPaused(track)
    await toggle.click()
    await expect(toggle).toHaveText('멈춤')
    await expectMovement(track)
    if (!isMobile) {
      await ticker.locator('.market-ticker-window').hover()
      await expectPaused(track)
      await page.mouse.move(0, 0)
      await expectMovement(track)
    }
  })
}

test('Market Overview follows system motion changes before a manual choice', async ({page}) => {
  await installScreenReviewFixtures(page)
  await page.goto('/markets')
  const ticker = page.locator('.market-ticker')
  const track = ticker.locator('.market-ticker-track')
  const toggle = ticker.locator('button[aria-pressed]')
  await expect(toggle).toHaveText('재개')
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await expect(toggle).toHaveText('멈춤')
  await expectMovement(track)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await expect(toggle).toHaveText('재개')
  await expect(track).toHaveCSS('animation-name', 'none')
})
