// Run against the local player with at least two playable tracks.
import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH,
  args: ['--mute-audio'],
})
try {
  const page = await browser.newPage({ viewport: { width: 1250, height: 840 } })
  const errors = []
  page.on('pageerror', (err) => errors.push(err.message))
  page.setDefaultTimeout(10000)
  await page.goto(process.env.PLAYER_URL || 'http://127.0.0.1:4313')
  const click = (name) => page.getByRole('button', { name, exact: true }).first().click()
  const track = page.locator('h1')
  const first = await track.innerText()
  const progressing = () =>
    page.waitForFunction(() => Number(document.querySelector('input[type=range]').value) > 0.25)
  await click('Play')
  await progressing()
  await click('Pause')
  await page.setViewportSize({ width: 390, height: 844 })
  await click('Next track')
  await page.waitForFunction((title) => document.querySelector('h1').textContent !== title, first)
  await progressing()
  const second = await track.innerText()
  const slider = page.locator('input[type=range]')
  await slider.click({ position: { x: 172, y: 16 } })
  await page.waitForFunction(() => {
    const s = document.querySelector('input[type=range]')
    return Number(s.value) > Number(s.max) * 0.4
  })
  await click('Pause')
  await click('Favourite')
  await click('Library')
  await click('Favourites')
  assert.equal(await page.locator('.scroll .item').count(), 1)
  await click('Close')
  await click('Play queue')
  if (await page.locator('.scroll .ico').count()) await page.locator('.scroll .ico').first().click()
  await click('Close')
  await click('Shuffle')
  await click('Repeat track')
  await page.reload()
  assert.equal(await track.innerText(), second)
  await page.setViewportSize({ width: 320, height: 680 })
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 320)
  await click('Search')
  await page.locator('input[type=search]').fill(first)
  await page.locator('dialog .item').first().click()
  await progressing()
  assert.equal(await track.innerText(), first)
  assert.deepEqual(errors, [])
  console.log('Playback, seeking, search, favourites, queue and session checks passed.')
} finally {
  await browser.close()
}
