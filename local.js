import { validTime, isCount, goals } from './tracker.js'
export const MANUAL = 'ascension.artist-tracker.manual.v1'
export const LOCAL = 'ascension.theyfwnate.v3'
export const defaults = {
  plans: [],
  custom: [],
  prefs: { compact: false, motion: true, private: false, images: true, grid: false, contrast: false },
}
export const tasks = [
  'Final master',
  'Cover art',
  'Credits & splits',
  'Distribution',
  'Promo clips',
  'Release post',
]
export const validEntry = (e) =>
  validTime(e?.t) && isCount(e.plays) && (!e.range || ['lifetime', '30d', 'unknown'].includes(e.range))
export function dateKey(date = new Date()) {
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0'),
  ].join('-')
}
function validDate(s) {
  return (
    typeof s === 'string' &&
    /^\d{4}-\d\d-\d\d$/.test(s) &&
    !isNaN(Date.parse(s)) &&
    new Date(s).toISOString().slice(0, 10) === s
  )
}
export function validate(data) {
  if (!Array.isArray(data?.custom) || !Array.isArray(data.plans) || !data.prefs) throw Error('Invalid backup')
  const custom = data.custom.map(({ key, target }) => {
    if (!['plays', 'followers'].includes(key) || !isCount(target) || !target) throw Error('Invalid goal')
    return { key, target }
  })
  const plans = data.plans.map(({ id, title, date, remind, art, notes, campaign, collab, done }) => {
    if (
      typeof id !== 'string' ||
      !/^[a-zA-Z0-9-]{1,80}$/.test(id) ||
      !validDate(date) ||
      (remind !== '' && !validDate(remind)) ||
      ![title, notes, campaign, collab, art].every((s) => typeof s === 'string' && s.length <= 200000) ||
      !title.trim() ||
      !Array.isArray(done) ||
      !done.every((i) => isCount(i) && i < tasks.length) ||
      (art && !/^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/.test(art))
    )
      throw Error('Invalid release')
    return { id, title, date, remind, art, notes, campaign, collab, done: [...new Set(done)] }
  })
  const prefs = { ...defaults.prefs }
  for (const k in prefs) if (typeof data.prefs[k] === 'boolean') prefs[k] = data.prefs[k]
  return { custom, plans, prefs }
}
export function readManual() {
  const entries = JSON.parse(localStorage.getItem(MANUAL) ?? '[]')
  if (!Array.isArray(entries) || !entries.every(validEntry)) throw Error('Unreadable Insights')
  return entries.sort((a, b) => a.t - b.t)
}
export function readLocal() {
  return validate(JSON.parse(localStorage.getItem(LOCAL) ?? JSON.stringify(defaults)))
}
export function userGoals(data) {
  return [...goals.map((target) => ({ key: 'plays', target })), ...data.custom].sort((a, b) =>
    a.key === b.key ? a.target - b.target : a.key === 'plays' ? -1 : 1,
  )
}
export function combine(local, history, imported) {
  if (
    imported?.format !== 'ASCENSION/3' ||
    !Array.isArray(imported.insights) ||
    !imported.insights.every(validEntry)
  )
    throw Error('Invalid backup')
  const data = validate(imported.data)
  const plans = [...local.plans],
    custom = [...local.custom]
  for (const plan of data.plans) {
    if (plans.some((p) => JSON.stringify(p) === JSON.stringify(plan))) continue
    if (plans.some((p) => p.id === plan.id)) plan.id = crypto.randomUUID()
    plans.push(plan)
  }
  for (const goal of data.custom)
    if (!userGoals({ custom }).some((g) => g.key === goal.key && g.target === goal.target)) custom.push(goal)
  const entries = [...history]
  const seen = new Set(entries.map((e) => [e.t, e.plays, e.range].join('|')))
  for (const e of imported.insights) {
    const key = [e.t, e.plays, e.range].join('|')
    if (!seen.has(key)) entries.push({ t: e.t, plays: e.plays, range: e.range })
    seen.add(key)
  }
  return { data: { plans, custom, prefs: data.prefs }, entries: entries.sort((a, b) => a.t - b.t) }
}
export function restore(imported) {
  const { data, entries } = combine(readLocal(), readManual(), imported)
  const previous = localStorage.getItem(LOCAL)
  localStorage.setItem(LOCAL, JSON.stringify(data))
  try {
    localStorage.setItem(MANUAL, JSON.stringify(entries))
  } catch (error) {
    if (previous === null) localStorage.removeItem(LOCAL)
    else localStorage.setItem(LOCAL, previous)
    throw error
  }
}
export function calendar(plan) {
  const title = plan.title.replace(/[\\;,]/g, '\\$&').replace(/[\r\n]+/g, ' ')
  const rows = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//ASCENSION//Artist//EN',
    'BEGIN:VEVENT',
    'UID:' + plan.id + '@ascension',
    'DTSTAMP:' + new Date().toISOString().replace(/[-:]/g, '').slice(0, 15) + 'Z',
    'SUMMARY:' + title,
    'DTSTART;VALUE=DATE:' + plan.date.replaceAll('-', ''),
  ]
  if (plan.remind)
    rows.push(
      'BEGIN:VALARM',
      'ACTION:DISPLAY',
      'DESCRIPTION:' + title,
      'TRIGGER;VALUE=DATE-TIME:' +
        new Date(plan.remind + 'T09:00').toISOString().replace(/[-:]/g, '').slice(0, 15) +
        'Z',
      'END:VALARM',
    )
  return [...rows, 'END:VEVENT', 'END:VCALENDAR', ''].join('\r\n')
}
