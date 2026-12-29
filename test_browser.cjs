// Use a temporary Chromium context. Only the real checked-in snapshot is served.
// No third-party requests, real account storage or private files in CI.
const assert = require('node:assert/strict')
const { chromium } = require('playwright-core')
const { createServer } = require('node:http')
const { readFile, mkdir } = require('node:fs/promises')
const path = require('node:path')
const raw = require('./stats.json')
const root = '/ASCENSION/'
const manual = 'ascension.artist-tracker.manual.v1'
const local = 'ascension.theyfwnate.v3'
const sizes = [
  [390, 844],
  [430, 932],
  [440, 956],
  [768, 1024],
  [1920, 1080],
  [2560, 1440],
]
const first = raw.tracks[0],
  key = first.id || 'legacy-0'
const mime = {
  '.html': 'text/html',
  '.js': 'application/javascript',
  '.css': 'text/css',
  '.webmanifest': 'application/manifest+json',
  '.json': 'application/json',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.webp': 'image/webp',
}
const errors = []
let calls = 0,
  unavailable = false
const server = createServer(async (req, res) => {
  const pathname = new URL(req.url, 'http://localhost').pathname
  const file = pathname.slice(root.length) || 'index.html'
  try {
    if (!pathname.startsWith(root) || file.includes('..') || !mime[path.extname(file)]) throw Error()
    if (file === 'stats.json') {
      calls++
      if (unavailable) throw Error()
    }
    const bytes = await readFile(path.join(__dirname, file))
    res.writeHead(200, { 'Content-Type': mime[path.extname(file)] })
    res.end(bytes)
  } catch {
    res.writeHead(404)
    res.end()
  }
})
async function context(browser, url, width, height) {
  const ctx = await browser.newContext({
    viewport: { width, height },
    hasTouch: width <= 768,
    isMobile: width <= 768,
    reducedMotion: 'reduce',
    locale: 'en-US',
  })
  // Disable remote media to exercise the app's local fallback while offline.
  await ctx.addInitScript((k) => {
    if (!localStorage.getItem(k))
      localStorage.setItem(k, JSON.stringify({ custom: [], plans: [], prefs: { images: false } }))
  }, local)
  const page = await ctx.newPage()
  page.setDefaultTimeout(15000)
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (msg) => {
    if (msg.type() === 'error' && !msg.text().includes('404')) errors.push(msg.text())
  })
  page.on('request', (r) => {
    if (r.url().startsWith('http') && !r.url().startsWith(url)) errors.push('unexpected request: ' + r.url())
  })
  await page.goto(url)
  await page.waitForSelector('.hero')
  return page
}
async function views(browser, url, width, height) {
  const p = await context(browser, url, width, height)
  await p.evaluate(() => document.fonts.ready)
  const pages = [
    'home',
    'analytics',
    'music',
    'track/' + key,
    'goals',
    'profile',
    'releases',
    'insights',
    'settings',
  ]
  for (const name of pages) {
    await p.goto(url + '#' + name)
    await p.waitForFunction(
      (n) =>
        location.hash === '#' + n &&
        document.title.startsWith(
          {
            home: 'Artist overview',
            analytics: 'Analytics',
            music: 'Track library',
            track: 'Track details',
            goals: 'Career goals',
            profile: 'Artist profile',
            releases: 'Release planner',
            insights: 'Manual Insights',
            settings: 'Settings',
          }[n.split('/')[0]],
        ),
      name,
    )
    assert.equal(
      await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      true,
      name + ' overflows at ' + width,
    )
    if (name === 'home') {
      assert.equal(await p.locator('.hero .big').textContent(), raw.plays.toLocaleString('en-US'))
      const r = await p.locator('.goal-inner strong.numeral').boundingBox(),
        s = await p.locator('.ring').boundingBox()
      assert.ok(r.x + r.width <= s.x || s.x + s.width <= r.x, 'Milestone overlap')
    }
    if (process.env.SCREENS) {
      await mkdir('screenshots', { recursive: true })
      await p.screenshot({ path: 'screenshots/' + width + '-' + name.split('/')[0] + '.png' })
    }
    if (process.env.AXE && [390, 1920].includes(width)) {
      const axe = await readFile(require.resolve('axe-core/axe.min.js'), 'utf8')
      await p.evaluate(axe)
      const issues = await p.evaluate(async () =>
        (
          await axe.run({ runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21aa'] } })
        ).violations.map((x) => [x.id, x.nodes.slice(0, 2).map((n) => n.target)]),
      )
      if (issues.length) errors.push([width, name, issues])
    }
  }
  console.log('9 views at', width, '×', height)
  await p.context().close()
}
async function flows(browser, url, width) {
  const p = await context(browser, url, width, width === 390 ? 844 : 1080)
  p.on('dialog', (d) => d.accept())
  const click = (q) => p.locator(q).first().click()
  const act = (name, value) =>
    click('[data-act="' + name + '"]' + (value === undefined ? '' : '[data-val="' + value + '"]'))
  const nav = async (name) => {
    await p.goto(url + '#' + name)
    await p.waitForTimeout(80)
  }
  const download = async (name, value) => {
    const [file] = await Promise.all([p.waitForEvent('download'), act(name, value)])
    return readFile(await file.path(), 'utf8')
  }
  const pressTab = async (k) => {
    await click((width === 390 ? '.mobile-nav' : '.sidebar') + ' [href="#' + k + '"]')
    await p.waitForURL('**/#' + k)
  }
  assert.equal(
    await p.locator('.legend b').evaluateAll((bs) => bs.reduce((n, b) => n + Number(b.textContent), 0)),
    raw.tracks.length,
  )
  if (width !== 390) {
    await act('collapse')
    await p.waitForSelector('body.collapsed')
    await p.keyboard.press('b')
    assert.ok(!(await p.locator('body.collapsed').count()))
    await p.keyboard.press('/')
    await p.waitForSelector('#track-search:focus')
    await p.keyboard.press('Tab')
    await p.locator('#track-sort').blur()
    await p.keyboard.press('Alt+1')
    await p.waitForSelector('.hero')
  }
  await pressTab('analytics')
  const graph = p.locator('.line-chart')
  if (raw.history.length >= 2) {
    await graph.press('Home')
    assert.equal(await graph.getAttribute('aria-valuenow'), '1')
    await graph.press('End')
    assert.match(await graph.getAttribute('aria-valuetext'), new RegExp(raw.plays.toLocaleString('en-US')))
    if (width === 390) await graph.tap()
    else await graph.hover()
    assert.ok(await graph.locator('output').isVisible())
  }
  for (const k of ['followers', 'likes', 'comments', 'reposts', 'plays']) {
    await act('metric', k)
    assert.equal(await p.locator('.graph h2').textContent(), k[0].toUpperCase() + k.slice(1) + ' history')
  }
  for (const d of [1, 7, 30, 365, 0]) await act('days', d)
  await p.locator('.reach-bars').press('End')
  assert.equal(await p.locator('.reach-bars').getAttribute('aria-valuenow'), String(raw.tracks.length))
  await p.selectOption('[data-compare="1"]', { index: 3 })
  await p.selectOption('[data-compare="0"]', { index: 2 })
  assert.equal(
    await p.locator('.versus b').first().textContent(),
    raw.tracks[2].plays.toLocaleString('en-US'),
  )
  assert.ok((await download('csv', 'history')).includes(String(raw.plays)))
  assert.ok((await download('csv', 'tracks')).includes(first.title))
  await click('.legend button')
  await p.waitForSelector('#track-search')
  await act('clear')
  assert.equal(await p.locator('a.song').count(), raw.tracks.length)
  await p.fill('#track-search', first.title.toLowerCase())
  assert.equal(
    await p.locator('a.song').count(),
    raw.tracks.filter((t) => t.title.toLowerCase().includes(first.title.toLowerCase())).length,
  )
  await act('clear')
  for (const s of ['likes', 'comments', 'reposts', 'title', 'rate', 'date', 'plays'])
    await p.selectOption('#track-sort', s)
  for (const s of ['1k', 'reposted', 'comments', 'dated', 'art', 'all']) await p.selectOption('#filter', s)
  await p.selectOption('#filter', 'reposted')
  assert.equal(await p.locator('a.song').count(), raw.tracks.filter((t) => t.reposts > 0).length)
  await act('clear')
  await act('layout', 1)
  await p.waitForSelector('.covers')
  await act('layout', 0)
  await click('a.song')
  await p.waitForSelector('.record')
  assert.equal(await p.locator('.record h2').textContent(), first.title)
  assert.ok((await download('csv', 'track')).includes(first.title))
  await act('versus')
  await p.waitForSelector('.compare')
  await pressTab('goals')
  await act('celebrate')
  await click('.celebration button')
  await act('addGoal')
  await p.selectOption('select[name=metric]', 'followers')
  await p.fill('[name=target]', '123')
  await click('#goal .primary')
  await p.waitForSelector('[data-act=deleteGoal]')
  await act('deleteGoal')
  await pressTab('profile')
  await click('.idea[href="#insights"]')
  await p.evaluate((k) => localStorage.setItem(k, JSON.stringify([{ t: 1, plays: 100100 }])), manual)
  const log = async (s) => {
    await p.fill('#play-total', s)
    await click('#log-total button')
  }
  await log('710 plays')
  assert.match(await p.locator('#entries').textContent(), /Range unknown/)
  assert.equal(await p.locator('progress').count(), 0)
  await p.selectOption('#play-range', 'lifetime')
  assert.equal(await p.locator('#plays').textContent(), '—')
  await log('100\u202f100 plays')
  await log('100,103')
  assert.match(await p.locator('#growth').textContent(), /\+3 plays/)
  assert.ok((await download('csv', 'manual')).includes('Range unknown'))
  await p.reload()
  await p.waitForSelector('#plays')
  assert.equal(await p.locator('#plays').textContent(), '100,103')
  await pressTab('home')
  assert.equal(await p.locator('.hero .big').textContent(), raw.plays.toLocaleString('en-US'))
  await click('header a[href="#releases"]')
  await act('month', 1)
  await act('month', -1)
  await act('addPlan')
  await act('close')
  await click('.today')
  await p.fill('[name=title]', 'A <local> title')
  await p.fill('[name=remind]', await p.inputValue('[name=date]'))
  await p.fill('[name=notes]', 'Private note')
  await p.fill('[name=campaign]', 'Campaign line')
  await p.fill('[name=collab]', 'Credits')
  await p.locator('[name=done]').first().check()
  await p.setInputFiles('#art-upload', 'assets/icon-192.png')
  await p.waitForSelector('#preview img')
  await act('removeArt')
  await p.setInputFiles('#art-upload', 'assets/icon-192.png')
  await p.waitForSelector('#preview img')
  await click('#plan .primary')
  await click('.booked')
  await click('dialog [data-act=editPlan]')
  assert.ok((await download('ics')).includes('BEGIN:VALARM'))
  assert.equal(await p.inputValue('[name=notes]'), 'Private note')
  await click('#plan .primary')
  await nav('settings')
  for (const k of ['contrast', 'compact', 'grid', 'motion', 'private']) await click('[data-pref="' + k + '"]')
  await act('checkUpdate')
  await act('refresh')
  const backup = await download('backup')
  assert.equal(JSON.parse(backup).insights.length, 4)
  assert.equal(JSON.parse(backup).data.plans.length, 1)
  await nav('releases')
  await act('reveal')
  await act('editPlan')
  await act('deletePlan')
  await nav('settings')
  const [chooser] = await Promise.all([p.waitForEvent('filechooser'), act('restore')])
  await chooser.setFiles({ name: 'private.json', mimeType: 'application/json', buffer: Buffer.from(backup) })
  await p.waitForFunction((k) => JSON.parse(localStorage.getItem(k)).plans.length === 1, local)
  assert.equal(await p.evaluate((k) => JSON.parse(localStorage.getItem(k)).length, manual), 4)
  await pressTab('music')
  await pressTab('home')
  await p.evaluate(() => navigator.serviceWorker.ready.then(() => true))
  const count = calls
  await act('refresh')
  await p.waitForFunction(() => !document.querySelector('[data-act=refresh]').disabled)
  assert.equal(calls, count + 1)
  unavailable = true
  await act('refresh')
  await p.waitForSelector('.notice')
  unavailable = false
  assert.equal(await p.locator('.hero .big').textContent(), raw.plays.toLocaleString('en-US'))
  await p.context().setOffline(true)
  await p.reload()
  await p.waitForSelector('.hero')
  assert.equal(await p.locator('.hero .big').textContent(), raw.plays.toLocaleString('en-US'))
  await nav('insights')
  await act('reveal')
  assert.equal(await p.locator('#plays').textContent(), '100,103')
  await p.context().close()
  console.log(
    'Navigation, analytics, library, goals, Insights, planner, downloads, restore, refresh and offline passed',
    width,
  )
}
;(async () => {
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const url = 'http://127.0.0.1:' + server.address().port + root
  let browser
  try {
    browser = await chromium.launch({
      executablePath: process.env.CHROME_BIN || '/usr/bin/google-chrome',
      args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu'],
    })
    for (const [w, h] of sizes) await views(browser, url, w, h)
    for (const w of [390, 1920]) await flows(browser, url, w)
    assert.deepEqual(errors, [])
  } finally {
    if (browser) await browser.close()
    server.close()
  }
})().catch((err) => {
  console.error(err, JSON.stringify(errors).slice(0, 2000))
  process.exitCode = 1
})
