// Signed requests between the feed builder (McD-Server) and the Wall Worker.
// The builder holds an Ed25519 private key that never leaves McD-Server. The Worker holds only the public
// key (FEED_PUBKEY, not a secret). So no shared secret has to be typed into the Cloudflare dashboard.
//
// Signed text: METHOD \n PATH?QUERY \n TIMESTAMP(ms) \n SHA-256(body) hex
// Headers:     X-Jarvis-Ts, X-Jarvis-Sig (base64url of the 64-byte signature)

const enc = new TextEncoder()
export const MAX_SKEW_MS = 5 * 60_000

export function b64u(bytes) {
  let s = ""
  for (const b of new Uint8Array(bytes)) s += String.fromCharCode(b)
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")
}

export function unb64u(s) {
  const t = String(s).replace(/-/g, "+").replace(/_/g, "/")
  const bin = atob(t + "=".repeat((4 - (t.length % 4)) % 4))
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}

async function sha256Hex(bytes) {
  const d = await crypto.subtle.digest("SHA-256", bytes)
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("")
}

export async function signedText(method, pathAndQuery, ts, bodyBytes) {
  return enc.encode(`${method.toUpperCase()}\n${pathAndQuery}\n${ts}\n${await sha256Hex(bodyBytes || new Uint8Array())}`)
}

/** Node side: headers for one request. privateKey is a CryptoKey (Ed25519, "sign"). */
export async function signHeaders(privateKey, method, pathAndQuery, bodyBytes) {
  const ts = String(Date.now())
  const sig = await crypto.subtle.sign("Ed25519", privateKey, await signedText(method, pathAndQuery, ts, bodyBytes))
  return { "X-Jarvis-Ts": ts, "X-Jarvis-Sig": b64u(sig) }
}

/** Worker side: true when the request carries a fresh, valid signature. bodyBytes = the exact bytes read. */
export async function verifyRequest(req, pubkeyB64u, bodyBytes) {
  if (!pubkeyB64u) return false
  const ts = req.headers.get("x-jarvis-ts") || ""
  const sig = req.headers.get("x-jarvis-sig") || ""
  if (!/^\d{13}$/.test(ts) || !sig || Math.abs(Date.now() - Number(ts)) > MAX_SKEW_MS) return false
  try {
    const key = await crypto.subtle.importKey("raw", unb64u(pubkeyB64u), { name: "Ed25519" }, false, ["verify"])
    const u = new URL(req.url)
    return await crypto.subtle.verify("Ed25519", key, unb64u(sig), await signedText(req.method, u.pathname + u.search, ts, bodyBytes))
  } catch {
    return false
  }
}
