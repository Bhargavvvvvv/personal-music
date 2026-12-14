// Use a clean, anonymous browser. Never log playback tickets or cookies.
import assert from 'node:assert/strict'
import { chromium, webkit } from 'playwright-core'

const engine = process.env.WEBKIT ? webkit : chromium
const browser = await engine.launch(
  engine === chromium ? { executablePath: process.env.CHROMIUM_PATH, args: ['--mute-audio'] } : {},
)
try {
  for (const site of process.env.PLAYER_URL
    ? [process.env.PLAYER_URL]
    : ['https://ttpd.pages.dev', 'https://ttpd-noir.b31461668.workers.dev']) {
    const page = await browser.newPage({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: true,
    })
    page.setDefaultTimeout(25000)
    const pieces = []
    let starts = 0
    const problems = []
    page.on('response', (r) => {
      const url = new URL(r.url())
      if (!url.pathname.startsWith('/api/')) return
      if (r.status() >= 400) {
        problems.push([url.pathname.split('/')[3], r.status()])
        if (r.status() === 502)
          void r
            .json()
            .then((data) => console.log(data.error))
            .catch(() => {})
      }
      if (url.pathname.startsWith('/api/public/start/')) starts++
      if (url.pathname.startsWith('/api/public/audio/') && r.status() === 206) {
        const [, start, end, total] =
          /^bytes (\d+)-(\d+)\/(\d+)$/.exec(r.headers()['content-range']) || []
        pieces.push({ url, start: Number(start), end: Number(end), total: Number(total) })
      }
    })
    await page.addInitScript(() => {
      const Audio = window.Audio
      window.Audio = class extends Audio {
        constructor() {
          super()
          this.muted = true
          window.testAudio = this
        }
      }
    })
    try {
      await page.goto(site, { waitUntil: 'domcontentloaded' })
      await page.getByRole('button', { name: 'Play', exact: true }).click()
      await page.waitForFunction(
        () => window.testAudio.currentTime > 0.4 && document.querySelector('.sleeve img')?.naturalWidth,
      )
      await page.waitForFunction(
        () => window.testAudio.buffered.length && window.testAudio.buffered.end(0) > 13,
      )
      await page.evaluate(() => (window.testAudio.currentTime = window.testAudio.duration * 0.73))
      await page.waitForFunction(
        () =>
          !window.testAudio.seeking &&
          window.testAudio.currentTime > window.testAudio.duration * 0.73 + 0.35,
      )
      await page.getByRole('button', { name: 'Pause', exact: true }).click()
      const before = starts
      const pausedAt = await page.evaluate(() => {
        const now = Date.now.bind(Date)
        Date.now = () => now() + 16 * 60_000
        return window.testAudio.currentTime
      })
      const renewed = page.waitForResponse(
        (r) => r.url().includes('/api/public/start/') && r.status() === 302,
      )
      await page.getByRole('button', { name: 'Play', exact: true }).click()
      await renewed
      await page.waitForFunction(
        (saved) =>
          !window.testAudio.seeking &&
          !window.testAudio.paused &&
          window.testAudio.currentTime > saved + 0.4,
        pausedAt,
      )
      await page.getByRole('button', { name: 'Pause', exact: true }).click()
      assert(starts > before, 'Resume after an expired ticket should request a new one')
      assert(pieces.length >= 2)
      const signed = pieces[0].url
      for (const { url, start, end, total } of pieces) {
        assert(url.origin === new URL(site).origin)
        assert(url.searchParams.has('sig') && Number(url.searchParams.get('expires')) > 0)
        assert(end - start + 1 <= 4 * 1024 * 1024 && end - start + 1 < total)
      }
      const other = await browser.newContext()
      const headers = { 'Sec-Fetch-Dest': 'audio', 'Sec-Fetch-Site': 'same-origin', Range: 'bytes=0-3' }
      const replay = (context, url, extra = {}) =>
        context.request.get(url, { headers: { ...headers, ...extra }, maxRedirects: 0 })
      assert.equal((await replay(other, String(signed))).status(), 403)
      assert.equal(
        (
          await replay(page.context(), String(signed), {
            'Sec-Fetch-Site': 'cross-site',
            Origin: 'https://outside.example',
          })
        ).status(),
        403,
      )
      assert.equal(
        (await replay(page.context(), String(signed), { 'Sec-Fetch-Dest': 'document' })).status(),
        403,
      )
      assert.equal((await replay(page.context(), signed.origin + signed.pathname)).status(), 403)
      const check = await replay(page.context(), String(signed))
      if (check.status() === 502) console.log((await check.json()).error)
      assert.equal(check.status(), 206)
      assert.equal((await check.body()).toString(), 'fLaC')
      await other.close()
      assert.deepEqual(problems, [])
      console.log(
        engine.name(),
        site,
        { starts, segments: pieces.length },
        'Play, seek, segment size, binding and hotlink checks passed.',
      )
    } finally {
      if (problems.length || !pieces.length)
        console.log({
          site,
          problems,
          starts,
          segments: pieces.length,
          notice: await page.locator('[role=status],[role=alert]').allTextContents(),
        })
      await page.close()
    }
  }
} finally {
  await browser.close()
}
