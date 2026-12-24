#!/usr/bin/env node
// Prints the latest Jarvis release as one line: "<versionCode> <size> <sha256 or -> <download url>".
// The tag is v0.2.N and N is the app's versionCode (app/build.gradle.kts).
const r = await fetch("https://api.github.com/repos/jmcdermott0/McD-TV/releases/latest", {
  headers: { Accept: "application/vnd.github+json", "User-Agent": "mcd-server" },
  signal: AbortSignal.timeout(30_000),
})
if (!r.ok) { console.error(`release lookup failed: HTTP ${r.status}`); process.exit(1) }
const j = await r.json()
const m = /^v\d+\.\d+\.(\d+)$/.exec(j.tag_name || "")
const a = (j.assets || []).find((x) => x.name === "Jarvis.apk")
if (!m || !a) { console.error("release has no version or no Jarvis.apk"); process.exit(1) }
const url = a.browser_download_url
if (!/^https:\/\/github\.com\/jmcdermott0\/McD-TV\/releases\/download\//.test(url)) { console.error("unexpected download address"); process.exit(1) }
const sha = /^sha256:([0-9a-f]{64})$/.exec(a.digest || "")
console.log(`${m[1]} ${a.size} ${sha ? sha[1] : "-"} ${url}`)
