// Wall Worker checks under wrangler dev. Run with cloudflare/tests/run-local.sh, which starts the Worker with
// OIDC_ISSUER=https://issuer.test and OIDC_JWKS=http://127.0.0.1:9998/jwks (this script serves both).
import assert from "node:assert/strict"
import http from "node:http"
import { readFileSync } from "node:fs"
import { execFile } from "node:child_process"
import { promisify } from "node:util"
// Async on purpose: this process also serves the stand-in OIDC issuer the builder and the Worker call.
const run = async (args, opts) => (await promisify(execFile)("node", args, opts)).stdout
import { createHash, createHmac, randomBytes } from "node:crypto"
const B = process.env.WALL_BASE || "http://127.0.0.1:8788"
const REPO = new URL("../..", import.meta.url).pathname.replace(/\/$/, "")
const KEYFILE = process.env.WALL_KEYFILE || "/tmp/wk.key"
let n = 0
const ok = (c, m) => { assert.ok(c, m); n++; console.log("  ok  " + m) }
const { signHeaders } = await import(REPO + "/cloudflare/wall/src/sign.mjs")
const { carryOver, expand } = await import(REPO + "/cloudflare/wall/src/feed-core.mjs")
const sha = (s) => createHash("sha256").update(s).digest("hex")
const b64u = (b) => Buffer.from(b).toString("base64url")

// The house keys, made the way the TV (WallAuth.kt) and the web app make them.
const houseKey = randomBytes(32)
const derive = (label) => b64u(createHmac("sha256", houseKey).update("jarvis-wall|" + label).digest()).slice(0, 32)
const RK = derive("read"), UK = derive("upload")

// A stand-in GitHub OIDC issuer: RSA key, JWKS and the Actions token endpoint.
const pair = await crypto.subtle.generateKey({ name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" }, true, ["sign", "verify"])
const jwk = { ...(await crypto.subtle.exportKey("jwk", pair.publicKey)), kid: "k1", use: "sig" }
async function jwt(over = {}) {
  const head = b64u(JSON.stringify({ alg: "RS256", typ: "JWT", kid: "k1" }))
  const now = Math.floor(Date.now() / 1000)
  const claims = b64u(JSON.stringify({ iss: "https://issuer.test", aud: "jarvis-wall", exp: now + 300, nbf: now - 5, repository: "jmcdermott0/McD-TV", ref: "refs/heads/main", workflow_ref: "jmcdermott0/McD-TV/.github/workflows/wall-feed-build.yml@refs/heads/main", ...over }))
  const sig = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", pair.privateKey, new TextEncoder().encode(head + "." + claims))
  return `${head}.${claims}.${b64u(sig)}`
}
const srv = http.createServer(async (req, res) => {
  if (req.url.startsWith("/jwks")) { res.setHeader("Content-Type", "application/json"); return res.end(JSON.stringify({ keys: [jwk] })) }
  if (req.url.startsWith("/token")) { res.setHeader("Content-Type", "application/json"); return res.end(JSON.stringify({ value: await jwt() })) }
  res.statusCode = 404; res.end()
})
await new Promise((r) => srv.listen(9998, "127.0.0.1", r))
const bearer = async (over) => ({ Authorization: "Bearer " + (await jwt(over)) })

try {
  ok((await fetch(B + "/")).status === 200, "GET / serves the phone page (static)")
  ok((await fetch(B + "/api/feed")).status === 401, "feed: no key 401")
  ok((await fetch(B + "/api/feed?key=" + RK)).status === 401, "feed: house key not adopted yet 401")

  // adoption
  const adoptBody = JSON.stringify({ old: "not-the-old-key-123", read: sha(RK), upload: sha(UK) })
  let r = await fetch(B + "/api/adopt", { method: "POST", body: adoptBody })
  ok(r.status === 403, "adopt: no proof (old site refuses the key, no window) 403")
  ok((await fetch(B + "/api/adopt", { method: "POST", body: JSON.stringify({ read: "zz" }) })).status === 400, "adopt: bad hash 400")
  ok((await fetch(B + "/api/admin/open-adopt", { method: "POST" })).status === 401, "open-adopt: unsigned 401")
  ok((await fetch(B + "/api/admin/open-adopt", { method: "POST", headers: await bearer({ ref: "refs/heads/evil" }) })).status === 401, "open-adopt: OIDC token from another branch 401")
  ok((await fetch(B + "/api/admin/open-adopt", { method: "POST", headers: await bearer() })).status === 200, "open-adopt: OIDC token from main + workflow 200")
  r = await fetch(B + "/api/adopt", { method: "POST", body: JSON.stringify({ read: sha(RK), upload: sha(UK) }) })
  ok(r.status === 200, "adopt: window open, house key hashes registered")
  ok((await fetch(B + "/api/adopt", { method: "POST", body: JSON.stringify({ read: sha("someone-else-key"), upload: "" }) })).status === 403, "adopt: window is one use")
  r = await fetch(B + "/api/adopt", { method: "POST", body: JSON.stringify({ read: sha(RK), upload: sha(UK) }) })
  ok(r.status === 200 && (await r.json()).already === true, "adopt: same house again is a no-op (other TVs)")

  // photos
  const jpg = new Uint8Array(5000); jpg[0] = 0xff; jpg[1] = 0xd8; for (let i = 2; i < jpg.length; i++) jpg[i] = i % 251
  ok((await fetch(B + "/api/photos", { method: "POST", headers: { "X-Wall-Key": RK }, body: jpg })).status === 403, "photos: read key can't upload")
  ok((await fetch(B + "/api/photos", { method: "POST", headers: { "X-Wall-Key": UK }, body: new Uint8Array(5000) })).status === 415, "photos: not a JPEG 415")
  r = await fetch(B + "/api/photos", { method: "POST", headers: { "X-Wall-Key": UK, "Content-Type": "image/jpeg" }, body: jpg })
  const { id } = await r.json()
  ok(r.status === 200 && /^[0-9]{13}-[a-z0-9]{6}$/.test(id), "photos: upload key uploads, id " + id)
  let j = await (await fetch(B + "/api/photos?key=" + RK)).json()
  ok(j.photos.includes(id), "photos: list with the TV read key")
  r = await fetch(B + `/api/photos/${id}?key=${RK}`)
  const back = new Uint8Array(await r.arrayBuffer())
  ok(r.headers.get("content-type") === "image/jpeg" && back.length === jpg.length && back.every((b, i) => b === jpg[i]), "photos: bytes come back unchanged")
  ok(/immutable/.test(r.headers.get("cache-control")), "photos: immutable cache header kept")
  ok((await fetch(B + `/api/photos/${id}?key=${RK}`, { method: "DELETE" })).status === 403, "photos: read key can't delete")
  ok((await fetch(B + `/api/photos/${id}`, { method: "DELETE", headers: { "X-Wall-Key": UK } })).status === 200, "photos: delete")
  j = await (await fetch(B + "/api/photos?key=" + UK)).json()
  ok(!j.photos.includes(id), "photos: gone after delete")

  // import needs a registered key and an old key the old site accepts
  ok((await fetch(B + "/api/import/photos", { method: "POST", headers: { "X-Old-Key": "x".repeat(20) } })).status === 401, "import: no Wall key 401")
  r = await fetch(B + "/api/import/photos", { method: "POST", headers: { "X-Wall-Key": RK, "X-Old-Key": "not-the-old-key-123" } })
  ok(r.status === 502, "import: old site refuses a wrong old key 502")

  // calendars
  ok((await fetch(B + "/api/calendars", { headers: { "X-Wall-Key": RK } })).status === 401, "calendars: read key refused")
  j = await (await fetch(B + "/api/calendars", { headers: { "X-Wall-Key": UK } })).json()
  ok(Array.isArray(j.calendars) && Array.isArray(j.suggested), "calendars: list + suggested")
  const list = [
    { id: "famfam01", name: "Family", tag: "Fam", kind: "family", color: "#00E5FF", url: "http://127.0.0.1:9999/family.ics" },
    { id: "partner1", name: "Partner", tag: "Partner", kind: "work", color: "#FF7AB6", url: "http://127.0.0.1:9999/partner.ics" },
    { id: "school01", name: "School", tag: "SNHU", kind: "school", color: "#FFB300", url: "http://127.0.0.1:9999/school.ics" },
  ]
  r = await fetch(B + "/api/calendars", { method: "PUT", headers: { "X-Wall-Key": UK, "Content-Type": "application/json" }, body: JSON.stringify(list) })
  ok((await r.json()).count === 3, "calendars: save 3")
  j = await (await fetch(B + "/api/calendars", { headers: { "X-Wall-Key": UK } })).json()
  ok(j.calendars.length === 3 && j.calendars.every((c) => !("url" in c) && c.host === "127.0.0.1:9999"), "calendars: links never sent back, host shown")
  const edit = j.calendars.map(({ host, ...c }) => ({ ...c, url: "" })); edit[0].color = "#123456"
  ok((await fetch(B + "/api/calendars", { method: "PUT", headers: { "X-Wall-Key": UK, "Content-Type": "application/json" }, body: JSON.stringify(edit) })).status === 200, "calendars: edit with blank links keeps saved links")
  r = await fetch(B + "/api/calendars", { method: "PUT", headers: { "X-Wall-Key": UK, "Content-Type": "application/json" }, body: JSON.stringify([{ name: "New", url: "" }]) })
  ok(r.status === 400 && (await r.json()).error === "bad_url", "calendars: new entry without link 400 bad_url")

  // builder endpoints: OIDC and Ed25519
  ok((await fetch(B + "/api/calendars/export")).status === 401, "export: no token 401")
  ok((await fetch(B + "/api/calendars/export", { headers: await bearer({ repository: "someone/else" }) })).status === 401, "export: OIDC token from another repo 401")
  ok((await fetch(B + "/api/calendars/export", { headers: await bearer({ workflow_ref: "jmcdermott0/McD-TV/.github/workflows/other.yml@refs/heads/main" }) })).status === 401, "export: OIDC token from another workflow 401")
  ok((await fetch(B + "/api/calendars/export", { headers: await bearer({ aud: "something-else" }) })).status === 401, "export: OIDC token for another audience 401")
  ok((await fetch(B + "/api/calendars/export", { headers: await bearer({ exp: Math.floor(Date.now() / 1000) - 10 }) })).status === 401, "export: expired OIDC token 401")
  const forged = (await jwt()).split("."); forged[1] = b64u(JSON.stringify({ ...JSON.parse(Buffer.from(forged[1], "base64url")), repository: "x/y" }))
  ok((await fetch(B + "/api/calendars/export", { headers: { Authorization: "Bearer " + forged.join(".") } })).status === 401, "export: changed claims break the signature 401")
  j = await (await fetch(B + "/api/calendars/export", { headers: await bearer() })).json()
  ok(j.calendars.length === 3 && j.calendars[0].url && j.calendars[0].color === "#123456" && j.tz === "America/Chicago", "export: OIDC token gets links + place")
  const pkcs8 = Buffer.from(readFileSync(KEYFILE, "utf8").trim(), "base64url")
  const key = await crypto.subtle.importKey("pkcs8", pkcs8, { name: "Ed25519" }, false, ["sign"])
  ok((await fetch(B + "/api/calendars/export", { headers: await signHeaders(key, "GET", "/api/calendars/export", new Uint8Array()) })).status === 200, "export: Ed25519 signature also works")
  const h2 = await signHeaders(key, "GET", "/api/calendars/export", new Uint8Array()); h2["X-Jarvis-Ts"] = String(Date.now() - 6 * 60_000)
  ok((await fetch(B + "/api/calendars/export", { headers: h2 })).status === 401, "export: stale Ed25519 timestamp 401")
  ok((await fetch(B + "/api/feed?key=" + RK)).status === 503, "feed: 503 no_feed_yet before the first push")

  // the real builder, end to end, through the OIDC path (as in GitHub Actions)
  const out = await run([REPO + "/cloudflare/wall/builder/build-feed.mjs"], {
    env: { ...process.env, WALL_SITE: B, ACTIONS_ID_TOKEN_REQUEST_URL: "http://127.0.0.1:9998/token?x=1", ACTIONS_ID_TOKEN_REQUEST_TOKEN: "t", HOME: "/tmp/nohome" }, encoding: "utf8",
  })
  ok(/pushed: \d+ events, 3 calendars/.test(out) && !out.includes("127.0.0.1") && !/Family|Partner|School/.test(out), "builder (OIDC): pushed; log has no links or names: " + out.trim())
  r = await fetch(B + "/api/feed?key=" + RK)
  const feed = await r.json()
  ok(r.status === 200 && feed.v === 2 && feed.sources.length === 3 && feed.sources.every((s) => s.error === null), "feed: TV read key gets v2 feed, 3 sources, no errors")
  ok(feed.sources[0].color === "#123456" && feed.sources[2].kind === "school", "feed: edited color and kinds carried through")
  ok(!JSON.stringify(feed).includes("127.0.0.1"), "feed: no calendar link inside")
  const D = 86_400_000, from = new Date(feed.generated - 40 * D), to = new Date(feed.generated + 70 * D)
  const want = ["family.ics", "partner.ics", "school.ics"].flatMap((f, i) => expand(readFileSync(REPO + "/tools/wallfeed/" + f, "utf8"), i, from, to))
  want.sort((a, b) => (a.start ?? Date.parse(a.day)) - (b.start ?? Date.parse(b.day)))
  ok(JSON.stringify(want) === JSON.stringify(feed.events) && want.length > 0, `feed: pushed events identical to expand() on the fixtures (${want.length} events)`)
  ok((await fetch(B + "/api/feed?key=" + UK)).status === 200, "feed: upload key also reads (as before)")
  // one builder at a time: McD-Server (Ed25519) stands by while GitHub's feed is fresh
  const signed = async (p) => fetch(B + p, { headers: await signHeaders(key, "GET", p, new Uint8Array()) })
  r = await signed("/api/calendars/export")
  ok(r.status === 409 && (await r.json()).error === "standby", "export: the second builder stands by after a GitHub push (409)")
  ok((await fetch(B + "/api/calendars/export", { headers: await bearer() })).status === 200, "export: GitHub's own builder never stands by")
  const idle = await run([REPO + "/cloudflare/wall/builder/build-feed.mjs"], { env: { ...process.env, ACTIONS_ID_TOKEN_REQUEST_URL: "", WALL_SITE: B, WALL_KEYFILE: KEYFILE }, encoding: "utf8" })
  ok(/standby/.test(idle), "builder (key): standby exits quietly")
  ok((await fetch(B + "/api/feed/last")).status === 401, "last feed: no token 401")
  ok(JSON.stringify(await (await signed("/api/feed/last")).json()) === JSON.stringify(feed), "last feed: a builder reads the stored feed")

  // a calendar that can't be read keeps its last events
  const broken = (after) => ({ generated: feed.generated + after, sources: feed.sources.map((s, i) => ({ ...s, okAt: undefined, error: i === 0 ? "failed" : null })), events: feed.events.filter((e) => e.s !== 0) })
  const ofOne = (f) => JSON.stringify(f.events.filter((e) => e.s === 0))
  const kept = carryOver(broken(600_000), feed)
  ok(ofOne(feed) !== "[]" && ofOne(kept) === ofOne(feed) && kept.events.length === feed.events.length, "carry over: the unreadable calendar keeps its events")
  ok(kept.sources[0].error === "failed" && kept.sources[0].okAt === feed.generated, "carry over: the error stays, okAt is the last good read")
  const again = carryOver(broken(1_200_000), kept)
  ok(again.sources[0].okAt === feed.generated && ofOne(again) === ofOne(feed), "carry over: a second failure keeps the first okAt")
  ok(ofOne(carryOver(broken(8 * D), feed)) === "[]", "carry over: stops after 7 days")
  ok(ofOne(carryOver(broken(600_000), null)) === "[]", "carry over: no last feed is fine")

  const dry = await run([REPO + "/cloudflare/wall/builder/build-feed.mjs"], { env: { ...process.env, WALL_SITE: "http://127.0.0.1:8799", HOME: "/tmp/nohome" }, encoding: "utf8" })
  ok(/not reachable; nothing to do/.test(dry), "builder: Worker not live yet exits quietly (no failed runs)")
  console.log(`wall: ${n} checks passed`)
} finally {
  srv.close()
}
