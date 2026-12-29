const test = require('node:test')
const assert = require('node:assert/strict')
const raw = require('./stats.json')
let calc, store, ui, data
test.before(async () => {
  calc = await import('./tracker.js')
  store = await import('./local.js')
  ui = await import('./ui.js')
  data = calc.snapshot(raw)
})
test('catalog agrees with public track totals, distribution and graph', () => {
  for (const k of ['plays', 'likes', 'comments', 'reposts']) {
    if (raw[k] != null)
      assert.equal(
        raw.tracks.reduce((n, t) => n + t[k], 0),
        data[k],
      )
  }
  assert.equal(
    calc.distribution(data.tracks).reduce((n, b) => n + b.count, 0),
    raw.tracks.filter((t) => t.plays != null).length,
  )
  assert.equal(data.history.at(-1).plays, data.plays)
  assert.equal(calc.engagement({ plays: 0, likes: 0, comments: 0, reposts: 0 }), null)
  assert.equal(calc.engagement({ plays: 1, likes: 0, comments: null, reposts: 0 }), null)
  assert.throws(() => calc.snapshot({ ...raw, plays: raw.plays + 1 }))
})
test('single samples, missing data and rolling ranges do not invent growth', () => {
  const last = data.history.slice(-1)
  assert.equal(calc.change(last), null)
  assert.equal(calc.estimate(last, 'plays', 1000000), null)
  assert.match(ui.graph(last, 'plays', 30, raw.t), /Collecting/)
  assert.deepEqual(calc.period(last, 'plays', 1, raw.t + 2 * calc.DAY), [])
  if (raw.history.length > 1) {
    let points = calc.period(data.history, 'plays', 0)
    assert.equal(calc.change(points), raw.plays - points[0].plays)
    assert.match(ui.graph(points, 'plays', 0, raw.t), /role="slider"/)
  }
})
test('search, ordering, filters, original URLs and escaping', () => {
  const tracks = data.tracks
  const query = tracks[0].title.toLowerCase()
  assert.ok(calc.library(tracks, query, 'plays', 'all').includes(tracks[0]))
  for (const key of ['likes', 'reposts', 'comments', 'plays', 'rate']) {
    const ordered = calc.sorted(tracks, key)
    assert.ok(ordered.every((t, i) => !i || (ordered[i - 1][key] ?? -1) >= (t[key] ?? -1)))
  }
  assert.ok(calc.library(tracks, '', 'plays', '1k').every((t) => t.plays >= 1000))
  assert.equal(ui.safeURL('javascript:alert(1)'), '')
  assert.equal(ui.safeURL('https://soundcloud.com.example.org/fake'), '')
  assert.equal(ui.safeURL('https://soundcloud.com/theyfwnate/track?secret=private'), '')
  assert.equal(ui.esc('<img>'), '&lt;img&gt;')
  assert.ok(calc.csv([['=danger', '"']]).includes('"\'=danger"'))
})
test('parsing manual totals, including narrow spaces, rejects malformed and unsafe inputs', () => {
  for (const v of ['100\u202f100 plays', '100,100', '100100']) assert.equal(calc.parsePlays(v), 100100)
  for (const v of ['1,2', '-1', '2.1', '', '9007199254740993']) assert.equal(calc.parsePlays(v), null)
})
test('manual key, legacy range, backup merge and corrupt storage protection', () => {
  assert.equal(store.MANUAL, 'ascension.artist-tracker.manual.v1')
  const legacy = { t: 1, plays: 100100 },
    rolling = { t: 2, range: '30d', plays: 710 },
    lifetime = { t: 3, range: 'lifetime', plays: 100103 }
  const backup = { format: 'ASCENSION/3', data: store.defaults, insights: [rolling, lifetime] }
  const result = store.combine(store.defaults, [legacy, rolling], backup)
  assert.deepEqual(result.entries, [legacy, rolling, lifetime])
  assert.equal(result.entries[0].range, undefined)
  assert.throws(() => store.combine(store.defaults, [], { ...backup, insights: [{ plays: -1 }] }))
  global.localStorage = { getItem: () => '{invalid', setItem: () => assert.fail('bad history overwritten') }
  assert.throws(() => store.restore(backup))
  delete global.localStorage
})
test('backup restore rolls back when storage fills up', () => {
  const saved = JSON.stringify(store.defaults)
  let value = saved
  global.localStorage = {
    getItem: (k) => (k === store.LOCAL ? value : null),
    setItem(k, v) {
      if (k === store.MANUAL) throw Error('quota')
      value = v
    },
  }
  assert.throws(
    () =>
      store.restore({
        format: 'ASCENSION/3',
        data: { ...store.defaults, custom: [{ key: 'followers', target: 100 }] },
        insights: [],
      }),
    /quota/,
  )
  assert.equal(value, saved)
  delete global.localStorage
})

test('growth attribution follows API IDs across every time window, including duplicate titles', () => {
  for (const days of [1, 7, 30, 365, 0]) {
    const cutoff = days ? raw.t - days * 86400000 : 0
    const gains = new Map()
    for (const track of raw.tracks) {
      if (!track.id || track.plays == null) continue
      const earlier = raw.series[track.id]?.find(([t]) => t >= cutoff && t < raw.t)
      const expected = earlier ? track.plays - earlier[1] : null
      const actual = data.tracks.find((row) => row.key === track.id)
      assert.equal(calc.change(calc.period(actual.series, 'plays', days, raw.t)), expected)
      if (expected > 0) gains.set(track.id, expected)
    }
    const { lead } = calc.reports(data, days)
    if (!gains.size) assert.equal(lead, undefined)
    else {
      assert.equal(lead.delta, Math.max(...gains.values()))
      assert.equal(lead.delta, gains.get(lead.key))
    }
  }
})
