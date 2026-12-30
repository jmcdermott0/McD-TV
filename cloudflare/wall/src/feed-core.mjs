// Jarvis Wall feed builder: calendars (iCal) + weather -> one JSON feed (v2) for the wall TV.
// Run by builder/build-feed.mjs, not in the Worker: the Workers Free plan allows 10 ms of CPU and ical.js needs more.
//
// v2: each event from a repeating series (RRULE, RDATE or a moved repeat) carries r: 1.
// The TV uses it for the Heads-up card, which only calls out one-off events.
import ICAL from "ical.js"

const DEFAULT_COLORS = ["#00E5FF", "#7C9CFF", "#4ADE80", "#FF7AB6", "#FFB300", "#C084FC"]
const DAY_MS = 86_400_000

/** Calendar list from storage (or env JSON) to clean sources. Same rules as the Netlify feed. */
export function clean(raw) {
  if (!Array.isArray(raw)) return []
  return raw
    .filter((c) => c && typeof c.url === "string" && /^(https?|webcal):\/\//i.test(c.url))
    .map((c, i) => ({
      name: String(c.name || `Calendar ${i + 1}`).slice(0, 30),
      tag: String(c.tag || c.name || "").slice(0, 8),
      color: /^#[0-9a-f]{6}$/i.test(c.color) ? c.color : DEFAULT_COLORS[i % DEFAULT_COLORS.length],
      kind: ["work", "personal", "school", "family"].includes(c.kind) ? c.kind : "personal",
      url: String(c.url).replace(/^webcal:/i, "https:"),
    }))
}

/** One calendar file to events inside [from, to). Expands repeats, applies moved and cancelled repeats. */
export function expand(text, si, from, to) {
  const root = new ICAL.Component(ICAL.parse(text))
  for (const tz of root.getAllSubcomponents("vtimezone")) {
    try { ICAL.TimezoneService.register(tz) } catch { /* duplicate or bad zone: the event falls back to UTC */ }
  }
  const masters = new Map()
  const loose = []
  const exceptions = []
  for (const v of root.getAllSubcomponents("vevent")) {
    const e = new ICAL.Event(v)
    if (e.isRecurrenceException()) exceptions.push(e)
    else if (e.uid && !masters.has(e.uid)) masters.set(e.uid, e)
    else loose.push(e)
  }
  for (const ex of exceptions) {
    const m = masters.get(ex.uid)
    if (m) m.relateException(ex)
    else loose.push(ex)
  }

  const out = []
  const push = (item, s, e, repeats) => {
    if (String(item.component.getFirstPropertyValue("status") || "").toUpperCase() === "CANCELLED") return
    const title = (item.summary || "Busy").trim().slice(0, 120)
    const loc = (item.location || "").trim().slice(0, 80) || undefined
    if (s.isDate) {
      // DTEND of an all-day event is the day after the last day.
      let end = e
      if (!end || end.compare(s) <= 0) { end = s.clone(); end.adjust(1, 0, 0, 0) }
      const endDay = end.clone()
      endDay.adjust(-1, 0, 0, 0)
      const sd = s.toString().slice(0, 10)
      const ed = endDay.toString().slice(0, 10)
      if (Date.parse(ed + "T23:59:59Z") < from.getTime() - DAY_MS || Date.parse(sd) > to.getTime()) return
      out.push({ s: si, t: title, day: sd, endDay: ed === sd ? undefined : ed, loc, r: repeats ? 1 : undefined })
    } else {
      const start = s.toJSDate().getTime()
      const end = e ? e.toJSDate().getTime() : start
      if (end < from.getTime() || start >= to.getTime()) return
      out.push({ s: si, t: title, start, end: Math.max(end, start), loc, r: repeats ? 1 : undefined })
    }
  }

  for (const e of [...masters.values(), ...loose]) {
    if (!e.startDate) continue
    if (!e.isRecurring() || e.isRecurrenceException()) {
      // A moved repeat whose series is missing from the file still belongs to a series.
      push(e, e.startDate, e.endDate, e.isRecurrenceException())
      continue
    }
    const it = e.iterator()
    let guard = 0
    for (let next = it.next(); next && guard < 50_000; next = it.next(), guard++) {
      if (next.toJSDate().getTime() >= to.getTime()) break
      const d = e.getOccurrenceDetails(next)
      if (d.endDate.toJSDate().getTime() < from.getTime() - DAY_MS) continue
      push(d.item, d.startDate, d.endDate, true)
    }
  }
  return out
}

export async function weather({ lat, lon, tz }, fetchImpl = fetch) {
  const u = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}` +
    `&current=temperature_2m,weather_code&daily=temperature_2m_max,temperature_2m_min,weather_code,precipitation_probability_max` +
    `&temperature_unit=fahrenheit&timezone=${encodeURIComponent(tz)}&forecast_days=5`
  try {
    const j = await (await fetchImpl(u, { signal: AbortSignal.timeout(8000) })).json()
    return {
      now: Math.round(j.current.temperature_2m),
      code: j.current.weather_code,
      days: j.daily.time.map((d, i) => ({
        day: d,
        hi: Math.round(j.daily.temperature_2m_max[i]),
        lo: Math.round(j.daily.temperature_2m_min[i]),
        code: j.daily.weather_code[i],
        rain: j.daily.precipitation_probability_max?.[i] ?? null,
      })),
    }
  } catch {
    return null
  }
}

const CARRY_MS = 7 * DAY_MS

/**
 * A calendar that can't be read now keeps its events from the last feed, for up to 7 days, so one failed read
 * does not empty it on the Wall. Its error stays set and okAt says when it was last read. Calendars are matched
 * by name. Changes and returns [feed]; [last] is the stored feed or null.
 */
export function carryOver(feed, last) {
  if (!last || !Array.isArray(last.sources) || !Array.isArray(last.events)) return feed
  let carried = false
  feed.sources.forEach((s, i) => {
    if (!s.error) return
    const j = last.sources.findIndex((x) => x.name === s.name)
    if (j < 0) return
    const okAt = last.sources[j].okAt ?? (last.sources[j].error ? null : last.generated)
    if (!okAt || feed.generated - okAt > CARRY_MS) return
    s.okAt = okAt
    for (const e of last.events) if (e.s === j) { feed.events.push({ ...e, s: i }); carried = true }
  })
  if (carried) feed.events.sort(byStart)
  return feed
}

const byStart = (a, b) => (a.start ?? Date.parse(a.day)) - (b.start ?? Date.parse(b.day))

/**
 * The whole feed, same JSON as the Netlify /api/feed.
 * cfg = { calendars: [...raw list with url], lat, lon, tz }. Error text never contains a calendar link.
 */
export async function buildFeed(cfg, { now = Date.now(), fetchImpl = fetch } = {}) {
  const list = clean(cfg.calendars)
  const tz = cfg.tz || "America/Chicago"
  const from = new Date(now - 40 * DAY_MS) // covers the whole month view
  const to = new Date(now + 70 * DAY_MS)
  const results = await Promise.all(list.map(async (src, i) => {
    try {
      const r = await fetchImpl(src.url, { signal: AbortSignal.timeout(15_000), headers: { "User-Agent": "Jarvis-Wall" } })
      if (!r.ok) throw new Error(`HTTP ${r.status}`)
      return { events: expand(await r.text(), i, from, to), error: null }
    } catch (e) {
      // Only the message: a fetch error can carry the address in its cause, so that is never sent on.
      const msg = e instanceof Error ? e.message : "failed"
      return { events: [], error: (/^HTTP \d+$/.test(msg) || /timed? ?out|abort/i.test(msg) ? msg : "failed").slice(0, 80) }
    }
  }))
  const events = results.flatMap((r) => r.events)
  events.sort(byStart)
  return {
    v: 2,
    generated: now,
    tz,
    sources: list.map((s, i) => ({ name: s.name, tag: s.tag, color: s.color, kind: s.kind, error: results[i].error, okAt: results[i].error ? undefined : now })),
    events,
    weather: await weather({ lat: Number(cfg.lat ?? 34.73), lon: Number(cfg.lon ?? -86.59), tz }, fetchImpl),
  }
}
