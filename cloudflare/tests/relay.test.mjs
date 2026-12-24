// Relay Worker checks under wrangler dev (run-local.sh): same answers as the Netlify functions it replaced (removed from the repo in December 2026).
import assert from "node:assert/strict"
import { createHash } from "node:crypto"
const B = process.argv[2] || "http://127.0.0.1:8787"
const O = { Origin: "https://jmcdermott0.github.io" }
let n = 0
const ok = (c, m) => { assert.ok(c, m); n++; console.log("  ok  " + m) }
const tag = (s) => (s + "_".repeat(22)).slice(0, 22)
const RUN = Math.random().toString(36).slice(2, 8)
const H = tag("house" + RUN), K = tag("setupsetup"), P = tag("profileA")
const get = (p, h = {}) => fetch(B + p, { headers: h })
const post = (p, body, h = {}) => fetch(B + p, { method: "POST", headers: { "Content-Type": "text/plain;charset=UTF-8", ...h }, body: JSON.stringify(body) })

// static page and unknown
ok((await get("/")).status === 200, "GET / serves the static page")
ok((await get("/nope")).status === 404, "unknown path 404")

// CORS
ok((await get(`/house?h=${H}&k=${K}`, { Origin: "https://evil.example" })).status === 403, "house: foreign origin 403")
const pre = await fetch(B + `/house?h=${H}&k=${K}`, { method: "OPTIONS", headers: O })
ok(pre.status === 204 && pre.headers.get("access-control-allow-origin") === O.Origin, "house: preflight 204 with ACAO")
ok((await get("/iptv?u=x")).status === 403, "iptv: no origin 403 (TV sends the web app origin)")
ok((await get("/invite?id=" + "a".repeat(20))).status === 403, "invite: no origin 403")
ok((await get("/rd/rest/1.0/user")).status === 403, "rd: no origin 403")
ok((await fetch(B + "/rd/rest/1.0/secret", { headers: O })).status === 404, "rd: path not in allow list 404")

// iptv validation (no outbound call)
ok((await get("/iptv?u=" + encodeURIComponent("https://p.example/get.php?username=a"), O)).status === 404, "iptv: only player_api.php")
ok((await get("/iptv?u=" + encodeURIComponent("http://192.168.1.5/player_api.php?username=a"), O)).status === 404, "iptv: private address refused")
ok((await get("/iptv?u=notaurl", O)).status === 400, "iptv: bad link 400")

// house
ok((await get(`/house?h=${H}&k=${K}`)).status === 404, "house: unknown 404 (TV, no origin)")
ok((await get(`/house?h=short&k=${K}`)).status === 400, "house: bad tag 400")
let r = await post(`/house?h=${H}&k=${K}`, { t: 1000, v: "AAA" })
ok(r.status === 200 && (await r.json()).ok === true, "house: first write")
r = await post(`/house?h=${H}&k=${K}`, { t: 900, v: "OLD" }, O)
ok((await r.json()).kept === "newer", "house: older t is kept out")
r = await post(`/house?h=${H}&k=${K}`, { t: 1000, v: "SAME" })
ok((await r.json()).kept === "newer", "house: equal t is kept out (old.t >= t)")
await post(`/house?h=${H}&k=${K}`, { t: 2000, v: "NEW" })
let j = await (await get(`/house?h=${H}&k=${K}`, O)).json()
ok(j.t === 2000 && j.v === "NEW", "house: newer t wins, read back")
ok((await post(`/house?h=${H}&k=${K}`, { t: 1, v: "x", ttl: 16 * 60_000 })).status === 400, "house: ttl over 15 min refused")
ok((await post(`/house?h=${H}&k=${K}`, { t: 1, v: "" })).status === 400, "house: empty value refused")
ok((await post(`/house?h=${H}&k=${K}`, { t: 1, v: "x".repeat(121_000) })).status === 413, "house: too big 413")
const C = tag("codecodecode")
await post(`/house?h=${H}&k=${C}`, { t: 5, v: "CODE", ttl: 60_000 })
await post(`/house?h=${H}&k=${C}`, { t: 1, v: "CODE2", ttl: 60_000 })
j = await (await get(`/house?h=${H}&k=${C}`)).json()
ok(j.v === "CODE2", "house: short-lived value is always replaced")
ok((await get(`/house?h=${H}&k=${C}`)).status === 404, "house: short-lived value is read once")
await post(`/house?h=${H}&k=${C}`, { t: 5, v: "RACE", ttl: 60_000 })
const both = await Promise.all([get(`/house?h=${H}&k=${C}`), get(`/house?h=${H}&k=${C}`)])
ok(both.filter((x) => x.status === 200).length === 1, "house: two reads at once, only one gets the code")

// invite
const id = "inviteid_" + RUN + "x".repeat(8)
ok((await post("/invite", { id, v: "CIPHER" }, O)).status === 200, "invite: create")
ok((await post("/invite", { id, v: "OTHER" }, O)).status === 409, "invite: same id again 409")
j = await (await get("/invite?id=" + id, O)).json()
ok(j.v === "CIPHER", "invite: read")
ok((await get("/invite?id=" + "z".repeat(20), O)).status === 404, "invite: unknown 404")
ok((await post("/invite", { id: "bad", v: "x" }, O)).status === 400, "invite: bad id 400")

// resume
const T1 = tag("titlemovie603"), now = Date.now()
r = await post(`/resume?h=${H}&p=${P}`, { k: T1, t: now - 5000, v: "POS1" })
ok((await r.json()).kept === true, "resume: first save kept")
r = await post(`/resume?h=${H}&p=${P}`, { k: T1, t: now - 9000, v: "OLDER" })
ok((await r.json()).kept === false, "resume: older save not kept")
ok((await post(`/resume?h=${H}&p=${P}`, { k: T1, t: now + 11 * 60_000, v: "FUT" })).status === 400, "resume: far-future time refused")
const nonce = "n".repeat(20), nh = createHash("sha256").update(nonce).digest("hex")
await post(`/resume?h=${H}&p=${P}`, { k: T1, t: now - 1000, v: "HANDOFF", nh })
j = await (await get(`/resume?h=${H}&p=${P}`)).json()
ok(j.e[T1].v === "HANDOFF" && !("nh" in j.e[T1]) && !("pp" in j.e[T1]), "resume: read back, nh never sent")
ok((await get(`/resume?op=pos&h=${H}&p=${P}&k=${T1}&n=${"w".repeat(20)}&pos=100`)).status === 404, "resume pos: wrong nonce 404")
ok((await get(`/resume?op=pos&h=${H}&p=${P}&k=${T1}&n=${nonce}&pos=1234.4`)).status === 200, "resume pos: right nonce 200")
ok((await get(`/resume?op=pos&h=${H}&p=${P}&k=${T1}&n=${nonce}&pos=5`)).status === 404, "resume pos: nonce is one use")
j = await (await get(`/resume?h=${H}&p=${P}`, O)).json()
ok(j.e[T1].pp === 1234 && j.e[T1].pt > 0 && j.e[T1].t >= j.e[T1].pt, "resume: pp/pt saved, t raised")
await post(`/resume?h=${H}&p=${P}`, { k: T1, t: Date.now() + 1000, v: "NEWER" })
j = await (await get(`/resume?h=${H}&p=${P}`)).json()
ok(j.e[T1].v === "NEWER" && !("pp" in j.e[T1]), "resume: newer save replaces entry and clears pp")
// prune to 300
const P2 = tag("profilePrune")
for (let i = 0; i < 305; i += 15) await Promise.all(Array.from({ length: 15 }, (_, x) => post(`/resume?h=${H}&p=${P2}`, { k: tag("t" + (i + x) + "_"), t: 1_000_000 + i + x, v: "v" })))
j = await (await get(`/resume?h=${H}&p=${P2}`)).json()
const ks = Object.keys(j.e)
ok(ks.length === 300 && !(tag("t0_") in j.e) && (tag("t314_") in j.e), `resume: pruned to 300 (got ${ks.length}), oldest dropped`)
// concurrent writers on one title: newest t must win
const T2 = tag("titletv1"), base = Date.now() - 60_000
await Promise.all(Array.from({ length: 20 }, (_, i) => post(`/resume?h=${H}&p=${P}`, { k: T2, t: base + i, v: "w" + i })))
j = await (await get(`/resume?h=${H}&p=${P}`)).json()
ok(j.e[T2].v === "w19", "resume: 20 writers at once, newest t wins")
console.log(`relay: ${n} checks passed`)
