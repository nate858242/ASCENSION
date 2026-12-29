import { icons } from './icons.js'
import { change, period, isCount } from './tracker.js'

export const $ = (q) => document.querySelector(q)
export const esc = (s) =>
  String(s ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  )
export const icon = (name, size = 20) =>
  `<svg class="ico" aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8">${icons[name]}</svg>`
export const fmt = (v) => (Number.isSafeInteger(v) ? v.toLocaleString('en-US') : '—')
export const percent = (v) => (Number.isFinite(v) ? v.toFixed(2) + '%' : '—')
export const signed = (v) => (v > 0 ? '+' + fmt(v) : fmt(v))
export const cap = (k) => k[0].toUpperCase() + k.slice(1)
export const stamp = (t) => new Date(t).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' })
export const date = (t) =>
  new Date(typeof t === 'string' ? t + 'T12:00' : t).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  })
export const timeLabel = (t) =>
  new Date(t).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })
export const shortDate = (t) => new Date(t).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
export const btn = (act, i, label, cls = '', value = '') =>
  `<button type="button" class="${cls}" data-act="${act}" data-val="${esc(value)}" title="${esc(label)}" aria-label="${esc(label)}">${icon(i)}${cls.includes('square') ? '' : esc(label)}</button>`
export const link = (url, label, i = 'ArrowUpRight', cls = 'subtle') =>
  `<a class="${cls}" href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(label)}${icon(i, 17)}</a>`
export const more = (route, label = 'View all') =>
  `<a class="more" href="#${route}">${label}${icon('ChevronRight', 16)}</a>`
export const head = (title, extra = '') => `<div class="between section-head"><h2>${title}</h2>${extra}</div>`
export const option = (value, title, current) =>
  `<option value="${esc(value)}" ${String(current) === String(value) ? 'selected' : ''}>${esc(title)}</option>`
export function safeURL(raw, image = false) {
  try {
    const u = new URL(raw)
    if (
      u.protocol !== 'https:' ||
      u.username ||
      u.password ||
      u.search ||
      u.hash ||
      (!image && u.pathname.split('/').length !== 3)
    )
      return ''
    if (
      image
        ? /^[a-z0-9-]+\.sndcdn\.com$/.test(u.host)
        : ['soundcloud.com', 'www.soundcloud.com'].includes(u.host)
    )
      return u.href
  } catch {}
  return ''
}
export function art(t, images = true, artist = false) {
  const src = images && safeURL(artist ? t.avatar : t.art, true)
  const seed = [...String(t.title || '')].reduce((a, c) => a + c.charCodeAt(0), 0)
  // A decorative vinyl sleeve when no actual cover is available.
  return `<span class="art ${artist ? 'artist' : ''}" style="--h:${(seed * 43) % 360};--twist:${seed % 160}deg">${artist ? '<img class="emblem" src="./assets/mark.svg" alt="">' : icon('Disc3', 26)}${src ? `<img alt="" class="photo" loading="lazy" referrerpolicy="no-referrer" src="${esc(src)}">` : ''}</span>`
}
export const intervals = [
  [1, '24H'],
  [7, '7D'],
  [30, '30D'],
  [365, '1Y'],
  [0, 'All'],
]
export const ranges = (days) =>
  `<div class="seg ranges" role="group" aria-label="Time window">${intervals.map(([value, name]) => `<button data-act="days" data-val="${value}" aria-pressed="${value === days}">${name}</button>`).join('')}</div>`
export function graph(rows, key, days, end) {
  const points = period(rows, key, days, end)
  const delta = change(points, key)
  const a = points[0],
    b = points.at(-1)
  if (delta === null)
    return `<div class="collect"><span class="tile">${icon('Activity', 26)}</span><div><h3>Collecting ${key} history</h3><p>${b ? `${fmt(b[key])} ${key} recorded on ${stamp(b.t)}. Another reading in this window will unlock the chart.` : 'Two readings in this window are needed. Try All for older history.'}</p></div></div>`
  const changes = points.some((p) => p.count != null && p.count !== a.count)
  const min = Math.min(...points.map((p) => p[key])),
    max = Math.max(...points.map((p) => p[key]))
  const scale = Math.max(2, max - min),
    lo = Math.max(0, min - Math.floor((scale - max + min) / 2)),
    hi = lo + scale
  const x = (t) => (1000 * (t - a.t)) / (b.t - a.t)
  const y = (v) => 192 - (180 * (v - lo)) / scale
  const coords = points.map((p) => [x(p.t), y(p[key]), p.t, p[key]])
  // Preserve both extrema in each screen column for long time windows.
  const displayed =
    coords.length > 2000
      ? Object.values(Object.groupBy(coords, (p) => Math.floor(p[0]))).flatMap((group) => {
          const sorted = [...group].sort((a, b) => a[1] - b[1])
          return [...new Set([group[0], sorted[0], sorted.at(-1), group.at(-1)])].sort((a, b) => a[0] - b[0])
        })
      : coords
  const line = displayed.map(([x, y], i) => (i ? 'L' : 'M') + x.toFixed(2) + ' ' + y.toFixed(2)).join(' ')
  const axis = b.t - a.t < 86400000 ? timeLabel : shortDate
  return `<div class="between chart-summary"><div><strong class="numeral">${fmt(b[key])}</strong> <span class="delta ${delta < 0 ? 'negative' : ''}">${signed(delta)} ${key}</span></div><small>${fmt(points.length)} readings</small></div>
    <div class="plot"><div class="axis">${[hi, lo + Math.floor(scale / 2), lo].map((n) => `<small style="top:${y(n) / 2.04}%">${fmt(n)}</small>`).join('')}</div>
      <div class="line-chart" data-points="${JSON.stringify(coords)}" data-key="${key}" role="slider" tabindex="0" aria-label="${cap(key)} by sync time" aria-valuemin="1" aria-valuenow="${points.length}" aria-valuemax="${points.length}" aria-valuetext="${stamp(b.t)}, ${fmt(b[key])} ${key}">
        <svg viewBox="0 0 1000 204" preserveAspectRatio="none" aria-hidden="true"><defs><linearGradient id="shade" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#ff672a" stop-opacity=".28"/><stop offset="1" stop-color="#ff672a" stop-opacity=".005"/></linearGradient></defs>
        ${[hi, lo + Math.floor(scale / 2), lo].map((n) => `<path stroke="#343435" stroke-dasharray="5 6" d="M0 ${y(n)} H1000"/>`).join('')}
        <path d="${line} V204 H0Z" fill="url(#shade)"/><path d="${line}" stroke="#ff712e" stroke-width="2.6" stroke-linejoin="round" vector-effect="non-scaling-stroke" fill="none"/></svg>
        <div class="cross" style="left:100%;--y:${y(b[key]) / 2.04}%"></div><output hidden></output>
        <div class="between axis-x"><small>${axis(a.t)}</small><small>${axis((a.t + b.t) / 2)}</small><small>${axis(b.t)}</small></div>
      </div></div><small>${stamp(a.t)} – ${stamp(b.t)} · Net change${changes && key !== 'followers' ? ' including catalog changes' : ''}</small>`
}
export function bindPlot() {
  const box = $('.line-chart')
  if (!box) return
  const points = JSON.parse(box.dataset.points),
    out = box.querySelector('output'),
    line = box.querySelector('.cross')
  let index = points.length - 1
  function choose(i) {
    index = Math.max(0, Math.min(points.length - 1, i))
    const [x, y, t, v] = points[index]
    line.style.left = x / 10 + '%'
    line.style.setProperty('--y', y / 2.04 + '%')
    out.hidden = false
    out.style.left = 'clamp(0px, calc(' + x / 10 + '% - 85px), 100% - 170px)'
    out.style.top = y > 95 ? '0' : '60%'
    out.textContent = fmt(v) + ' ' + box.dataset.key + '\n' + stamp(t)
    box.setAttribute('aria-valuenow', index + 1)
    box.setAttribute('aria-valuetext', out.textContent)
  }
  function point(e) {
    const r = box.getBoundingClientRect(),
      x = (1000 * (e.clientX - r.left)) / r.width
    let lo = 0,
      hi = points.length - 1
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      if (points[mid][0] < x) lo = mid + 1
      else hi = mid
    }
    choose(lo && x - points[lo - 1][0] < points[lo][0] - x ? lo - 1 : lo)
  }
  box.onpointerdown = point
  box.onpointermove = point
  box.onpointerleave = (e) => {
    if (e.pointerType === 'mouse') out.hidden = true
  }
  box.onblur = () => (out.hidden = true)
  box.onkeydown = (e) => {
    const i = {
      ArrowRight: index + 1,
      ArrowUp: index + 1,
      ArrowLeft: index - 1,
      ArrowDown: index - 1,
      Home: 0,
      End: points.length - 1,
    }[e.key]
    if (i != null) {
      e.preventDefault()
      choose(i)
    }
  }
}
