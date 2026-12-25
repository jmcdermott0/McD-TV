// Jarvis relay on Cloudflare Workers. Paths:
//   /rd/*     Real-Debrid pass-through for the web app (CORS for the web app's origin only). Stores nothing.
//   /iptv     Xtream player_api.php pass-through for the web app and the TVs. Stores nothing.
//   /house    encrypted house values (setup snapshot, Live TV favorites, 8-digit phone codes).   D1 table house
//   /invite   encrypted short invite links, 7 days.                                               D1 table invites
//   /resume   encrypted resume positions, Live TV favorites lists, bad-source flags.             D1 table resume
// Each D1 write is one SQL statement (upsert with a WHERE), so two devices at once can't lose an update.
// Logs are off (wrangler.jsonc): request logs would hold IPTV links, which carry the provider login.

interface Env {
  DB: D1Database
}

// Tables, made by the Worker itself on first use (one batch per Worker instance), so a deploy needs no
// migration step. Every value is ciphertext made on the device with the house key; keys are HMAC tags.
const SCHEMA = [
  // /house: one value per (house tag, value tag). exp set = short-lived, read once (phone codes).
  "CREATE TABLE IF NOT EXISTS house (h TEXT NOT NULL, k TEXT NOT NULL, t INTEGER NOT NULL, v TEXT NOT NULL, exp INTEGER, PRIMARY KEY (h, k)) WITHOUT ROWID",
  // /invite: short invite links, 7 days.
  "CREATE TABLE IF NOT EXISTS invites (id TEXT PRIMARY KEY, v TEXT NOT NULL, at INTEGER NOT NULL) WITHOUT ROWID",
  "CREATE INDEX IF NOT EXISTS invites_at ON invites (at)",
  // /resume: one row per title; also the livefav|p and badsrc lists. At most 300 rows per (h, p).
  "CREATE TABLE IF NOT EXISTS resume (h TEXT NOT NULL, p TEXT NOT NULL, k TEXT NOT NULL, t INTEGER NOT NULL, v TEXT NOT NULL, nh TEXT, pp INTEGER, pt INTEGER, PRIMARY KEY (h, p, k)) WITHOUT ROWID",
  "CREATE INDEX IF NOT EXISTS resume_age ON resume (h, p, t)",
]
let schemaReady: Promise<unknown> | null = null
function ensureSchema(env: Env): Promise<unknown> {
  if (!schemaReady) schemaReady = env.DB.batch(SCHEMA.map((q) => env.DB.prepare(q))).catch((e) => { schemaReady = null; throw e })
  return schemaReady
}

const ORIGINS = new Set(["https://jmcdermott0.github.io"])
const TAG = /^[A-Za-z0-9_-]{16,64}$/

type H = Record<string, string>

const json = (h: H, body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...h, "Content-Type": "application/json", "Cache-Control": "no-store" } })

/** null = refuse. allowNoOrigin: the TV app sends no Origin header and is allowed on house and resume. */
function corsFor(origin: string | null, methods: string, allowNoOrigin: boolean, extra: H = {}): H | null {
  if (!origin) return allowNoOrigin ? {} : null
  if (!ORIGINS.has(origin)) return null
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": methods,
    "Access-Control-Max-Age": "86400",
    Vary: "Origin",
    ...extra,
  }
}

async function sha256Hex(s: string): Promise<string> {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s))
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("")
}

// ------------------------------------------------------------------ /rd/*  (was rd.mts)

const RD = "https://api.real-debrid.com/"
const RD_ALLOWED: Array<[string, RegExp]> = [
  ["GET", /^oauth\/v2\/device\/code$/],
  ["GET", /^oauth\/v2\/device\/credentials$/],
  ["POST", /^oauth\/v2\/token$/],
  ["GET", /^rest\/1\.0\/user$/],
  ["GET", /^rest\/1\.0\/torrents$/],
  ["GET", /^rest\/1\.0\/torrents\/info\/[A-Za-z0-9]+$/],
  ["POST", /^rest\/1\.0\/torrents\/addMagnet$/],
  ["POST", /^rest\/1\.0\/torrents\/selectFiles\/[A-Za-z0-9]+$/],
  ["DELETE", /^rest\/1\.0\/torrents\/delete\/[A-Za-z0-9]+$/],
  ["POST", /^rest\/1\.0\/unrestrict\/link$/],
  ["GET", /^rest\/1\.0\/streaming\/mediaInfos\/[A-Za-z0-9]+$/],
  ["GET", /^rest\/1\.0\/streaming\/transcode\/[A-Za-z0-9]+$/],
]

async function rd(req: Request, url: URL): Promise<Response> {
  const h = corsFor(req.headers.get("origin"), "GET, POST, DELETE, OPTIONS", false, { "Access-Control-Allow-Headers": "Authorization, Content-Type", "Access-Control-Expose-Headers": "Retry-After" })
  if (!h) return new Response("Forbidden", { status: 403 })
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: h })
  const path = url.pathname.replace(/^\/rd\//, "")
  if (!RD_ALLOWED.some(([m, re]) => m === req.method && re.test(path))) return json(h, { error: "not_allowed" }, 404)

  const headers: H = { "User-Agent": "Jarvis-web" }
  const auth = req.headers.get("authorization")
  if (auth) headers.Authorization = auth
  let body: string | undefined
  if (req.method === "POST") {
    body = await req.text()
    if (body.length > 20_000) return new Response("Too large", { status: 413, headers: h })
    headers["Content-Type"] = "application/x-www-form-urlencoded"
  }
  let r: Response
  try {
    r = await fetch(RD + path + url.search, { method: req.method, headers, body, redirect: "manual", signal: AbortSignal.timeout(25_000) })
  } catch {
    return json(h, { error: "real_debrid_unreachable" }, 502)
  }
  const wait = r.headers.get("retry-after")
  return new Response(r.status === 204 ? null : r.body, {
    status: r.status,
    headers: { ...h, ...(wait ? { "Retry-After": wait } : {}), "Content-Type": r.headers.get("content-type") || "application/json", "Cache-Control": "no-store" },
  })
}

// ------------------------------------------------------------------ /iptv  (was iptv.mts)

// Player names providers commonly accept, most widely accepted first (same list as the TV app, data/Live.kt).
const USER_AGENTS = ["IPTVSmartersPro", "okhttp/4.12.0", "VLC/3.0.20 LibVLC/3.0.20"]

/** A name or address on a private network, written any way (URL has already turned 0x7f.1 and 2130706433 into dots). */
function privateHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, "").replace(/\.$/, "")
  if (host === "localhost" || /\.(localhost|internal|local)$/.test(host)) return true
  if (host.includes(":")) return !/^[23]/.test(host) || /^2002:/.test(host) || /^64:ff9b:/.test(host) // only public IPv6 (2000::/3), and no wrapped IPv4
  return /^(0|10|127)\.|^192\.168\.|^169\.254\.|^172\.(1[6-9]|2\d|3[01])\.|^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(host)
}

/** Follows up to 4 redirects itself, so one can't lead to a private address. */
async function publicFetch(target: URL, ua: string, signal: AbortSignal): Promise<Response> {
  let at = target
  for (let hop = 0; hop < 5; hop++) {
    const r = await fetch(at.toString(), { headers: { "User-Agent": ua, Accept: "*/*" }, redirect: "manual", signal })
    const to = r.status >= 300 && r.status < 400 ? r.headers.get("location") : null
    if (!to) return r
    await r.body?.cancel().catch(() => {})
    at = new URL(to, at)
    if (!/^https?:$/.test(at.protocol) || privateHost(at.hostname)) throw new Error("redirect refused")
  }
  throw new Error("too many redirects")
}

async function iptv(req: Request, url: URL): Promise<Response> {
  const h = corsFor(req.headers.get("origin"), "GET, OPTIONS", false, { "Access-Control-Expose-Headers": "X-Jarvis-UA" })
  if (!h) return new Response("Forbidden", { status: 403 })
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: h })
  if (req.method !== "GET") return new Response("Method not allowed", { status: 405, headers: h })

  const wantWindow = url.searchParams.get("window") === "1"
  let target: URL
  try { target = new URL(url.searchParams.get("u") || "") } catch { return new Response("Bad link", { status: 400, headers: h }) }
  // Only an Xtream Codes app API call: http(s), path ending in player_api.php, with a username.
  if (!/^https?:$/.test(target.protocol) || !/\/player_api\.php$/.test(target.pathname) || !target.searchParams.get("username")) {
    return new Response("Not allowed", { status: 404, headers: h })
  }
  if (privateHost(target.hostname)) {
    return new Response("Not allowed", { status: 404, headers: h })
  }

  let lastStatus = 502
  // 35 s in all to START an answer: the phone gives both relays 60 s, so the second one still gets its turn.
  const until = Date.now() + 35_000
  for (const ua of USER_AGENTS) {
    let r: Response
    const left = until - Date.now()
    if (left < 1_000) break
    const ctl = new AbortController()
    const timer = setTimeout(() => ctl.abort(), Math.min(left, 25_000))
    try {
      r = await publicFetch(target, ua, ctl.signal)
    } catch {
      lastStatus = 502
      continue
    } finally {
      clearTimeout(timer) // the body may take longer
    }
    // A web page is a block or error page, not an answer: try the next name, then the caller tries the next relay.
    // Panels often label JSON as text/html, so only the first bytes decide.
    if (r.ok && r.body && !/json/i.test(r.headers.get("content-type") || "")) {
      const reader = r.body.getReader()
      const first = await reader.read().catch(() => ({ done: true as const, value: undefined }))
      if (first.value && /^\s*</.test(new TextDecoder().decode(first.value.slice(0, 64)))) {
        await reader.cancel().catch(() => {})
        lastStatus = 502
        continue
      }
      reader.releaseLock()
      const { readable, writable } = new IdentityTransformStream()
      const w = writable.getWriter()
      const rest = r.body
      // Not awaited: the bytes move as the caller reads them.
      void (async () => {
        if (first.value) await w.write(first.value)
        w.releaseLock()
        await rest.pipeTo(writable)
      })().catch(() => {})
      r = new Response(readable, { status: r.status, headers: r.headers })
    }
    if (!r.ok) { lastStatus = r.status; continue }
    // "&window=1" on a guide request: only what ended in the last 3 hours (a West feed
    // reads the East table 3 hours later) to six hours ahead (a full channel guide is ~150 KB).
    if (wantWindow && target.searchParams.get("action") === "get_simple_data_table") {
      try {
        const j = (await r.json()) as { epg_listings?: Array<Record<string, unknown>> }
        const now = Date.now() / 1000
        const list = (j.epg_listings || [])
          .filter((e) => Number(e.stop_timestamp) > now - 3 * 3600 && Number(e.start_timestamp) < now + 6 * 3600)
          .map((e) => ({ title: e.title, start_timestamp: e.start_timestamp, stop_timestamp: e.stop_timestamp }))
        return new Response(JSON.stringify({ epg_listings: list }), {
          status: 200,
          headers: { ...h, "Content-Type": "application/json", "Cache-Control": "no-store", "X-Jarvis-UA": ua },
        })
      } catch {
        lastStatus = 502
        continue
      }
    }
    // Streamed straight through: a 10+ MB channel list costs almost no CPU here.
    return new Response(r.body, {
      status: 200,
      headers: { ...h, "Content-Type": r.headers.get("content-type") || "application/json", "Cache-Control": "no-store", "X-Jarvis-UA": ua },
    })
  }
  return new Response(JSON.stringify({ error: "provider_refused", status: lastStatus }), { status: 502, headers: { ...h, "Content-Type": "application/json" } })
}

// ------------------------------------------------------------------ /house  (was house.mts)

const HOUSE_MAX_V = 120_000
const HOUSE_MAX_TTL = 15 * 60_000

async function house(req: Request, url: URL, env: Env): Promise<Response> {
  const h = corsFor(req.headers.get("origin"), "GET, POST, OPTIONS", true, { "Access-Control-Allow-Headers": "Content-Type" })
  if (!h) return new Response("Forbidden", { status: 403 })
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: h })
  const hh = url.searchParams.get("h") || ""
  const k = url.searchParams.get("k") || ""
  if (!TAG.test(hh) || !TAG.test(k)) return json(h, { error: "bad tags" }, 400)
  try {
    if (req.method === "GET") {
      const row = await env.DB.prepare("SELECT t, v, exp FROM house WHERE h = ?1 AND k = ?2").bind(hh, k)
        .first<{ t: number; v: string; exp: number | null }>()
      if (!row || !row.v) return json(h, { error: "none" }, 404)
      if (row.exp) {
        // Short-lived values (phone codes) are read once: only the request that deletes the row gets it.
        const gone = await env.DB.prepare("DELETE FROM house WHERE h = ?1 AND k = ?2 AND exp IS NOT NULL RETURNING t, v, exp")
          .bind(hh, k).first<{ t: number; v: string; exp: number }>()
        if (!gone) return json(h, { error: "none" }, 404)
        if (Date.now() > gone.exp) return json(h, { error: "expired" }, 404)
        return json(h, { t: gone.t, v: gone.v })
      }
      return json(h, { t: row.t, v: row.v })
    }
    if (req.method === "POST") {
      const text = await req.text()
      if (text.length > HOUSE_MAX_V + 300) return json(h, { error: "too big" }, 413)
      let b: { t?: number; v?: string; ttl?: number }
      try { b = JSON.parse(text) } catch { return json(h, { error: "bad value" }, 400) }
      const t = Number(b.t)
      const v = String(b.v || "")
      const ttl = b.ttl == null ? 0 : Number(b.ttl)
      if (!isFinite(t) || t <= 0 || !v || v.length > HOUSE_MAX_V || !isFinite(ttl) || ttl < 0 || ttl > HOUSE_MAX_TTL) return json(h, { error: "bad value" }, 400)
      // A TV with a clock far ahead must not lock everyone else out: t is capped at five minutes from now.
      // Newer t wins; a short-lived value is always replaced. One statement, so no lost update.
      const res = await env.DB.prepare(
        `INSERT INTO house (h, k, t, v, exp) VALUES (?1, ?2, ?3, ?4, ?5)
         ON CONFLICT (h, k) DO UPDATE SET t = excluded.t, v = excluded.v, exp = excluded.exp
         WHERE house.exp IS NOT NULL OR house.t < excluded.t`,
      ).bind(hh, k, Math.min(Math.round(t), Date.now() + 5 * 60_000), v, ttl ? Date.now() + ttl : null).run()
      return res.meta.changes > 0 ? json(h, { ok: true }) : json(h, { ok: true, kept: "newer" })
    }
  } catch {
    return json(h, { error: "failed" }, 500)
  }
  return json(h, { error: "not allowed" }, 405)
}

// ------------------------------------------------------------------ /invite  (was invite.mts)

const INVITE_ID = /^[A-Za-z0-9_-]{16,40}$/
const INVITE_MAX_V = 60_000
const INVITE_TTL_MS = 7 * 24 * 3600_000

async function invite(req: Request, url: URL, env: Env): Promise<Response> {
  const h = corsFor(req.headers.get("origin"), "GET, POST, OPTIONS", false, { "Access-Control-Allow-Headers": "Content-Type" })
  if (!h) return new Response("Forbidden", { status: 403 })
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: h })
  try {
    if (req.method === "POST") {
      const text = await req.text()
      if (text.length > INVITE_MAX_V + 200) return json(h, { error: "too big" }, 413)
      let b: { id?: string; v?: string }
      try { b = JSON.parse(text) } catch { return json(h, { error: "bad invite" }, 400) }
      const id = String(b.id || "")
      const v = String(b.v || "")
      if (!INVITE_ID.test(id) || !v || v.length > INVITE_MAX_V) return json(h, { error: "bad invite" }, 400)
      const now = Date.now()
      const [, ins] = await env.DB.batch([
        env.DB.prepare("DELETE FROM invites WHERE at < ?1").bind(now - INVITE_TTL_MS), // old ones go here, not by a timer
        env.DB.prepare("INSERT OR IGNORE INTO invites (id, v, at) VALUES (?1, ?2, ?3)").bind(id, v, now),
      ])
      const ok = ins.meta.changes > 0
      return json(h, { ok }, ok ? 200 : 409)
    }
    if (req.method === "GET") {
      const id = url.searchParams.get("id") || ""
      if (!INVITE_ID.test(id)) return json(h, { error: "bad id" }, 400)
      const d = await env.DB.prepare("SELECT v, at FROM invites WHERE id = ?1").bind(id).first<{ v: string; at: number }>()
      if (!d || !d.v || Date.now() - (d.at || 0) > INVITE_TTL_MS) {
        if (d) await env.DB.prepare("DELETE FROM invites WHERE id = ?1").bind(id).run()
        return json(h, { error: "expired" }, 404)
      }
      return json(h, { v: d.v })
    }
  } catch {
    return json(h, { error: "failed" }, 500)
  }
  return json(h, { error: "not allowed" }, 405)
}

// ------------------------------------------------------------------ /resume  (was resume.mts)

const RESUME_MAX_ENTRIES = 300
const RESUME_MAX_V = 4000

async function resume(req: Request, url: URL, env: Env): Promise<Response> {
  const h = corsFor(req.headers.get("origin"), "GET, POST, OPTIONS", true, { "Access-Control-Allow-Headers": "Content-Type" })
  if (!h) return new Response("Forbidden", { status: 403 })
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: h })
  const hh = url.searchParams.get("h") || ""
  const p = url.searchParams.get("p") || ""
  if (!TAG.test(hh) || !TAG.test(p)) return json(h, { error: "bad tags" }, 400)
  const op = url.searchParams.get("op") || ""

  try {
    if (req.method === "GET" && !op) {
      const { results } = await env.DB.prepare("SELECT k, t, v, pp, pt FROM resume WHERE h = ?1 AND p = ?2").bind(hh, p)
        .all<{ k: string; t: number; v: string; pp: number | null; pt: number | null }>()
      const e: Record<string, unknown> = {}
      // The hand-off hashes (nh) are never sent back.
      for (const r of results) e[r.k] = { t: r.t, v: r.v, ...(r.pp != null ? { pp: r.pp, pt: r.pt } : {}) }
      return json(h, { e })
    }

    if (req.method === "GET" && op === "pos") {
      // A player app (Infuse) reporting where playback stopped. n must match the hash saved at hand-off; one use.
      const k = url.searchParams.get("k") || ""
      const n = url.searchParams.get("n") || ""
      const pos = Number(url.searchParams.get("pos"))
      if (!TAG.test(k) || n.length < 16 || n.length > 64 || !isFinite(pos) || pos < 0 || pos > 86400) return json(h, { error: "bad request" }, 400)
      const now = Date.now()
      const res = await env.DB.prepare(
        "UPDATE resume SET pp = ?1, pt = ?2, t = MAX(t, ?2), nh = NULL WHERE h = ?3 AND p = ?4 AND k = ?5 AND nh = ?6",
      ).bind(Math.round(pos), now, hh, p, k, await sha256Hex(n)).run()
      const ok = res.meta.changes > 0
      return json(h, { ok }, ok ? 200 : 404)
    }

    if (req.method === "POST") {
      const text = await req.text()
      if (text.length > RESUME_MAX_V + 300) return json(h, { error: "too big" }, 413)
      let b: { k?: string; t?: number; v?: string; nh?: string }
      try { b = JSON.parse(text) } catch { return json(h, { error: "bad entry" }, 400) }
      const k = String(b.k || "")
      const t = Number(b.t)
      const v = String(b.v || "")
      const nh = b.nh ? String(b.nh) : ""
      if (!TAG.test(k) || !isFinite(t) || t <= 0 || !v || v.length > RESUME_MAX_V || (nh && !/^[0-9a-f]{64}$/.test(nh))) {
        return json(h, { error: "bad entry" }, 400)
      }
      // Clocks on devices can be off a little; a time far in the future is refused.
      if (t > Date.now() + 10 * 60_000) return json(h, { error: "bad time" }, 400)
      const [up] = await env.DB.batch([
        // Newest t wins. A newer save replaces the whole entry, so an old player report (pp, pt) goes with it.
        env.DB.prepare(
          `INSERT INTO resume (h, p, k, t, v, nh, pp, pt) VALUES (?1, ?2, ?3, ?4, ?5, ?6, NULL, NULL)
           ON CONFLICT (h, p, k) DO UPDATE SET t = excluded.t, v = excluded.v, nh = excluded.nh, pp = NULL, pt = NULL
           WHERE resume.t < excluded.t`,
        ).bind(hh, p, k, Math.round(t), v, nh || null),
        // Keep the newest 300 per house and profile.
        env.DB.prepare(
          `DELETE FROM resume WHERE h = ?1 AND p = ?2 AND t <
             (SELECT t FROM resume WHERE h = ?1 AND p = ?2 ORDER BY t DESC LIMIT 1 OFFSET ${RESUME_MAX_ENTRIES - 1})`,
        ).bind(hh, p),
      ])
      return json(h, { ok: true, kept: up.meta.changes > 0 })
    }
  } catch {
    return json(h, { error: "failed" }, 500)
  }
  return json(h, { error: "not allowed" }, 405)
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url)
    const p = url.pathname
    if (p.startsWith("/rd/")) return rd(req, url)
    if (p === "/iptv") return iptv(req, url)
    if (p === "/house" || p === "/invite" || p === "/resume") {
      try { await ensureSchema(env) } catch { return new Response(JSON.stringify({ error: "failed" }), { status: 500, headers: { "Content-Type": "application/json" } }) }
    }
    if (p === "/house") return house(req, url, env)
    if (p === "/invite") return invite(req, url, env)
    if (p === "/resume") return resume(req, url, env)
    return new Response("Not found", { status: 404 })
  },
}
