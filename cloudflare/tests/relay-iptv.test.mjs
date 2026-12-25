// The relay's IPTV path with a stand-in provider (Miniflare answers the outside calls; nothing leaves this machine).
// Usage: node cloudflare/tests/relay-iptv.test.mjs   (needs `npm ci` in cloudflare/relay)
import assert from "node:assert/strict"
import { createRequire } from "node:module"
const req = createRequire(new URL("../relay/package.json", import.meta.url))
const { build } = req("esbuild")
const { Miniflare, Response: MfResponse, convertV4MiniflareOptions } = req("miniflare")
let n = 0
const ok = (c, m) => { assert.ok(c, m); n++; console.log("  ok  " + m) }

const src = new URL("../relay/src/index.ts", import.meta.url).pathname
const out = await build({ entryPoints: [src], bundle: true, write: false, format: "esm", external: ["cloudflare:*", "node:*"] })
let provider = () => new MfResponse("[]")
const asked = []
const mf = new Miniflare(convertV4MiniflareOptions({
  modules: true, script: out.outputFiles[0].text, compatibilityDate: "2025-01-01",
  outboundService: (r) => { asked.push(r.headers.get("user-agent")); return provider(r, asked.length) },
}))
const u = (a) => "http://relay/iptv?u=" + encodeURIComponent("http://p.example/player_api.php?username=u&password=p&action=" + a)
const get = async (a) => { asked.length = 0; const r = await mf.dispatchFetch(u(a), { headers: { Origin: "https://jmcdermott0.github.io" } }); return { status: r.status, text: await r.text(), ua: r.headers.get("x-jarvis-ua") } }
try {
  const big = JSON.stringify(Array.from({ length: 60_000 }, (_, i) => ({ stream_id: i, name: "Channel é " + i })))
  provider = () => new MfResponse(big, { headers: { "Content-Type": "application/json" } })
  let r = await get("get_live_streams")
  ok(r.status === 200 && r.text === big, "a JSON list passes through whole")
  provider = () => new MfResponse(big, { headers: { "Content-Type": "text/html; charset=UTF-8" } })
  r = await get("get_live_streams")
  ok(r.status === 200 && r.text === big && asked.length === 1, "a JSON list labelled as a web page passes through whole")
  provider = (_, i) => i === 1 ? new MfResponse("\n<!DOCTYPE html><title>Blocked</title>", { headers: { "Content-Type": "text/html" } }) : new MfResponse("[1]", { headers: { "Content-Type": "application/json" } })
  r = await get("get_live_streams")
  ok(r.status === 200 && r.text === "[1]" && asked.length === 2 && r.ua === asked[1], "a block page is skipped and the next name is tried")
  provider = () => new MfResponse("<html>Blocked</html>", { headers: { "Content-Type": "text/html" } })
  r = await get("get_live_streams")
  ok(r.status === 502 && r.text.includes("provider_refused"), "only block pages: refused, so the phone tries the next relay")
  provider = () => new MfResponse("", { headers: { "Content-Type": "text/html" } })
  r = await get("get_live_streams")
  ok(r.status === 200 && r.text === "", "an empty answer is passed on as empty")
  // Redirects are followed by the relay itself: to a public host yes, into a home network never.
  provider = (r) => new URL(r.url).hostname === "p.example" ? new MfResponse(null, { status: 302, headers: { Location: "http://cdn.example/x" } }) : new MfResponse("[2]", { headers: { "Content-Type": "application/json" } })
  r = await get("get_live_streams")
  ok(r.status === 200 && r.text === "[2]", "a redirect to another public host is followed")
  for (const to of ["http://192.168.1.1/", "http://[::1]/", "http://[::ffff:10.0.0.1]/", "http://0x7f.1/", "file:///etc/passwd"]) {
    let inside = 0
    provider = (r) => { if (new URL(r.url).hostname === "p.example") return new MfResponse(null, { status: 302, headers: { Location: to } }); inside++; return new MfResponse("secret") }
    r = await get("get_live_streams")
    ok(r.status === 502 && inside === 0, "a redirect to " + to + " is refused")
  }
  for (const h of ["[::1]", "[fd00::1]", "2130706433", "100.64.0.1", "box.local"]) {
    const x = await mf.dispatchFetch("http://relay/iptv?u=" + encodeURIComponent(`http://${h}/player_api.php?username=u`), { headers: { Origin: "https://jmcdermott0.github.io" } })
    ok(x.status === 404, "a link to " + h + " is refused")
  }
  const s = Math.floor(Date.now() / 1000), show = (title, a, b) => ({ title, start_timestamp: s + a * 3600, stop_timestamp: s + b * 3600 })
  provider = () => new MfResponse(JSON.stringify({ epg_listings: [show("old", -6, -4), show("west", -3, -2), show("now", -1, 1), show("far", 8, 9)] }), { headers: { "Content-Type": "application/json" } })
  const g = await mf.dispatchFetch(u("get_simple_data_table") + "&window=1", { headers: { Origin: "https://jmcdermott0.github.io" } })
  ok((await g.json()).epg_listings.map((x) => x.title).join() === "west,now", "the guide window keeps the last 3 hours for West feeds")
  provider = () => new MfResponse("{}", { status: 429, headers: { "Retry-After": "7" } })
  const q = await mf.dispatchFetch("http://relay/rd/rest/1.0/user", { headers: { Origin: "https://jmcdermott0.github.io" } })
  ok(q.status === 429 && q.headers.get("retry-after") === "7" && /retry-after/i.test(q.headers.get("access-control-expose-headers") || ""), "Real-Debrid's Retry-After reaches the phone")
} finally { await mf.dispose() }
console.log(`relay iptv: ${n} checks passed`)
