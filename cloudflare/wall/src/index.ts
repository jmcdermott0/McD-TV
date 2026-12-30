// Jarvis Wall on Cloudflare Workers (replaces the Netlify site jarvis-wall). Free plan, no card: one KV namespace.
//
// The API for the TV, the phone page and the feed builder:
//   GET    /api/feed?key=            merged calendar + weather (v2). Read or upload key.
//   GET    /api/photos?key=          photo ids, newest first. Read or upload key.
//   GET    /api/photos/<id>?key=     one JPEG. Read or upload key.
//   POST   /api/photos               add one JPEG, body = bytes. Upload key.
//   DELETE /api/photos/<id>          remove one. Upload key.
//   GET    /api/calendars            calendar list without links (+ suggested names). Upload key.
//   PUT    /api/calendars            replace the list; a blank url keeps the saved link. Upload key.
//   POST   /api/adopt                a TV registers the house's Wall keys (hashes only). Proof: the old Netlify
//                                    Wall key, which the old site still accepts, or an open admin window.
//   POST   /api/import/photos        a TV copies photos from the old Netlify site, 8 per call, same ids.
//   POST   /api/feed/push            the feed builder stores a new feed.        GitHub OIDC or Ed25519.
//   GET    /api/calendars/export     the feed builder reads the list + links.   GitHub OIDC or Ed25519.
//   POST   /api/admin/open-adopt     opens a 30-minute window for /api/adopt without the old key (backstop).
//
// Keys: nobody types one. Each TV and phone derives the Wall keys from the house key it already has
// (HMAC-SHA256(houseKey, "jarvis-wall|read" / "jarvis-wall|upload")). The Worker keeps only SHA-256 hashes.
// KV layout: photo:<id>, feed, config:calendars, config:suggested, auth, admin:open.
//
// The feed is not built here: ical.js needs 25 ms to seconds of CPU and the Free plan allows 10 ms.
// The workflow .github/workflows/wall-feed-build.yml builds it every 10 minutes on GitHub's runners.
import { verifyRequest } from "./sign.mjs"
import { verifyGithubOidc } from "./oidc.mjs"

interface Env {
  WALL: KVNamespace
  WALL_KEY?: string
  UPLOAD_CODE?: string
  WALL_CALENDARS?: string
  WALL_LAT?: string
  WALL_LON?: string
  WALL_TZ?: string
  FEED_PUBKEY?: string
  GH_REPO?: string
  GH_WORKFLOW?: string
  OIDC_ISSUER?: string
  OIDC_JWKS?: string
  OLD_SITE?: string
}

type Cal = { id: string; name: string; tag: string; color: string; kind: string; url: string }
type Auth = { read: string[]; write: string[]; at: number }

const ID = /^[0-9]{13}-[a-z0-9]{6}$/
const HEX = /^[0-9a-f]{64}$/
const MAX_BYTES = 5_000_000
const IMPORT_BATCH = 8

const json = (body: unknown, status = 200, extra: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store", ...extra } })

async function sha256Hex(s: string): Promise<string> {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s))
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("")
}

function timingSafe(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let d = 0
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return d === 0
}

let authCache: { at: number; v: Auth } | null = null
async function getAuth(env: Env, fresh = false): Promise<Auth> {
  if (!fresh && authCache && Date.now() - authCache.at < 30_000) return authCache.v
  const v = ((await env.WALL.get("auth", "json")) as Auth | null) || { read: [], write: [], at: 0 }
  authCache = { at: Date.now(), v }
  return v
}

/** "write" = upload key, "read" = wall key. Keys under 8 characters never count. */
async function role(env: Env, got: string): Promise<"none" | "read" | "write"> {
  if (got.length < 8) return "none"
  const up = env.UPLOAD_CODE || ""
  const rd = env.WALL_KEY || ""
  if (up.length >= 8 && timingSafe(up, got)) return "write"
  if (rd.length >= 8 && timingSafe(rd, got)) return "read"
  const h = await sha256Hex(got)
  const a = await getAuth(env)
  if (a.write.includes(h)) return "write"
  if (a.read.includes(h)) return "read"
  return "none"
}

const keyFrom = (req: Request, url: URL) => req.headers.get("x-wall-key") || url.searchParams.get("key") || ""

/**
 * The feed builder: "github" = Actions OIDC token from this repo's main branch, "key" = an Ed25519 signature
 * (McD-Server), "" = neither.
 */
async function machine(req: Request, env: Env, bytes: Uint8Array): Promise<"github" | "key" | ""> {
  const ok = await verifyGithubOidc(req, {
    repo: env.GH_REPO || "", workflow: env.GH_WORKFLOW || "wall-feed-build.yml", audience: "jarvis-wall",
    issuer: env.OIDC_ISSUER, jwksUrl: env.OIDC_JWKS,
  })
  if (ok) return "github"
  return (await verifyRequest(req, env.FEED_PUBKEY, bytes)) ? "key" : ""
}

function host(u: string): string {
  try { return new URL(u.replace(/^webcal:/i, "https:")).host } catch { return "" }
}

async function savedCalendars(env: Env): Promise<Cal[]> {
  const a = await env.WALL.get("config:calendars", "json")
  return Array.isArray(a) ? (a as Cal[]) : []
}

async function feedConfig(env: Env) {
  let calendars: unknown = await savedCalendars(env)
  if (!(calendars as Cal[]).length) { try { calendars = JSON.parse(env.WALL_CALENDARS || "[]") } catch { calendars = [] } }
  return { calendars, lat: Number(env.WALL_LAT || "34.73"), lon: Number(env.WALL_LON || "-86.59"), tz: env.WALL_TZ || "America/Chicago" }
}

async function allPhotoIds(env: Env): Promise<string[]> {
  const ids: string[] = []
  let cursor: string | undefined
  do {
    const page = await env.WALL.list({ prefix: "photo:", cursor })
    for (const k of page.keys) { const id = k.name.slice(6); if (ID.test(id)) ids.push(id) }
    cursor = page.list_complete ? undefined : page.cursor
  } while (cursor)
  return ids.sort().reverse()
}

function oldSite(env: Env): string {
  const s = (env.OLD_SITE || "https://jarvis-wall.netlify.app").replace(/\/+$/, "")
  // Only a Netlify site over https: the old-key check can never be pointed at another address.
  return /^https:\/\/[a-z0-9-]+\.netlify\.app$/.test(s) ? s : "https://jarvis-wall.netlify.app"
}

/** Photo ids on the old site when it accepts this key; null when it refuses it or can't be reached. */
async function oldPhotos(env: Env, oldKey: string): Promise<string[] | null> {
  if (!oldKey || oldKey.length < 8 || oldKey.length > 200) return null
  try {
    const r = await fetch(`${oldSite(env)}/api/photos?key=${encodeURIComponent(oldKey)}`, { signal: AbortSignal.timeout(20_000) })
    if (!r.ok) return null
    return (((await r.json()) as { photos?: string[] }).photos || []).filter((id) => ID.test(id))
  } catch {
    return null
  }
}

/** Names, tags, colors and kinds of the old calendars (never links), from the old feed. */
async function rememberOldCalendars(env: Env, oldKey: string) {
  if ((await savedCalendars(env)).length || (await env.WALL.get("config:suggested"))) return
  try {
    const r = await fetch(`${oldSite(env)}/api/feed?key=${encodeURIComponent(oldKey)}`, { signal: AbortSignal.timeout(25_000) })
    if (!r.ok) return
    const src = (((await r.json()) as { sources?: Array<Record<string, unknown>> }).sources || []).slice(0, 12)
    const list = src.map((s, i) => ({
      id: "old" + String(i).padStart(3, "0") + Math.random().toString(36).slice(2, 6),
      name: String(s.name || "").slice(0, 30), tag: String(s.tag || "").slice(0, 8), color: String(s.color || "#00E5FF"), kind: String(s.kind || "personal"),
    }))
    if (list.length) await env.WALL.put("config:suggested", JSON.stringify(list))
  } catch { /* the page then starts with an empty list */ }
}

// ------------------------------------------------------------------ handlers

async function adopt(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  let b: { old?: string; read?: string; upload?: string }
  try { b = await req.json() } catch { return json({ error: "bad_json" }, 400) }
  const read = String(b.read || "")
  const upload = String(b.upload || "")
  const old = String(b.old || "")
  if (!HEX.test(read) || (upload && !HEX.test(upload))) return json({ error: "bad_hash" }, 400)
  const a = await getAuth(env, true)
  if (a.read.includes(read) && (!upload || a.write.includes(upload))) return json({ ok: true, already: true })

  const openUntil = Number((await env.WALL.get("admin:open")) || 0)
  const windowOpen = openUntil > Date.now()
  const provedByOld = !windowOpen && (await oldPhotos(env, old)) !== null
  if (!windowOpen && !provedByOld) return json({ error: "no_proof" }, 403)

  const next: Auth = { read: [...new Set([...a.read, read])], write: [...new Set(a.write)], at: Date.now() }
  if (upload) next.write = [...new Set([...next.write, upload])]
  if (old.length >= 8) next.read = [...new Set([...next.read, await sha256Hex(old)])]
  await env.WALL.put("auth", JSON.stringify(next))
  authCache = { at: Date.now(), v: next }
  if (windowOpen) await env.WALL.delete("admin:open") // one use
  if (provedByOld) ctx.waitUntil(rememberOldCalendars(env, old))
  return json({ ok: true })
}

async function importPhotos(req: Request, env: Env, url: URL): Promise<Response> {
  if (req.method !== "POST") return json({ error: "method" }, 405)
  if ((await role(env, keyFrom(req, url))) === "none") return json({ error: "bad_key" }, 401)
  const old = req.headers.get("x-old-key") || ""
  const theirs = await oldPhotos(env, old)
  if (theirs === null) return json({ error: "old_site_refused" }, 502)
  const ours = new Set(await allPhotoIds(env))
  // Photos deleted here stay deleted, also when a TV that moves late asks for the copy again.
  for (const k of (await env.WALL.list({ prefix: "gone:" })).keys) ours.add(k.name.slice(5))
  const missing = theirs.filter((id) => !ours.has(id))
  let copied = 0
  const failed: string[] = []
  for (const id of missing.slice(0, IMPORT_BATCH)) {
    try {
      const r = await fetch(`${oldSite(env)}/api/photos/${id}?key=${encodeURIComponent(old)}`, { signal: AbortSignal.timeout(20_000) })
      const buf = r.ok ? await r.arrayBuffer() : null
      const b = buf ? new Uint8Array(buf) : null
      if (!buf || !b || b.byteLength < 1000 || b[0] !== 0xff || b[1] !== 0xd8) { failed.push(id); continue }
      await env.WALL.put("photo:" + id, buf)
      copied++
    } catch {
      // A KV write refused (daily limit) also lands here: the TV tries again later.
      failed.push(id)
    }
  }
  return json({ total: theirs.length, copied, left: missing.length - copied, failed })
}

async function feed(req: Request, env: Env, url: URL): Promise<Response> {
  if ((await role(env, keyFrom(req, url))) === "none") return json({ error: "bad_key" }, 401)
  const body = await env.WALL.get("feed", "stream")
  if (!body) return json({ error: "no_feed_yet" }, 503)
  return new Response(body, { headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } })
}

/** The stored feed for a builder, so it can keep the last good events of a calendar it can't read now. */
async function feedLast(req: Request, env: Env): Promise<Response> {
  if (!(await machine(req, env, new Uint8Array()))) return json({ error: "bad_signature" }, 401)
  const body = await env.WALL.get("feed", "stream")
  if (!body) return json({ error: "no_feed_yet" }, 404)
  return new Response(body, { headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } })
}

async function feedPush(req: Request, env: Env): Promise<Response> {
  const bytes = new Uint8Array(await req.arrayBuffer())
  if (bytes.byteLength > 3_000_000) return json({ error: "size" }, 413)
  const by = await machine(req, env, bytes)
  if (!by) return json({ error: "bad_signature" }, 401)
  let v: { v?: number; events?: unknown[] }
  try { v = JSON.parse(new TextDecoder().decode(bytes)) } catch { return json({ error: "bad_json" }, 400) }
  if (!v || v.v !== 2 || !Array.isArray(v.events)) return json({ error: "bad_feed" }, 400)
  await env.WALL.put("feed", bytes, { metadata: { at: Date.now(), by } satisfies Pushed })
  return json({ ok: true, events: v.events.length })
}

/** Who pushed the stored feed, and when (KV metadata on "feed"). */
type Pushed = { at: number; by: "github" | "key" }
/** GitHub pushes every 10 minutes. After two missed pushes McD-Server takes over. */
const STANDBY_MS = 25 * 60_000

async function calendarsExport(req: Request, env: Env): Promise<Response> {
  const by = await machine(req, env, new Uint8Array())
  if (!by) return json({ error: "bad_signature" }, 401)
  // One builder at a time. A shift calendar's site allows only a few reads of a link per half hour, so with two
  // builders every third read failed and the shifts vanished from the Wall (December 26 to 29, 2026).
  if (by === "key") {
    const last = await env.WALL.getWithMetadata<Pushed>("feed", "stream")
    await last.value?.cancel()
    if (last.metadata?.by === "github" && Date.now() - last.metadata.at < STANDBY_MS) return json({ error: "standby" }, 409)
  }
  return json(await feedConfig(env))
}

async function openAdopt(req: Request, env: Env): Promise<Response> {
  if (!(await machine(req, env, new Uint8Array(await req.arrayBuffer())))) return json({ error: "bad_signature" }, 401)
  await env.WALL.put("admin:open", String(Date.now() + 30 * 60_000), { expirationTtl: 1800 })
  return json({ ok: true, minutes: 30 })
}

async function calendars(req: Request, env: Env, url: URL): Promise<Response> {
  if ((await role(env, keyFrom(req, url))) !== "write") return json({ error: "bad_key" }, 401)
  const saved = await savedCalendars(env)
  if (req.method === "GET") {
    const suggested = saved.length ? [] : (((await env.WALL.get("config:suggested", "json")) as unknown[] | null) || [])
    return json({ calendars: saved.map(({ url, ...c }) => ({ ...c, host: host(url) })), suggested })
  }
  if (req.method === "PUT") {
    let body: unknown
    try { body = await req.json() } catch { return json({ error: "bad_json" }, 400) }
    if (!Array.isArray(body) || body.length > 12) return json({ error: "bad_list" }, 400)
    const out: Cal[] = []
    for (const c of body as Array<Record<string, unknown>>) {
      const id = typeof c?.id === "string" && /^[a-z0-9]{6,16}$/.test(c.id) ? c.id : Math.random().toString(36).slice(2, 10).padEnd(8, "0")
      let link = typeof c?.url === "string" ? c.url.trim() : ""
      if (!link) link = saved.find((s) => s.id === id)?.url || ""
      if (!/^(https?|webcal):\/\/\S+$/i.test(link)) return json({ error: "bad_url", name: String(c?.name || "") }, 400)
      out.push({
        id,
        name: String(c.name || "Calendar").slice(0, 30),
        tag: String(c.tag || c.name || "").slice(0, 8),
        color: /^#[0-9a-f]{6}$/i.test(String(c.color)) ? String(c.color) : "#00E5FF",
        kind: ["work", "personal", "school", "family"].includes(String(c.kind)) ? String(c.kind) : "personal",
        url: link,
      })
    }
    await env.WALL.put("config:calendars", JSON.stringify(out))
    return json({ ok: true, count: out.length })
  }
  return json({ error: "method" }, 405)
}

async function photos(req: Request, env: Env, url: URL): Promise<Response> {
  const r = await role(env, keyFrom(req, url))
  if (r === "none") return json({ error: "bad_key" }, 401)
  const id = url.pathname.replace(/^\/api\/photos\/?/, "")

  if (req.method === "GET" && !id) return json({ photos: await allPhotoIds(env) })
  if (id && !ID.test(id)) return json({ error: "bad_id" }, 404)

  if (req.method === "GET") {
    const body = await env.WALL.get("photo:" + id, "stream")
    if (!body) return json({ error: "not_found" }, 404)
    return new Response(body, { headers: { "Content-Type": "image/jpeg", "Cache-Control": "private, max-age=31536000, immutable" } })
  }

  if (r !== "write") return json({ error: "read_only_key" }, 403)

  if (req.method === "POST" && !id) {
    const buf = await req.arrayBuffer()
    if (buf.byteLength < 1000 || buf.byteLength > MAX_BYTES) return json({ error: "size" }, 413)
    const b = new Uint8Array(buf)
    if (b[0] !== 0xff || b[1] !== 0xd8) return json({ error: "not_jpeg" }, 415)
    const newId = `${Date.now()}-${Math.random().toString(36).slice(2, 8).padEnd(6, "0")}`
    try { await env.WALL.put("photo:" + newId, buf) } catch { return json({ error: "daily_limit" }, 429) }
    return json({ id: newId })
  }
  if (req.method === "DELETE" && id) {
    await env.WALL.delete("photo:" + id)
    await env.WALL.put("gone:" + id, "1", { expirationTtl: 180 * 86400 })
    return json({ ok: true })
  }
  return json({ error: "method" }, 405)
}

export default {
  async fetch(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(req.url)
    const p = url.pathname
    if (p === "/api/feed" && req.method === "GET") return feed(req, env, url)
    if (p === "/api/feed/last" && req.method === "GET") return feedLast(req, env)
    if (p === "/api/feed/push" && req.method === "POST") return feedPush(req, env)
    if (p === "/api/calendars/export" && req.method === "GET") return calendarsExport(req, env)
    if (p === "/api/admin/open-adopt" && req.method === "POST") return openAdopt(req, env)
    if (p === "/api/adopt" && req.method === "POST") return adopt(req, env, ctx)
    if (p === "/api/calendars") return calendars(req, env, url)
    if (p === "/api/photos" || p.startsWith("/api/photos/")) return photos(req, env, url)
    if (p === "/api/import/photos") return importPhotos(req, env, url)
    return json({ error: "not_found" }, 404)
  },
}
