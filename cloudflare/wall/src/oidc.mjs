// GitHub Actions OIDC: the feed builder workflow proves who it is with a token GitHub signs for each run.
// No secret is stored anywhere. The Worker checks GitHub's signature (RS256, keys from GitHub's JWKS) and
// that the token comes from this repository's main branch and from the feed workflow file.

const DEFAULT_ISSUER = "https://token.actions.githubusercontent.com"
let jwksCache = { url: "", at: 0, keys: [] }

function b64uBytes(s) {
  const t = String(s).replace(/-/g, "+").replace(/_/g, "/")
  const bin = atob(t + "=".repeat((4 - (t.length % 4)) % 4))
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}

const b64uJson = (s) => JSON.parse(new TextDecoder().decode(b64uBytes(s)))

async function jwks(url) {
  if (jwksCache.url === url && Date.now() - jwksCache.at < 3600_000 && jwksCache.keys.length) return jwksCache.keys
  const r = await fetch(url, { signal: AbortSignal.timeout(8000) })
  if (!r.ok) throw new Error("jwks " + r.status)
  const keys = (await r.json()).keys || []
  jwksCache = { url, at: Date.now(), keys }
  return keys
}

/**
 * True when req carries "Authorization: Bearer <GitHub OIDC token>" for opts.repo on main, made by opts.workflow.
 * opts: { repo, workflow, audience, issuer?, jwksUrl? }
 */
export async function verifyGithubOidc(req, opts) {
  const m = /^Bearer\s+([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]+)$/.exec(req.headers.get("authorization") || "")
  if (!m || !opts.repo) return false
  try {
    const head = b64uJson(m[1])
    const claims = b64uJson(m[2])
    if (head.alg !== "RS256") return false
    const issuer = opts.issuer || DEFAULT_ISSUER
    const now = Date.now() / 1000
    if (claims.iss !== issuer) return false
    if (!(claims.exp > now) || (claims.nbf && claims.nbf > now + 60)) return false
    const aud = Array.isArray(claims.aud) ? claims.aud : [claims.aud]
    if (!aud.includes(opts.audience)) return false
    if (String(claims.repository || "").toLowerCase() !== opts.repo.toLowerCase()) return false
    if (claims.ref !== "refs/heads/main") return false
    const wf = String(claims.workflow_ref || "").toLowerCase()
    if (!wf.startsWith(`${opts.repo}/.github/workflows/${opts.workflow}@`.toLowerCase())) return false
    const keys = await jwks(opts.jwksUrl || issuer + "/.well-known/jwks")
    const jwk = keys.find((k) => k.kid === head.kid) || (keys.length === 1 ? keys[0] : null)
    if (!jwk) return false
    const key = await crypto.subtle.importKey("jwk", { kty: jwk.kty, n: jwk.n, e: jwk.e, alg: "RS256", ext: true },
      { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"])
    return await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, b64uBytes(m[3]), new TextEncoder().encode(m[1] + "." + m[2]))
  } catch {
    return false
  }
}
