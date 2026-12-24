// McD-Server status page for the house (port 8788, home network only). Read-only.
//   GET /health       {"ok":true,"name":"mcd-server"}
//   GET /status.json  the Wall feed builder's last result, each TV's Jarvis version, and the last log lines
// Run by launchd (com.mcd.jarvisserver.serve). It holds no logins, links or keys.
const http = require('http')
const fs = require('fs')
const path = require('path')
const DIR = path.join(process.env.HOME, 'Library/Application Support/JarvisServer')
const PORT = Number(process.env.MCD_PORT || 8788)

const readJson = (f) => { try { return JSON.parse(fs.readFileSync(path.join(DIR, 'status', f), 'utf8')) } catch { return null } }
const tail = (f, n) => {
  try { return fs.readFileSync(path.join(DIR, 'logs', f), 'utf8').trimEnd().split('\n').slice(-n) } catch { return [] }
}
function status() {
  return {
    at: new Date().toISOString(),
    feed: readJson('feed.json'),
    feedLastFail: readJson('feed-last-fail.json'),
    tvs: readJson('tvs.json'),
    logs: { feed: tail('feed.log', 12), tvupdate: tail('tvupdate.log', 40) },
  }
}
function send(res, code, body) {
  const s = JSON.stringify(body)
  res.writeHead(code, { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(s), 'Cache-Control': 'no-store' })
  res.end(s)
}
if (require.main === module) {
  http.createServer((req, res) => {
    const p = (req.url || '').split('?')[0]
    if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, { error: 'method' })
    if (p === '/health') return send(res, 200, { ok: true, name: 'mcd-server' })
    if (p === '/status.json') return send(res, 200, status())
    return send(res, 404, { error: 'not found' })
  }).listen(PORT, '0.0.0.0')
}
module.exports = { status }
