#!/usr/bin/env node
// Builds the Jarvis Wall feed and pushes it to the Wall Worker.
// Runs in GitHub Actions every 10 minutes (.github/workflows/wall-feed-build.yml). No secret is stored:
// the run proves itself with a GitHub OIDC token, which the Worker checks (src/oidc.mjs).
// It can also run on any computer with an Ed25519 key (builder/keygen.mjs, FEED_PUBKEY in wrangler.jsonc).
//
//   node builder/build-feed.mjs                  build and push
//   node builder/build-feed.mjs --dry            build only, print counts
//   node builder/build-feed.mjs --open-adopt     open the 30-minute key-adoption window (backstop)
//
// Settings: WALL_SITE (the Wall Worker address). Off GitHub: WALL_KEYFILE (default ~/.jarvis/wall-feed.key).
// Calendar links come from the Worker and stay in memory. The log has counts only: no links, no calendar names.
import { readFileSync, existsSync } from "node:fs"
import { homedir } from "node:os"
import { join } from "node:path"
import { buildFeed, carryOver } from "../src/feed-core.mjs"
import { signHeaders } from "../src/sign.mjs"

const SITE = (process.env.WALL_SITE || "").replace(/\/+$/, "")
const DRY = process.argv.includes("--dry")
const OPEN = process.argv.includes("--open-adopt")
const stamp = () => new Date().toISOString()
const die = (msg, code = 1) => { console.error(`${stamp()} ${msg}`); process.exit(code) }

if (!/^(https:\/\/|http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$)/.test(SITE)) die("WALL_SITE is not set", 2)

// Before the Worker exists (or while it is down), skip quietly: a failed run every 10 minutes only makes noise.
try {
  const r = await fetch(SITE + "/", { signal: AbortSignal.timeout(15_000) })
  if (!r.ok) { console.log(`${stamp()} Wall Worker not answering (HTTP ${r.status}); nothing to do`); process.exit(0) }
} catch {
  console.log(`${stamp()} Wall Worker not reachable; nothing to do`); process.exit(0)
}

// One way to authenticate per run: GitHub OIDC when the workflow allows it, else the local key file.
let auth
if (process.env.ACTIONS_ID_TOKEN_REQUEST_URL && process.env.ACTIONS_ID_TOKEN_REQUEST_TOKEN) {
  const u = process.env.ACTIONS_ID_TOKEN_REQUEST_URL + "&audience=jarvis-wall"
  const r = await fetch(u, { headers: { Authorization: "Bearer " + process.env.ACTIONS_ID_TOKEN_REQUEST_TOKEN } })
  if (!r.ok) die(`OIDC token request failed: HTTP ${r.status}`)
  const token = (await r.json()).value
  auth = async () => ({ Authorization: "Bearer " + token })
} else {
  const keyfile = process.env.WALL_KEYFILE || join(homedir(), ".jarvis", "wall-feed.key")
  if (!existsSync(keyfile)) die("no OIDC token and no key file")
  const pkcs8 = Buffer.from(readFileSync(keyfile, "utf8").trim(), "base64url")
  const key = await crypto.subtle.importKey("pkcs8", pkcs8, { name: "Ed25519" }, false, ["sign"])
  auth = (method, path, bytes) => signHeaders(key, method, path, bytes)
}

async function call(method, path, body) {
  const bytes = body ? new TextEncoder().encode(body) : new Uint8Array()
  const headers = { ...(await auth(method, path, bytes)), ...(body ? { "Content-Type": "application/json" } : {}) }
  return fetch(SITE + path, { method, headers, body: body ? bytes : undefined, signal: AbortSignal.timeout(30_000) })
}

if (OPEN) {
  const r = await call("POST", "/api/admin/open-adopt")
  if (!r.ok) die(`open-adopt failed: HTTP ${r.status}`)
  console.log(`${stamp()} adoption window open for 30 minutes`)
  process.exit(0)
}

const t0 = Date.now()
const cfgRes = await call("GET", "/api/calendars/export")
if (cfgRes.status === 409) { console.log(`${stamp()} standby: the other builder is current`); process.exit(0) }
if (!cfgRes.ok) die(`export failed: HTTP ${cfgRes.status}`)
const cfg = await cfgRes.json()

const feed = await buildFeed(cfg)
const errors = feed.sources.map((s, i) => (s.error ? `calendar ${i + 1}: ${s.error}` : "")).filter(Boolean)
const summary = `${feed.events.length} events, ${feed.sources.length} calendars, weather ${feed.weather ? "ok" : "missing"}` +
  (errors.length ? `, errors: ${errors.join("; ")}` : "")

if (errors.length) {
  // Keep what the unreadable calendar had. Without the last feed the new one still goes out.
  try {
    const r = await call("GET", "/api/feed/last")
    if (r.ok) carryOver(feed, await r.json())
  } catch { /* no last feed this time */ }
}

if (DRY) { console.log(`${stamp()} dry run: ${summary} (${Date.now() - t0} ms)`); process.exit(0) }

const push = await call("POST", "/api/feed/push", JSON.stringify(feed))
if (!push.ok) die(`push failed: HTTP ${push.status}`)
console.log(`${stamp()} pushed: ${summary} (${Date.now() - t0} ms)`)
