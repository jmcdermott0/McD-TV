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
} finally { await mf.dispose() }
console.log(`relay iptv: ${n} checks passed`)
