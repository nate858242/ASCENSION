import {
  DAY,
  fields,
  isCount,
  dated,
  parsePlays,
  snapshot,
  sorted,
  library,
  period,
  change,
  estimate,
  distribution,
  reports,
  csv,
} from './tracker.js'
import {
  LOCAL,
  MANUAL,
  defaults,
  tasks,
  dateKey,
  readLocal,
  readManual,
  validate,
  userGoals,
  restore,
  calendar,
} from './local.js'
import {
  $,
  esc,
  icon,
  fmt,
  percent,
  signed,
  cap,
  stamp,
  date,
  shortDate,
  btn,
  link,
  more,
  head,
  option,
  safeURL,
  art,
  ranges,
  graph,
  bindPlot,
} from './ui.js'

const PROFILE = 'https://soundcloud.com/theyfwnate'
const INSIGHTS = 'https://soundcloud.com/you/insights/overview'
const ACTIONS = 'https://github.com/nate858242/ASCENSION/actions/workflows/sync.yml'
const RAW = 'https://raw.githubusercontent.com/nate858242/ASCENSION/main/stats.json'
const CACHE = 'ascension-theyfwnate-data-v3'
const tabs = ['home', 'analytics', 'music', 'goals', 'profile']
const routes = {
  home: ['House', 'Home', 'Artist overview'],
  analytics: ['ChartNoAxesCombined', 'Analytics'],
  music: ['LibraryBig', 'Music', 'Track library'],
  goals: ['Goal', 'Goals', 'Career goals'],
  releases: ['CalendarDays', 'Releases', 'Release planner'],
  insights: ['NotebookPen', 'Insights log', 'Manual Insights'],
  profile: ['UserRound', 'Profile', 'Artist profile'],
  settings: ['Settings2', 'Settings'],
  track: ['Disc3', 'Track details'],
}
const metricIcons = {
  followers: 'Users',
  likes: 'Heart',
  comments: 'MessageCircle',
  reposts: 'Repeat2',
  plays: 'AudioLines',
}
const cloud = icon('SoundCloud', 25)
const brand = `<a class="brand" href="#home" aria-label="ASCENSION home"><img src="./assets/mark.svg" width="36" alt=""><span>ASCENSION</span></a>`
const empty = (title, p, i = 'Disc3') => `<div class="empty">${icon(i, 32)}<h3>${title}</h3><p>${p}</p></div>`
const localNotice = `<span class="tag">${icon('Lock', 14)}This browser only</span>`
const manualLabels = { '30d': 'Past 30 days', lifetime: 'Lifetime' }
let data = null,
  local = defaults,
  manual = [],
  manualError = false,
  localError = false,
  range = '30d',
  route = 'home',
  trackKey,
  busy = false,
  failure = '',
  source = '',
  lastCheck = 0,
  days = 30,
  metric = 'plays',
  query = '',
  order = 'plays',
  filter = 'all',
  band = null,
  compare = [],
  month = new Date(),
  reveal = false,
  installEvent,
  updateWorker,
  toastTimer,
  artData = '',
  artBusy = false
const modal = $('#modal'),
  content = $('#content')
const prefs = () => local.prefs
const avatar = () => art(data || {}, prefs().images, true)
const cover = (t) => art(t, prefs().images)
const rowLink = (t) => '#track/' + t.key
const title = (t) => `<span class="title">${esc(t.title)}</span>`
const release = (t) => (dated(t) ? date(dated(t)) : '—')
const available = () => data?.tracks || []
function toast(message) {
  const el = $('#toast')
  el.textContent = message
  el.classList.add('show')
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => el.classList.remove('show'), 4000)
}
function loadLocal() {
  try {
    local = readLocal()
    localError = false
  } catch {
    localError = true
  }
  try {
    manual = readManual()
    manualError = false
    range = localStorage.getItem(MANUAL + '.range') === 'lifetime' ? 'lifetime' : '30d'
  } catch {
    manualError = true
  }
}
function save(patch) {
  try {
    const latest = readLocal()
    if (JSON.stringify(latest) !== JSON.stringify(local)) throw Error()
    const next = validate({ ...local, ...patch })
    localStorage.setItem(LOCAL, JSON.stringify(next))
    local = next
    return true
  } catch {
    toast('Couldn’t save. Check storage or reload if another tab changed your data.')
    return false
  }
}
function status() {
  if (!navigator.onLine) return 'Offline · ' + (data ? 'saved copy' : 'no snapshot')
  if (failure) return 'Sync issue · check status'
  if (!data) return busy ? 'Loading snapshot…' : 'Snapshot unavailable'
  const mins = Math.max(0, Math.floor((Date.now() - data.t) / 60000))
  const age =
    mins < 1
      ? 'just now'
      : mins < 60
        ? mins + 'm ago'
        : mins < 1440
          ? Math.floor(mins / 60) + 'h ago'
          : Math.floor(mins / 1440) + 'd ago'
  return (source === 'cached' ? 'Saved copy · ' : mins >= 180 ? 'Stale · ' : '') + 'Synced ' + age
}
function navItem(k, mobile = false) {
  const [i, name] = routes[k],
    current =
      route === 'track'
        ? 'music'
        : mobile && ['releases', 'settings', 'insights'].includes(route)
          ? 'profile'
          : route
  return `<a href="#${k}" title="${name}" ${current === k ? 'aria-current="page"' : ''}>${icon(i, mobile ? 22 : 20)}<span>${name}</span></a>`
}
function chrome() {
  const pageName = routes[route][2] || routes[route][1]
  document.title = pageName + ' · ASCENSION'
  document.body.classList.toggle('collapsed', prefs().compact)
  document.body.classList.toggle('still', !prefs().motion)
  document.body.classList.toggle('contrast', prefs().contrast)
  $('#side').innerHTML = `<nav class="sidebar" aria-label="Workspace">${brand}
 <small>Workspace</small>${tabs
   .slice(0, 4)
   .map((k) => navItem(k))
   .join('')}<small>Studio</small>${['releases', 'insights'].map((k) => navItem(k)).join('')}
 <div class="spacer"></div>${navItem('settings')}
 <a class="account" href="#profile" title="Profile" ${route === 'profile' ? 'aria-current="page"' : ''}>${avatar()}<span>theyfwnate<small>Artist profile</small></span>${icon('ChevronRight', 16)}</a>
 </nav>`
  $('#bottom').innerHTML =
    `<nav class="mobile-nav" aria-label="Main">${tabs.map((k) => navItem(k, true)).join('')}</nav>`
  $('#header').innerHTML =
    `<div class="mast">${brand}${btn('collapse', 'PanelLeft', prefs().compact ? 'Expand sidebar' : 'Collapse sidebar', 'square ghost toggle')}<h1>${pageName}</h1></div>
 <div class="head-tools"><a href="#settings" class="sync" title="${data ? stamp(data.t) : 'Synchronization'}"><i class="dot ${!data || failure || source === 'cached' || Date.now() - data.t > 10800000 || !navigator.onLine ? 'warn' : ''}"></i><span>${status()}</span></a>
 ${btn('refresh', 'RefreshCw', 'Refresh published snapshot', 'square ' + (busy ? 'spin' : ''))}<a class="square" href="#releases" title="Release planner" aria-label="Release planner">${icon('CalendarDays')}${due().length ? '<i class="reminder"></i>' : ''}</a>
 <a href="#profile" class="avatar" aria-label="Artist profile">${avatar()}</a></div>`
}
function heading() {
  return `<div class="mobile-heading"><h1>${routes[route][2] || routes[route][1]}</h1><a class="sync ${!data || failure || source === 'cached' || Date.now() - data.t > 10800000 || !navigator.onLine ? 'stale' : ''}" href="#settings">${status()}</a></div>`
}
function metrics(keys = fields.slice(1), record = data, interactive = false) {
  return `<div class="metrics ${interactive ? 'swipe' : ''}">${keys
    .map((k) => {
      const tag = interactive ? 'button' : 'div'
      const delta = interactive ? change(period(data.history, k, days), k) : null
      return `<${tag} class="stat panel" ${interactive ? `data-act="metric" data-val="${k}" aria-pressed="${metric === k}"` : ''}><span class="tile">${icon(metricIcons[k], 21)}</span><span>${cap(k)}<strong class="numeral">${fmt(record[k])}</strong></span>${delta !== null ? `<small>${delta === 0 ? 'No change' : signed(delta)}</small>` : ''}</${tag}>`
    })
    .join('')}</div>`
}
function nextGoal() {
  return (
    userGoals(local).find((g) => g.key === 'plays' && g.target > data.plays) ||
    userGoals(local)
      .filter((g) => g.key === 'plays')
      .at(-1)
  )
}
function ring(r) {
  return `<div class="ring"><svg viewBox="0 0 120 120" aria-hidden="true"><circle cx="60" cy="60" r="53"/><circle cx="60" cy="60" r="53" pathLength="100" stroke-dasharray="${r} 100"/></svg><strong>${r.toFixed(1)}<small>%</small></strong></div>`
}
function nextCard() {
  const g = nextGoal(),
    r = Math.min(100, (data.plays / g.target) * 100)
  return `<a class="panel goal-preview" href="#goals"><div class="between"><h2>${icon('Trophy', 20)} Next milestone</h2>${icon('ArrowUpRight', 19)}</div>
 <div class="goal-inner">${ring(r)}<div><strong class="numeral">${fmt(g.target)}</strong><div>Catalog plays</div><small>${r === 100 ? 'Milestone reached' : fmt(g.target - data.plays) + ' to go'}</small></div></div></a>`
}
function chartMix() {
  const bins = distribution(data.tracks),
    total = bins.reduce((s, b) => s + b.count, 0)
  let off = 0
  return `<section class="panel mix">${head('Catalog reach', more('analytics', 'Explore'))}
 <div class="mix-body"><div class="donut"><svg viewBox="0 0 120 120" aria-hidden="true">${bins
   .map(({ count }, i) => {
     const r = total ? (count / total) * 100 : 0,
       offset = off
     off += r
     return r
       ? `<circle data-act="band" data-val="${i}" class="c${i}" pathLength="100" cx="60" cy="60" r="51" stroke-dashoffset="${-offset}" stroke-dasharray="${Math.max(0.1, r - 0.75)} 100"/>`
       : ''
   })
   .join('')}</svg><div><strong class="numeral">${total}</strong><small>Tracks</small></div></div>
 <div class="legend">${bins.map((b, i) => `<button data-act="band" data-val="${i}"><i class="c${i}"></i><span>${b.label} plays</span><b>${b.count}</b></button>`).join('')}</div></div></section>`
}
function topTracks(tracks, titleText = 'Top tracks', latest = false) {
  return `<section class="panel top-tracks">${head(titleText, more('music'))}
 ${
   tracks.length
     ? `<div class="rank-row column-head"><span>#</span><span>Track</span><span>${latest ? 'Date' : 'Plays'}</span><span>Likes</span><span>Rate</span></div>
 ${tracks.map((t, i) => `<a class="rank-row" href="${rowLink(t)}"><span>${String(i + 1).padStart(2, '0')}</span><span class="track-name">${cover(t)}${title(t)}</span><b>${latest ? release(t) : fmt(t.plays)}</b><span>${fmt(t.likes)}</span><span>${percent(t.rate)}</span></a>`).join('')}`
     : empty(
         'Waiting for release dates',
         'Dates will appear after a sync that includes release or upload metadata.',
         'CalendarDays',
       )
 }</section>`
}
function suggestions() {
  const windowDays = route === 'home' ? 30 : days
  const { lead, strong, promo, low, median } = reports(data, windowDays)
  const insight = (i, heading, t, explain) =>
    `<a class="idea" href="${rowLink(t)}"><span class="tile">${icon(i)}</span><div><small>${heading}</small>${title(t)}<p>${explain}</p></div>${icon('ChevronRight', 16)}</a>`
  const audience = period(data.history, 'followers', windowDays),
    net = change(audience, 'followers')
  return `<section class="panel ideas">${head('Artist intelligence', icon('Sparkles'))}
 ${lead ? insight('TrendingUp', 'Most measured growth', lead, `+${fmt(lead.delta)} plays between the first and last readings in this window.`) : ''}
 ${strong ? insight('Heart', 'Highest engagement', strong, `${percent(strong.rate)} interactions per play. Leads tracks with at least 100 plays.`) : ''}
 ${promo ? insight('Radio', 'Promote again', promo, `${percent(promo.rate)} engagement beats the ${percent(data.rate)} catalog rate, with below-average plays. Try a new clip.`) : ''}
 ${low ? insight('Lightbulb', 'Review this release', low, `${fmt(low.plays)} plays, under half the ${median.toLocaleString('en-US')} median among uploads aged 7–37 days. Review the rollout.`) : ''}
 <p class="footnote">${net !== null ? `${signed(net)} followers from ${stamp(audience[0].t)} to ${stamp(audience.at(-1).t)}.` : 'Collecting readings for follower changes.'} ${!lead ? 'No positive track growth measured in this window yet.' : ''}</p></section>`
}
function home() {
  const h = period(data.history, 'plays', 30),
    delta = change(h)
  return `<div class="home-grid">
 <section class="hero panel"><div class="hero-label">${cloud}Public catalog plays</div><div class="big numeral">${fmt(data.plays)}</div>
 <div class="byline"><b>theyfwnate</b><i></i>${fmt(data.tracks.length)} published tracks</div>
 <a href="#analytics" class="pill">${icon('ChartNoAxesCombined', 18)}View analytics ${icon('ArrowUpRight', 16)}</a>
 </section>${nextCard()}${metrics()}
 ${topTracks(sorted(data.tracks).slice(0, 5))}
 <div class="stack">${chartMix()}<section class="panel pulse">${head('Recent growth', icon('Activity'))}
 ${delta === null ? '<p>Collecting history. The next sync will provide a second reading for comparison.</p>' : `<strong class="numeral">${signed(delta)} plays</strong><p>Since ${stamp(h[0].t)} · public catalog</p>`}</section></div>
 ${topTracks(sorted(data.tracks, 'date').filter(dated).slice(0, 4), 'Latest releases', true)}${suggestions()}</div>`
}

function activity(rows, key, track = false) {
  const points = period(rows, key, days, data.t),
    past = days ? period(rows, key, days, data.t - days * DAY) : []
  const prior = change(past, key)
  return `<section class="panel graph"><div class="between wrap"><h2>${cap(key)} history</h2>${ranges(days)}</div>${graph(rows, key, days, data.t)}
 ${days ? `<p class="footnote">Previous ${days === 1 ? '24 hours' : days + ' days'} · ${prior == null ? 'Awaiting two readings' : signed(prior) + ' ' + key + ' from ' + stamp(past[0].t) + ' to ' + stamp(past.at(-1).t)}</p>` : ''}
 ${!track && points.length > 1 ? '<small>Drag across the chart or use the arrow keys to inspect readings.</small>' : ''}</section>`
}
function comparison() {
  const list = sorted(data.tracks)
  const pair = [0, 1].map((i) => list.find((t) => t.key === compare[i]) || list[i]).filter(Boolean)
  if (pair.length < 2) return ''
  return `<section class="panel compare">${head('Compare tracks', icon('ChartColumn'))}
 <div class="two">${pair.map((t, i) => `<label>Track ${i === 0 ? 'A' : 'B'}<select data-compare="${i}">${list.map((x, n) => option(x.key, `${n + 1}. ${x.title}`, t.key)).join('')}</select></label>`).join('')}</div>
 ${['plays', 'likes', 'comments', 'reposts', 'rate', 'growth']
   .map((k) => {
     const [a, b] = pair.map((t) => (k === 'growth' ? change(period(t.series, 'plays', days, data.t)) : t[k]))
     const max = Math.max(a, b, 1)
     const f = k === 'rate' ? percent : k === 'growth' ? signed : fmt
     return `<div class="versus"><div class="between"><b>${f(a)}</b><small>${k === 'rate' ? 'Engagement' : k === 'growth' ? 'Play change' : cap(k)}</small><b>${f(b)}</b></div>
 ${k !== 'growth' ? `<div class="two"><div class="bar"><i style="width:${(a / max) * 100}%"></i></div><div class="bar"><i style="width:${(b / max) * 100}%"></i></div></div>` : ''}</div>`
   })
   .join('')}</section>`
}
function analytics() {
  const mix = fields.slice(2),
    n = mix.reduce((s, k) => s + data[k], 0)
  return `<div class="stack"><div class="between wrap"><p>Public catalog <span class="muted"> · Select a metric</span></p><div class="actions">${btn('csv', 'Download', 'History CSV', '', 'history')}${btn('csv', 'Download', 'Tracks CSV', '', 'tracks')}</div></div>
 ${metrics(fields, data, true)}${activity(data.history, metric)}${reachChart()}
 <div class="two columns">${comparison()}<div class="stack">${chartMix()}<section class="panel">${head('Engagement', `<strong class="accent">${percent(data.rate)}</strong>`)}
 ${mix.map((k) => `<div class="share"><span>${cap(k)}</span><div class="bar"><i style="width:${n ? (100 * data[k]) / n : 0}%"></i></div><b>${fmt(data[k])}</b></div>`).join('')}<p class="footnote">Engagement = (likes + comments + reposts) ÷ plays. Bars show the share of interactions.</p></section></div></div>
 <div class="two columns">${topTracks(sorted(data.tracks).slice(0, 6), 'Best performing')}${suggestions()}</div></div>`
}
const sortOptions = {
  plays: 'Most plays',
  likes: 'Likes',
  comments: 'Comments',
  reposts: 'Reposts',
  rate: 'Engagement',
  title: 'Title A–Z',
  date: 'Newest',
}
const filters = {
  all: 'All tracks',
  '1k': '1,000+ plays',
  reposted: 'Reposted',
  comments: 'With comments',
  dated: 'With dates',
  art: 'With covers',
}
function music() {
  const select = (id, label, list, v) =>
    `<select id="${id}" aria-label="${label}">${Object.entries(list)
      .map(([key, name]) => option(key, name, v))
      .join('')}</select>`
  return `<section class="panel library"><div class="tools"><label class="search">${icon('Search', 20)}<input id="track-search" type="search" aria-label="Search tracks" placeholder="Search your music" value="${esc(query)}" autocomplete="off"></label>
 ${select('track-sort', 'Sort tracks', sortOptions, order)}${select('filter', 'Filter tracks', filters, filter)}
 <div class="seg">${['List', 'LayoutGrid'].map((i, n) => `<button aria-label="${n ? 'Grid' : 'List'} view" aria-pressed="${prefs().grid === !!n}" data-act="layout" data-val="${n}">${icon(i)}</button>`).join('')}</div></div>
 <div id="results">${results()}</div></section>`
}
function results() {
  let rows = library(data.tracks, query, order, filter)
  const b = band === null ? null : distribution(data.tracks)[band]
  if (b) rows = rows.filter((t) => isCount(t.plays) && t.plays >= b.min && t.plays < b.max)
  const stats = (t, k) =>
    `<span class="cell"><small>${k === 'rate' ? 'Engagement' : cap(k)}</small>${k === 'rate' ? percent(t.rate) : fmt(t[k])}</span>`
  return `<div class="between result-info"><small role="status">${rows.length} of ${data.tracks.length} tracks${b ? ' · ' + b.label + ' plays' : ''}</small>${query || b || filter !== 'all' ? btn('clear', 'X', 'Clear filters', 'ghost') : btn('csv', 'Download', 'Tracks CSV', 'ghost', 'tracks')}</div>
 ${
   rows.length
     ? `<div class="${prefs().grid ? 'covers' : 'rows'}"><div class="song column-head">${['Track', 'Release / upload', 'Plays', 'Likes', 'Comments', 'Reposts', 'Engagement'].map((k) => `<span>${k}</span>`).join('')}</div>
 ${rows.map((t) => `<a class="song" href="${rowLink(t)}"><span class="track-name">${cover(t)}${title(t)}</span><span class="released">${release(t)}</span>${['plays', 'likes', 'comments', 'reposts', 'rate'].map((k) => stats(t, k)).join('')}${icon('ChevronRight', 17)}</a>`).join('')}</div>`
     : empty('No tracks found', 'Try a different title or filter.', 'Search')
 }`
}
function detail() {
  const t = data.tracks.find((x) => x.key === trackKey)
  if (!t)
    return `<section class="panel">${empty('Track unavailable', 'This track is missing from the latest catalog.')}${more('music', 'Back to music')}</section>`
  const url = safeURL(t.url)
  return `<div class="stack"><div class="between"><a class="subtle" href="#music">${icon('ArrowLeft')}Your music</a>${btn('csv', 'Download', 'Track CSV', '', 'track')}</div>
 <section class="panel record">${cover(t)}<div><small>theyfwnate · ${t.release_date ? 'Released' : t.created_at ? 'Uploaded' : 'Date unavailable'} ${dated(t) ? release(t) : ''}</small><h2>${esc(t.title)}</h2>
 <div class="actions"><b>${fmt(t.plays)} plays</b> · ${percent(t.rate)} engagement</div>${url ? link(url, 'Open track on SoundCloud') : link(PROFILE + '/tracks', 'Artist catalog on SoundCloud')}</div></section>
 ${metrics(['plays', 'likes', 'comments', 'reposts'], t)}${activity(t.series, 'plays', true)}
 <section class="panel">${head('Catalog position')}<p>Ranked #${1 + data.tracks.filter((x) => x.plays > t.plays).length} by plays · ${data.plays && isCount(t.plays) ? percent((t.plays * 100) / data.plays) : '—'} of public plays.</p>${btn('versus', 'ChartColumn', 'Compare with another track', '', '' + t.key)}</section></div>`
}
function milestone(g, value, manualMode = false) {
  const { target, key } = g
  const r = isCount(value) ? Math.min(100, (value / target) * 100) : 0
  const index = manualMode ? -1 : local.custom.findIndex((x) => x.key === key && x.target === target)
  const projected = manualMode ? null : estimate(data.history, key, target)
  return `<section class="panel milestone ${r === 100 ? 'achieved' : ''}"><div class="between"><span class="tile">${icon(r === 100 ? 'Trophy' : key === 'plays' ? 'AudioLines' : 'Users')}</span>
 ${r === 100 ? btn('celebrate', 'Sparkles', 'Reached', 'ghost', target + ' ' + key) : `<b>${r.toFixed(1)}%</b>`}${index >= 0 ? btn('deleteGoal', 'Trash2', 'Remove custom goal', 'ghost square', index) : ''}</div>
 <h2>${fmt(target)} ${key}</h2><progress aria-label="${target} ${key}" max="100" value="${r}"></progress>
 <div class="between"><small>${r === 100 ? '100% complete' : isCount(value) ? fmt(target - value) + ' remaining' : 'Awaiting a reading'}</small><small>${fmt(value)} now</small></div>
 ${projected ? `<p>At this pace · ${date(projected)}</p>` : ''}</section>`
}
function goalsPage() {
  return `<div class="stack"><div class="between wrap"><p>Public catalog · ${fmt(data.plays)} plays · ${fmt(data.followers)} followers</p>${btn('addGoal', 'Plus', 'Add goal', 'primary')}</div>
 <div class="goal-grid">${userGoals(local)
   .map((g) => milestone(g, data[g.key]))
   .join('')}</div>
 <p>Projections require at least eight measured days in the last month, a recent reading, consistent coverage and positive growth. Play forecasts also require a stable track count. Estimates beyond three years are hidden.</p></div>`
}
function due() {
  return local.plans.filter((p) => p.remind && p.remind <= dateKey() && p.date >= dateKey())
}
function releases() {
  const start = new Date(month.getFullYear(), month.getMonth(), 1),
    end = new Date(month.getFullYear(), month.getMonth() + 1, 0)
  const plans = [...local.plans].sort((a, b) => a.date.localeCompare(b.date))
  const soon = plans.filter((p) => p.date >= dateKey()),
    past = plans.filter((p) => p.date < dateKey()).reverse()
  function card(p) {
    return `<button class="plan" data-act="editPlan" data-val="${p.id}">${p.art ? `<img src="${p.art}" width="56" height="56" alt="">` : `<span class="tile">${icon('Music2')}</span>`}<span><b>${esc(p.title)}</b><small>${date(p.date)} · ${p.done.length}/${tasks.length} done</small>${p.remind ? `<small>Reminder · ${date(p.remind)}</small>` : ''}</span>${icon('ChevronRight')}</button>`
  }
  return `<div class="stack"><div class="between wrap">${localNotice}${btn('addPlan', 'Plus', 'Plan release', 'primary')}</div>
 ${due().length ? `<section class="panel">${head('Reminders', icon('Bell'))}${due().map(card).join('')}</section>` : ''}
 <div class="two columns"><section class="panel calendar">${head(start.toLocaleDateString('en-US', { month: 'long', year: 'numeric' }), `<div class="actions">${btn('month', 'ChevronLeft', 'Previous month', 'square ghost', '-1')}${btn('month', 'ChevronRight', 'Next month', 'square ghost', '1')}</div>`)}
 <div class="cal-grid">${['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'].map((n) => `<small>${n}</small>`).join('')}${'<span></span>'.repeat(start.getDay())}${Array.from(
   { length: end.getDate() },
   (_, i) => {
     const d = dateKey(new Date(start.getFullYear(), start.getMonth(), i + 1)),
       items = plans.filter((p) => p.date === d)
     return `<button data-act="${items.length ? 'day' : 'addPlan'}" data-val="${d}" aria-label="${date(d)} · ${items.length ? items.length + ' releases' : 'Plan release'}" class="${dateKey() === d ? 'today' : ''} ${items.length ? 'booked' : ''}">${i + 1}</button>`
   },
 ).join('')}</div><p>Choose a date to plan a drop. Orange dots mark scheduled releases.</p></section>
 <div class="stack"><section class="panel">${head('Upcoming releases')}${soon.length ? soon.map(card).join('') : empty('Your calendar is open', 'Add a song, artwork, credits, checklist and promo plan.', 'CalendarPlus')}</section>
 ${past.length ? `<section class="panel">${head('Past dates')}${past.map(card).join('')}</section>` : ''}</div></div>
 <p>Reminders appear in ASCENSION when you open the app. Export a saved release to your calendar for device alerts. ${more('settings', 'Backup & restore')}</p></div>`
}
function planForm(id, day) {
  const p = local.plans.find((x) => x.id === id) || {
    id: '',
    title: '',
    date: day || dateKey(),
    remind: '',
    art: '',
    notes: '',
    campaign: '',
    collab: '',
    done: [],
  }
  artData = p.art
  openModal(
    p.id ? 'Edit release' : 'Plan a release',
    `<form id="plan" data-id="${p.id}"><label>Song title<input name="title" required maxlength="140" value="${esc(p.title)}"></label>
 <div class="two"><label>Release date<input type="date" name="date" required value="${p.date}"></label><label>Reminder<input type="date" name="remind" value="${p.remind}"></label></div>
 <label>Cover artwork · saved as a thumbnail<input type="file" id="art-upload" accept="image/jpeg,image/png,image/webp"></label><div id="preview"></div>
 <fieldset><legend>Release checklist</legend>${tasks.map((t, i) => `<label class="check"><input type="checkbox" name="done" value="${i}" ${p.done.includes(i) ? 'checked' : ''}>${t}</label>`).join('')}</fieldset>
 ${[
   ['collab', 'Collaborators & credits'],
   ['campaign', 'Promo campaign'],
   ['notes', 'Personal notes'],
 ]
   .map(
     ([k, l]) => `<label>${l}<textarea name="${k}" rows="2" maxlength="8000">${esc(p[k])}</textarea></label>`,
   )
   .join('')}
 <div class="between wrap">${p.id ? btn('deletePlan', 'Trash2', 'Delete', 'ghost', id) + btn('ics', 'CalendarDays', 'Export saved date', 'ghost', id) : ''}<button class="primary">Save release</button></div></form>`,
  )
  preview()
}
function preview() {
  $('#preview').innerHTML = artData
    ? `<img width="72" height="72" src="${artData}" alt="Saved artwork">${btn('removeArt', 'X', 'Remove cover', 'ghost')}`
    : ''
}

function insights() {
  const lifetime = range === 'lifetime'
  const history = manual.filter((e) => e.range === range),
    latest = history.at(-1)
  const delta = lifetime ? change(history.slice(-2)) : null
  return `<div class="stack"><div class="between wrap">${localNotice}${link(INSIGHTS, 'Official SoundCloud Insights')}</div>
 <div class="two columns"><section class="panel">${head('Log your play total')}
 <p>Copy the number and matching range from your private Insights. These entries stay separate from public catalog metrics.</p>
 <form id="log-total"><label>Date range<select id="play-range">${Object.entries(manualLabels)
   .map(([k, l]) => option(k, l, range))
   .join('')}</select></label>
 <label>Plays<input id="play-total" name="plays" inputmode="numeric" autocomplete="off" maxlength="24" required></label>
 <button class="primary" ${manualError ? 'disabled' : ''}>Save reading</button></form></section>
 <section class="panel">${head(manualLabels[range] + ' · manually logged')}<strong class="numeral big" id="plays">${fmt(latest?.plays)}</strong>
 <p id="growth">${lifetime ? (delta !== null ? `Since previous entry · ${signed(delta)} plays` : 'Save two lifetime entries to measure change.') : 'Rolling totals exclude older days. They don’t count toward lifetime growth or goals.'}</p>
 ${
   lifetime && latest
     ? `<p>${[1, 7, 30]
         .map((d) => {
           const base = history.findLast((p) => p.t <= latest.t - d * DAY)
           return (
             d +
             'd · ' +
             (base ? signed(latest.plays - base.plays) + ' since ' + stamp(base.t) : 'awaiting history')
           )
         })
         .join('<br>')}</p>`
     : ''
 }</section></div>
 ${
   lifetime && latest
     ? `<h2>Manual lifetime milestones</h2><div class="goal-grid">${userGoals(local)
         .filter((g) => g.key === 'plays')
         .map((g) => milestone(g, latest.plays, true))
         .join('')}</div>`
     : ''
 }
 <section class="panel">${head('Reading history', btn('csv', 'Download', 'Insights CSV', 'ghost', 'manual'))}<div id="entries">${
   manual.length
     ? [...manual]
         .reverse()
         .map(
           (e) =>
             `<div class="between entry"><b>${fmt(e.plays)} plays</b><span>${manualLabels[e.range] || 'Range unknown'}</span><small>${stamp(e.t)}</small></div>`,
         )
         .join('')
     : '<p>No entries in this browser yet.</p>'
 }</div></section></div>`
}
function profile() {
  const menu = (k, desc) =>
    `<a class="idea" href="#${k}"><span class="tile">${icon(routes[k][0])}</span><div><b>${routes[k][2] || routes[k][1]}</b><p>${desc}</p></div>${icon('ChevronRight')}</a>`
  return `<div class="stack"><section class="panel record profile">${avatar()}<div><small>ASCENSION / ARTIST</small><h2>theyfwnate</h2>${link(PROFILE, 'View SoundCloud profile')}</div></section>
 <div class="two columns"><section class="panel">${head('Artist workspace')}${menu('releases', 'Calendar, notes, covers & campaigns')}${menu('insights', 'Private readings from SoundCloud')}${menu('settings', 'Appearance, installation, sync & backups')}</section>
 <section class="panel">${head('Public catalog', cloud)}<p>${fmt(data?.tracks.length)} tracks · ${fmt(data?.plays)} plays · ${fmt(data?.followers)} followers</p><p>Totals cover public tracks returned by SoundCloud. Removed or private songs can cause differences from official Insights.</p>${link(INSIGHTS, 'Open private Insights')}<p>${data ? 'Last successful sync · ' + stamp(data.t) : 'No snapshot loaded'}</p></section></div></div>`
}
function settings() {
  const toggle = (k, label) =>
    `<label class="setting">${label}<input type="checkbox" role="switch" data-pref="${k}" ${prefs()[k] ? 'checked' : ''}></label>`
  return `<div class="stack"><div class="two columns"><section class="panel">${head('Synchronization', icon('RefreshCw'))}<h3>${status()}</h3>
 <p>Last successful API sync · ${data ? stamp(data.t) : 'Unavailable'}<br>Source · ${source || 'Waiting'}<br>Last checked · ${lastCheck ? stamp(lastCheck) : 'Waiting'}</p>
 <p>Refresh fetches the published snapshot. For a new collection, open GitHub Actions and choose Run workflow on main. Scheduled runs target :17 and :47 when enabled. GitHub may delay them.</p>
 <div class="actions">${btn('refresh', 'RefreshCw', 'Refresh snapshot')}${link(ACTIONS, 'Run sync on GitHub')}</div>
 <p>Check Actions if the snapshot is stale. If authentication was rejected, correct the repository secrets before manually running once. No credentials belong in this app.</p></section>
 <section class="panel">${head('Appearance', icon('Sun'))}
 ${toggle('contrast', 'Higher contrast') + toggle('motion', 'Interface motion') + toggle('compact', 'Compact desktop sidebar') + toggle('grid', 'Grid library')}
 <div class="setting">Custom milestones ${more('goals', 'Manage')}</div>
 <div class="setting">Manual Insights ${more('insights', 'Log plays')}</div></section>
 <section class="panel">${head('Privacy & backup', icon('Lock'))}
 ${toggle('private', 'Hide planner and log until revealed') + toggle('images', 'Load public SoundCloud images')}
 <p>Plans, reminders, covers, custom goals, Insights and preferences stay in this browser. They don’t sync between devices. Hiding is for screen privacy only. Storage is unencrypted and shared with other pages on this origin. Clearing site data removes it.</p>
 <p>Save a private backup before changing browsers. Import merges entries and plans and restores preferences. Keep the file private.</p>
 <div class="actions">${btn('backup', 'Download', 'Save backup')}${btn('restore', 'Upload', 'Import backup')}<input hidden id="restore-file" type="file" accept="application/json,.json"></div>
 <p>${link(INSIGHTS, 'Official Insights')}</p></section>
 <section class="panel">${head('ASCENSION 3.0', icon('Smartphone'))}<p>${matchMedia('(display-mode: standalone)').matches || navigator.standalone ? 'Running as an installed app.' : 'iPhone · Open in Safari, tap Share, then Add to Home Screen. On desktop use the install option in Chrome or Edge.'}</p>
 <p>Previously loaded public statistics are available offline when cached. Artwork may need a connection.</p>
 <div class="actions">${installEvent ? btn('install', 'ArrowDownToLine', 'Install app', 'primary') : ''}${btn('checkUpdate', 'RefreshCw', 'Check for updates')}</div><h3>Desktop shortcuts</h3><p>Alt + 1–5 · Home, Analytics, Music, Goals, Profile<br>/ · Search tracks &nbsp; B · Toggle sidebar<br>R · Refresh snapshot &nbsp; Esc · Close dialog</p>
 <div class="actions">${btn('csv', 'Download', 'Tracks CSV', '', 'tracks')}${btn('csv', 'Download', 'History CSV', '', 'history')}</div></section></div></div>`
}
function render() {
  chrome()
  const guarded = ['insights', 'releases'].includes(route) && prefs().private && !reveal
  let html
  if (guarded)
    html = `<section class="panel">${empty('Hidden on this screen', 'Reveal your local workspace until you leave this screen.', 'EyeOff')}${btn('reveal', 'Eye', 'Reveal workspace')}</section>`
  else if (!data && !['settings', 'profile', 'insights', 'releases'].includes(route))
    html = busy
      ? `<div class="loading" role="status">${brand}<small>Opening your catalog…</small></div>`
      : `<section class="panel">${empty('Snapshot unavailable', 'Check your connection or the latest GitHub Actions run. Your local workspace is still available.', 'WifiOff')}<div class="actions">${btn('refresh', 'RefreshCw', 'Try again')}${more('settings', 'Sync details')}${more('insights', 'Manual Insights')}</div></section>`
  else
    html = { home, analytics, music, track: detail, goals: goalsPage, profile, settings, releases, insights }[
      route
    ]()
  content.innerHTML =
    heading() +
    (manualError || localError
      ? '<p class="notice">Some local data could not be read. Existing records have been left in place.</p>'
      : '') +
    (failure ? '<p class="notice">' + failure + ' ' + more('settings', 'Sync details') + '</p>' : '') +
    (source === 'cached' && data
      ? '<p class="notice">Showing the last saved snapshot. The published source is unavailable or older.</p>'
      : '') +
    html +
    `<footer><div>${data ? 'Public SoundCloud catalog · ' + stamp(data.t) : 'ASCENSION · theyfwnate'}</div>${link(INSIGHTS, 'Private Insights')}</footer>`
  bindPlot()
  bindReach()
  document.querySelectorAll('[data-act="refresh"]').forEach((b) => (b.disabled = busy))
}
function navigate() {
  const [k, id] = location.hash.slice(1).split('/')
  if (modal.open) modal.close()
  route = Object.hasOwn(routes, k) ? k : 'home'
  trackKey = id
  reveal = false
  render()
  scrollTo(0, 0)
  content.focus({ preventScroll: true })
  content.classList.remove('enter')
  requestAnimationFrame(() => content.classList.add('enter'))
}
function openModal(heading, body) {
  modal.innerHTML = `<div class="between section-head"><h2 id="modal-title">${esc(heading)}</h2>${btn('close', 'X', 'Close', 'square ghost')}</div>${body}`
  if (!modal.open) modal.showModal()
  modal.scrollTop = 0
}
function celebration(label) {
  openModal(
    'Milestone reached',
    `<div class="celebration">${icon('Trophy', 68)}<h2>${esc(label)}</h2><p>theyfwnate · ASCENSION</p>${btn('close', 'Check', 'Done', 'primary')}</div>`,
  )
}
async function readCache() {
  try {
    const cache = await caches.open(CACHE),
      response = await cache.match('./stats.json')
    if (response) {
      data = snapshot(await response.json())
      source = 'cached'
    }
  } catch {}
}
async function syncStatus(deployed) {
  const messages = {
    auth: 'SoundCloud rejected authentication. Automatic requests are paused until a successful manual run.',
    limited: 'SoundCloud rate limit reached. Collection is paused for a day.',
    unavailable: 'The latest collection failed. Showing the last successful snapshot.',
  }
  const controller = new AbortController(),
    id = setTimeout(() => controller.abort(), 4500)
  try {
    const res = await fetch(deployed ? RAW.replace('stats.json', 'sync-state.json') : './sync-state.json', {
      cache: 'no-store',
      credentials: 'omit',
      signal: controller.signal,
    })
    if (res.ok) {
      const state = await res.json()
      return { ...state, description: Object.hasOwn(messages, state.state) ? messages[state.state] : '' }
    }
  } catch {
  } finally {
    clearTimeout(id)
  }
  return null
}
async function refresh(manualRequest = false) {
  if (busy) return
  busy = true
  const prior = data
  if (!data && !['insights', 'settings', 'releases', 'profile'].includes(route)) render()
  document.querySelectorAll('[data-act="refresh"]').forEach((b) => {
    b.disabled = true
    b.classList.add('spin')
  })
  let ok = false
  if (navigator.onLine) {
    const deployed = location.hostname === 'nate858242.github.io'
    const statusRequest = syncStatus(deployed)
    for (const [url, label] of deployed
      ? [
          [RAW, 'GitHub main'],
          ['./stats.json', 'GitHub Pages'],
        ]
      : [['./stats.json', 'Published snapshot']]) {
      const controller = new AbortController(),
        timer = setTimeout(() => controller.abort(), 10000)
      try {
        const res = await fetch(url, { cache: 'no-store', credentials: 'omit', signal: controller.signal })
        if (!res.ok) continue
        const raw = await res.json(),
          next = snapshot(raw)
        if (prior && next.t < prior.t) continue
        data = next
        source = label
        ok = true
        try {
          await (
            await caches.open(CACHE)
          ).put(
            './stats.json',
            new Response(JSON.stringify(raw), { headers: { 'Content-Type': 'application/json' } }),
          )
        } catch {}
        break
      } catch {
      } finally {
        clearTimeout(timer)
      }
    }
    const check = await statusRequest
    failure = check?.attempt > (data?.t || 0) ? check.description : ''
  }
  if (!ok) source = data ? 'cached' : ''
  lastCheck = Date.now()
  busy = false
  // Never replace an active entry form during a background refresh.
  if (route === 'insights' && $('#play-total')?.value) chrome()
  else if (route === 'music' && document.activeElement?.id === 'track-search') {
    chrome()
    $('#results').innerHTML = results()
  } else render()
  if (manualRequest)
    toast(
      ok
        ? prior?.t === data.t
          ? 'Already on the latest published snapshot.'
          : 'Published snapshot refreshed.'
        : data
          ? 'Source unavailable. Kept the last good snapshot.'
          : 'Snapshot unavailable.',
    )
  if (ok && prior && !modal.open) {
    const crossed = userGoals(local).filter(
      (g) => isCount(prior[g.key]) && prior[g.key] < g.target && data[g.key] >= g.target,
    )
    if (crossed.length) celebration(crossed.map((g) => fmt(g.target) + ' ' + g.key).join(' · '))
  }
}
function download(name, body, type) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([body], { type }))
  a.download = 'ASCENSION-' + name
  document.body.append(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(a.href), 30000)
}
function report(type) {
  if (type !== 'manual' && !data) return toast('Load a catalog snapshot first.')
  const iso = (t) => new Date(t).toISOString()
  let rows
  if (type === 'manual')
    rows = [
      ['Recorded UTC', 'Range', 'Plays'],
      ...manual.map((p) => [iso(p.t), manualLabels[p.range] || 'Range unknown', p.plays]),
    ]
  if (type === 'history')
    rows = [
      ['Sync UTC', ...fields, 'Tracks'],
      ...data.history.map((p) => [iso(p.t), ...fields.map((k) => p[k]), p.count]),
    ]
  if (type === 'tracks')
    rows = [
      [
        'Sync UTC',
        'ID',
        'Title',
        'Release',
        'Upload',
        'Plays',
        'Likes',
        'Comments',
        'Reposts',
        'Engagement %',
        'SoundCloud',
      ],
      ...data.tracks.map((t) => [
        iso(data.t),
        t.id,
        t.title,
        t.release_date,
        t.created_at,
        t.plays,
        t.likes,
        t.comments,
        t.reposts,
        t.rate,
        safeURL(t.url),
      ]),
    ]
  if (type === 'track') {
    const t = data.tracks.find((t) => t.key === trackKey)
    rows = [['Sync UTC', 'Title', 'Plays'], ...t.series.map((p) => [iso(p.t), t.title, p.plays])]
  }
  download(type + '.csv', csv(rows), 'text/csv;charset=utf-8')
}

function setPrefs(patch) {
  if (save({ prefs: { ...prefs(), ...patch } })) render()
}
function go(k) {
  if (location.hash === '#' + k) navigate()
  else location.hash = k
}
document.addEventListener('click', async (e) => {
  const button = e.target.closest('[data-act]')
  if (!button) return
  const { act, val } = button.dataset
  switch (act) {
    case 'collapse':
      setPrefs({ compact: !prefs().compact })
      break
    case 'refresh':
      refresh(true)
      break
    case 'layout':
      setPrefs({ grid: val === '1' })
      break
    case 'metric':
      metric = val
      render()
      $('.swipe [aria-pressed=true]')?.scrollIntoView({ block: 'nearest', inline: 'center' })
      break
    case 'days': {
      const prev = $('.swipe')?.scrollLeft
      days = Number(val)
      render()
      if (prev) $('.swipe').scrollLeft = prev
      break
    }
    case 'band':
      band = Number(val)
      query = ''
      filter = 'all'
      go('music')
      break
    case 'clear':
      query = ''
      filter = 'all'
      band = null
      render()
      break
    case 'csv':
      report(val)
      break
    case 'versus':
      compare = [val, sorted(data.tracks).find((t) => t.key !== val)?.key]
      go('analytics')
      setTimeout(() => $('.compare')?.scrollIntoView({ block: 'center' }), 100)
      break
    case 'celebrate':
      celebration(val.replace(/^\d+/, (v) => fmt(+v)))
      break
    case 'close':
      modal.close()
      break
    case 'addGoal':
      openModal(
        'Custom goal',
        `<form id="goal"><label>Metric<select name="metric"><option value="plays">Public plays</option><option value="followers">Followers</option></select></label><label>Target<input name="target" required inputmode="numeric" maxlength="24"></label><button class="primary">Save goal</button></form>`,
      )
      break
    case 'deleteGoal':
      if (confirm('Remove this custom goal?') && save({ custom: local.custom.filter((g, i) => i !== +val) }))
        render()
      break
    case 'month':
      month = new Date(month.getFullYear(), month.getMonth() + Number(val), 1)
      render()
      break
    case 'addPlan':
      planForm('', val)
      break
    case 'editPlan':
      planForm(val)
      break
    case 'day':
      openModal(
        date(val),
        `<div class="stack">${local.plans
          .filter((p) => p.date === val)
          .map((p) => btn('editPlan', 'Pencil', p.title, '', p.id))
          .join('')}${btn('addPlan', 'Plus', 'Another release', 'primary', val)}</div>`,
      )
      break
    case 'deletePlan':
      if (
        confirm('Delete this release and its notes from this browser?') &&
        save({ plans: local.plans.filter((p) => p.id !== val) })
      ) {
        modal.close()
        render()
      }
      break
    case 'ics':
      download('release.ics', calendar(local.plans.find((p) => p.id === val)), 'text/calendar;charset=utf-8')
      break
    case 'removeArt':
      artData = ''
      $('#art-upload').value = ''
      preview()
      break
    case 'reveal':
      reveal = true
      render()
      break
    case 'backup':
      try {
        download(
          'private-' + dateKey() + '.json',
          JSON.stringify({ format: 'ASCENSION/3', data: readLocal(), insights: readManual() }),
          'application/json',
        )
      } catch {
        toast('Backup failed. Existing data could not be read.')
      }
      break
    case 'restore':
      $('#restore-file').click()
      break
    case 'install':
      if (installEvent) {
        await installEvent.prompt()
        installEvent = null
        render()
      }
      break
    case 'update':
      if (updateWorker) {
        updateWorker.postMessage('activate')
        $('#update').hidden = true
      }
      break
    case 'later':
      $('#update').hidden = true
      break
    case 'checkUpdate':
      try {
        const reg = await navigator.serviceWorker.getRegistration()
        await reg.update()
        if (reg.waiting) offer(reg.waiting)
        else toast(reg.installing ? 'Downloading update…' : 'No newer version found.')
      } catch {
        toast('Update check unavailable. Check your connection.')
      }
      break
  }
})
document.addEventListener('input', (e) => {
  if (e.target.id === 'track-search') {
    query = e.target.value
    $('#results').innerHTML = results()
  }
  e.target.setCustomValidity?.('')
})
document.addEventListener('change', async (e) => {
  const el = e.target,
    v = el.value
  if (el.id === 'play-range') {
    range = v
    try {
      localStorage.setItem(MANUAL + '.range', range)
    } catch {}
    render()
  }
  if (el.id === 'track-sort' || el.id === 'filter') {
    if (el.id === 'track-sort') order = v
    else {
      filter = v
      band = null
    }
    $('#results').innerHTML = results()
  }
  if (el.dataset.compare != null) {
    compare = [...document.querySelectorAll('[data-compare]')].map((s) => s.value)
    $('.compare').outerHTML = comparison()
  }
  if (el.dataset.pref) setPrefs({ [el.dataset.pref]: el.checked })
  const file = el.files?.[0]
  if (el.id === 'restore-file' && file) {
    try {
      if (file.size > 12 * 1024 * 1024) throw Error()
      const obj = JSON.parse(await file.text())
      if (
        confirm(
          'Merge this private backup and restore its preferences? Existing readings and plans will be kept.',
        )
      ) {
        restore(obj)
        loadLocal()
        render()
        toast('Backup merged.')
      }
    } catch {
      toast('Import failed. Check the backup and available browser storage.')
    }
    el.value = ''
  }
  if (el.id === 'art-upload' && file) {
    artBusy = true
    const url = URL.createObjectURL(file)
    try {
      if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 12000000)
        throw Error()
      const img = new Image()
      img.src = url
      await img.decode()
      const canvas = document.createElement('canvas'),
        scale = Math.min(1, 360 / Math.max(img.width, img.height))
      canvas.width = Math.max(1, Math.round(img.width * scale))
      canvas.height = Math.max(1, Math.round(img.height * scale))
      canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height)
      if (el.isConnected) {
        artData = canvas.toDataURL('image/jpeg', 0.76)
        preview()
      }
    } catch {
      el.value = ''
      alert('Choose a JPG, PNG or WebP image under 12 MB.')
    } finally {
      URL.revokeObjectURL(url)
      artBusy = false
    }
  }
})
function invalid(el, message) {
  el.setCustomValidity(message)
  el.reportValidity()
}
document.addEventListener('submit', (e) => {
  e.preventDefault()
  const form = e.target,
    values = new FormData(form),
    v = Object.fromEntries(values)
  if (form.id === 'log-total') {
    const plays = parsePlays(v.plays)
    if (plays === null) return invalid($('#play-total'), 'Enter a whole play count, such as 100,100.')
    try {
      const entries = [...readManual(), { t: Date.now(), plays, range }]
      localStorage.setItem(MANUAL, JSON.stringify(entries))
      manual = entries
      render()
      toast('Saved ' + fmt(plays) + ' plays · ' + manualLabels[range])
    } catch {
      toast('Save failed. Your reading was not recorded.')
    }
  }
  if (form.id === 'goal') {
    const target = parsePlays(v.target)
    if (!target || userGoals(local).some((g) => g.key === v.metric && g.target === target))
      return invalid(form.elements.target, 'Enter a positive, new goal.')
    if (save({ custom: [...local.custom, { key: v.metric, target }] })) {
      modal.close()
      render()
    }
  }
  if (form.id === 'plan') {
    if (!v.title.trim()) return invalid(form.elements.title, 'Enter a song title.')
    if (v.remind > v.date) return invalid(form.elements.remind, 'Set the reminder on or before release day.')
    if (artBusy) return alert('Wait for the artwork to finish loading.')
    const p = {
      ...v,
      id: form.dataset.id || crypto.randomUUID(),
      art: artData,
      done: values.getAll('done').map(Number),
    }
    if (save({ plans: [...local.plans.filter((x) => x.id !== p.id), p] })) {
      month = new Date(v.date + 'T12:00')
      modal.close()
      render()
      toast('Release saved on this device.')
    } else alert('Release could not be saved. Check browser storage and other open tabs.')
  }
})
document.addEventListener(
  'error',
  (e) => {
    if (e.target.classList?.contains('photo')) e.target.remove()
  },
  true,
)
document.addEventListener('keydown', (e) => {
  if (modal.open || e.ctrlKey || e.metaKey || e.target.closest('input,textarea,select,[role=slider]')) return
  if (e.altKey && tabs[+e.key - 1]) {
    e.preventDefault()
    go(tabs[+e.key - 1])
    return
  }
  if (e.altKey) return
  if (e.key === '/') {
    e.preventDefault()
    go('music')
    setTimeout(() => $('#track-search')?.focus(), 80)
  }
  if (e.key === 'b') setPrefs({ compact: !prefs().compact })
  if (e.key === 'r') refresh(true)
})
// Update the visible age without polling SoundCloud or running in hidden tabs.
let ageTimer
function tickAge() {
  clearTimeout(ageTimer)
  if (document.hidden) return
  if (!busy) {
    const old = $('.head-tools .sync span'),
      mobile = $('.mobile-heading .sync')
    if (old) old.textContent = status()
    if (mobile) mobile.textContent = status()
    const stale =
      !data || !!failure || source === 'cached' || Date.now() - data.t > 10800000 || !navigator.onLine
    $('.head-tools .dot')?.classList.toggle('warn', stale)
    mobile?.classList.toggle('stale', stale)
    if (
      !modal.open &&
      navigator.onLine &&
      lastCheck &&
      Date.now() - lastCheck >= 600000 &&
      ['home', 'analytics', 'music', 'track', 'goals', 'profile'].includes(route)
    )
      refresh()
  }
  ageTimer = setTimeout(tickAge, 60000)
}
document.addEventListener('visibilitychange', tickAge)
let origin = null,
  pull = 0
window.addEventListener(
  'touchstart',
  (e) => {
    origin =
      !scrollY &&
      !modal.open &&
      e.touches.length === 1 &&
      !e.target.closest('input,select,textarea,.swipe,.line-chart')
        ? e.touches[0]
        : null
  },
  { passive: true },
)
window.addEventListener(
  'touchmove',
  (e) => {
    if (!origin || e.touches.length !== 1) return
    const t = e.touches[0],
      dy = t.clientY - origin.clientY
    if (scrollY > 0 || Math.abs(t.clientX - origin.clientX) > Math.abs(dy)) {
      origin = null
      pull = 0
      $('#pull').textContent = ''
      return
    }
    pull = Math.max(0, dy)
    if (pull > 15) {
      if (e.cancelable) e.preventDefault()
      $('#pull').textContent = pull >= 88 ? 'Release to refresh' : 'Pull to refresh'
    }
  },
  { passive: false },
)
function resetPull() {
  origin = null
  pull = 0
  $('#pull').textContent = ''
}
window.addEventListener('touchcancel', resetPull)
window.addEventListener('touchend', () => {
  if (pull >= 88) refresh(true)
  resetPull()
})
window.addEventListener('hashchange', navigate)
window.addEventListener('storage', (e) => {
  if ([MANUAL, LOCAL, null].includes(e.key) && !modal.open) {
    loadLocal()
    if (!document.activeElement?.matches('input,textarea')) render()
  }
})
window.addEventListener('offline', () => {
  chrome()
  tickAge()
})
window.addEventListener('online', () => refresh())
document.addEventListener('visibilitychange', () => {
  if (document.hidden && prefs().private && reveal && !modal.open) {
    reveal = false
    render()
  }
  if (!document.hidden && Date.now() - lastCheck > 300000 && !modal.open) refresh()
})
function offer(worker) {
  updateWorker = worker
  $('#update').hidden = false
}
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault()
  installEvent = e
  if (route === 'settings') render()
})
if ('serviceWorker' in navigator) {
  let controlled = !!navigator.serviceWorker.controller
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (controlled && updateWorker) location.reload()
    controlled = true
  })
  navigator.serviceWorker
    .register('./sw.js', { updateViaCache: 'none' })
    .then((reg) => {
      if (reg.waiting) offer(reg.waiting)
      reg.onupdatefound = () => {
        const w = reg.installing
        w.onstatechange = () => {
          if (w.state === 'installed' && navigator.serviceWorker.controller) offer(w)
        }
      }
    })
    .catch(() => toast('Offline installation unavailable in this browser.'))
}
loadLocal()
await readCache()
busy = true
navigate()
busy = false
refresh()
tickAge()

function reachChart() {
  const rows = sorted(data.tracks).filter((t) => isCount(t.plays))
  if (!rows.length) return ''
  return `<section class="panel reach-panel">${head('Plays by track', more('music', 'Library'))}
 <small>Public catalog · ranked by total plays. Drag or use the arrow keys to select a track.</small>
 <div class="reach-bars" role="slider" aria-label="Tracks ranked by plays" aria-valuenow="1" aria-valuemin="1" aria-valuemax="${rows.length}" tabindex="0">
 ${rows.map((t) => `<i aria-hidden="true" style="height:${(100 * t.plays) / Math.max(rows[0].plays, 1)}%"></i>`).join('')}</div>
 <div class="between"><small>#1</small><small>#${rows.length}</small></div><a class="reach-readout"></a></section>`
}
function bindReach() {
  const box = $('.reach-bars')
  if (!box) return
  const rows = sorted(data.tracks).filter((t) => isCount(t.plays)),
    out = $('.reach-readout')
  let index = -1
  function pick(i) {
    i = Math.max(0, Math.min(i, rows.length - 1))
    if (index === i) return
    box.children[index]?.classList.remove('on')
    index = i
    const t = rows[i]
    box.children[i].classList.add('on')
    box.setAttribute('aria-valuenow', i + 1)
    box.setAttribute('aria-valuetext', t.title + ', ' + fmt(t.plays) + ' plays')
    out.href = rowLink(t)
    out.innerHTML = `<small>#${i + 1}</small>${title(t)}<b>${fmt(t.plays)} plays</b>${icon('ChevronRight', 17)}`
  }
  box.onpointermove = box.onpointerdown = (e) => {
    const r = box.getBoundingClientRect()
    pick(Math.floor(((e.clientX - r.left) * rows.length) / r.width))
  }
  box.onkeydown = (e) => {
    const i = {
      ArrowRight: index + 1,
      ArrowDown: index + 1,
      ArrowUp: index - 1,
      ArrowLeft: index - 1,
      Home: 0,
      End: rows.length - 1,
    }[e.key]
    if (i != null) {
      e.preventDefault()
      pick(i)
    }
  }
  pick(0)
}
