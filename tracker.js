// Shared calculations for the dashboard, reports and individual releases.
export const DAY = 86400000
export const goals = [100000, 150000, 200000, 250000, 500000, 1000000]
export const fields = ['plays', 'followers', 'likes', 'comments', 'reposts']
export const isCount = (v) => Number.isSafeInteger(v) && v >= 0
export const validTime = (t) => isCount(t) && t <= 8640000000000000
export const dated = (t) => t.release_date || t.created_at || ''
export function parsePlays(raw) {
  const s = raw
    .normalize('NFKC')
    .trim()
    .replace(/\s+plays$/i, '')
  const value = Number(s.replace(/[ ,]/g, ''))
  return /^(?:\d+|\d{1,3}(?:,\d{3})+|\d{1,3}(?: \d{3})+)$/.test(s) && isCount(value) ? value : null
}
export function engagement(t) {
  return t.plays > 0 && ['likes', 'comments', 'reposts'].every((k) => isCount(t[k]))
    ? (100 * (t.likes + t.comments + t.reposts)) / t.plays
    : null
}
export function snapshot(raw) {
  const metric = (v) => v === null || isCount(v)
  if (
    !validTime(raw?.t) ||
    !Array.isArray(raw.history) ||
    !fields.every((k) => metric(raw[k])) ||
    !Array.isArray(raw.tracks) ||
    !raw.tracks.every(
      (t) =>
        typeof t?.title === 'string' &&
        fields.every((k) => k === 'followers' || metric(t[k])) &&
        (t.id == null || /^\d+$/.test(t.id)),
    )
  )
    throw Error('Invalid snapshot')
  for (const k of fields.slice(0, 1).concat(fields.slice(2))) {
    if (
      isCount(raw[k]) &&
      (raw.tracks.some((t) => !isCount(t[k])) || raw.tracks.reduce((n, t) => n + t[k], 0) !== raw[k])
    )
      throw Error('Incomplete totals')
  }
  const history = raw.history.filter((p) => validTime(p?.t) && p.t < raw.t).sort((a, b) => a.t - b.t)
  history.push({ t: raw.t, count: raw.tracks.length, ...Object.fromEntries(fields.map((k) => [k, raw[k]])) })
  const tracks = raw.tracks.map((t, i) => {
    const points = t.id ? raw.series?.[t.id] || [] : []
    const series = points
      .filter((pt) => Array.isArray(pt) && validTime(pt[0]) && isCount(pt[1]) && pt[0] < raw.t)
      .map(([t, plays]) => ({ t, plays }))
    if (isCount(t.plays)) series.push({ t: raw.t, plays: t.plays })
    return { ...t, key: t.id || 'legacy-' + i, rate: engagement(t), series }
  })
  return { ...raw, tracks, history, rate: engagement(raw) }
}
export function sorted(tracks, key = 'plays') {
  return [...tracks].sort((a, b) => {
    if (key === 'title') return a.title.localeCompare(b.title)
    if (key === 'date') return dated(b).localeCompare(dated(a))
    return (b[key] ?? -1) - (a[key] ?? -1)
  })
}
export function library(tracks, q, order, filter) {
  const query = q.trim().toLowerCase()
  return sorted(
    tracks.filter(
      (t) =>
        t.title.toLowerCase().includes(query) &&
        (filter === 'all' ||
          (filter === '1k' && t.plays >= 1000) ||
          (filter === 'dated' && dated(t)) ||
          (filter === 'reposted' && t.reposts > 0) ||
          (filter === 'comments' && t.comments > 0) ||
          (filter === 'art' && t.art)),
    ),
    order,
  )
}
export function period(history, key, days, end = history.at(-1)?.t) {
  return history.filter((p) => isCount(p[key]) && p.t <= end && (!days || p.t >= end - days * DAY))
}
export function change(points, key = 'plays') {
  return points.length >= 2 && points[0].t < points.at(-1).t ? points.at(-1)[key] - points[0][key] : null
}
export function estimate(rows, key, target) {
  const h = period(rows, key, 30)
  if (
    h.length < 8 ||
    target <= h.at(-1)[key] ||
    h.at(-1).t !== rows.at(-1).t ||
    h.at(-1).t < Date.now() - 2 * DAY ||
    new Set(h.map((p) => Math.floor(p.t / DAY))).size < 8 ||
    h.at(-1).t - h[0].t < 7 * DAY ||
    change(h, key) <= 0 ||
    h
      .slice(1)
      .some(
        (p, i) =>
          p.t - h[i].t > 3 * DAY ||
          p[key] < h[i][key] ||
          (key === 'plays' && (!isCount(p.count) || p.count !== h[i].count)),
      )
  )
    return null
  const left = ((target - h.at(-1)[key]) * (h.at(-1).t - h[0].t)) / change(h, key)
  return left <= 365 * DAY * 3 ? h.at(-1).t + left : null
}
export function distribution(tracks) {
  return [
    ['1,000+', 1000, Infinity],
    ['500 – 999', 500, 1000],
    ['100 – 499', 100, 500],
    ['Under 100', 0, 100],
  ].map(([label, min, max]) => ({
    label,
    min,
    max,
    count: tracks.filter((t) => isCount(t.plays) && t.plays >= min && t.plays < max).length,
  }))
}
export function reports(data, days) {
  const end = data.t
  const ranked = data.tracks.filter((t) => isCount(t.plays))
  const meaningful = sorted(
    ranked.filter((t) => t.plays >= 100 && t.rate !== null),
    'rate',
  )
  const mean = data.rate
  const gain = ranked
    .map((t) => ({ ...t, delta: change(period(t.series, 'plays', days, end)) }))
    .filter((t) => t.delta > 0)
  const average = ranked.reduce((s, t) => s + t.plays, 0) / ranked.length
  const promo = meaningful.find((t) => mean != null && t.rate > mean && t.plays < average)
  const peers = ranked.filter(
    (t) => dated(t) && end - Date.parse(dated(t)) >= 7 * DAY && end - Date.parse(dated(t)) <= 37 * DAY,
  )
  const rankedPeers = sorted(peers)
  const median = peers.length
    ? (rankedPeers[Math.floor(peers.length / 2)].plays +
        rankedPeers[Math.floor((peers.length - 1) / 2)].plays) /
      2
    : null
  const low = peers.length >= 4 && rankedPeers.at(-1).plays < median * 0.5 ? rankedPeers.at(-1) : null
  return { lead: sorted(gain, 'delta')[0], strong: meaningful[0], promo, low, median }
}
export function csv(rows) {
  return (
    '\uFEFF' +
    rows
      .map((row) =>
        row
          .map((value) => {
            let s = String(value ?? '')
            if (typeof value === 'string' && /^[\s\u0000-\u001f]*[=+@-]/.test(s)) s = "'" + s
            return '"' + s.replaceAll('"', '""') + '"'
          })
          .join(','),
      )
      .join('\r\n')
  )
}
