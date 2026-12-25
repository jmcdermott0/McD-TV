# Jarvis on Cloudflare (move from Netlify, December 2026)

On December 15, 2026 the Netlify sign-in said the account was suspended; the sites still answered, but the dashboard and its keys could not be reached. Netlify support answered on December 18 that the account is active. Jarvis stays on Cloudflare. Two Cloudflare Workers on the Workers Free plan replace both Netlify projects. No card, no secrets in the dashboard, no keys to type.

| Netlify (old) | Cloudflare (new) | Code |
|---|---|---|
| `jarvis-wall.netlify.app` (`wall/`) | `https://jarvis-wall.jmcdermott0.workers.dev` | `cloudflare/wall` |
| `jarvis-rd.netlify.app` (`rd-proxy/`) | `https://jarvis-relay.jmcdermott0.workers.dev` | `cloudflare/relay` |

If the account's workers.dev subdomain is not `jmcdermott0`, change it in `app/.../data/Endpoints.kt`, `docs/app/js/core.js` (`JARVIS_RELAY`, `JARVIS_WALL`), `docs/app/resume.html` and `.github/workflows/wall-feed-build.yml`.

## 1. Design

### Wall (one KV namespace)

| Netlify | Cloudflare | Notes |
|---|---|---|
| `public/index.html` | Workers static assets | Free; no Worker run. Opens signed in from Jarvis (`#k=` in the address). |
| `feed.mts` (`GET /api/feed`) | Worker streams KV `feed` | Same JSON (v2, `r: 1`). |
| ical.js in `feed.mts` | `src/feed-core.mjs`, run by `.github/workflows/wall-feed-build.yml` every 10 minutes | Same `expand()` code. CI checks it on the fixtures. |
| `photos.mts` + Blobs `wall-photos` | KV `photo:<id>` | Same ids, checks and cache header. |
| `calendars.mts` + Blobs `wall-config` | KV `config:calendars` | Links stay write-only. |
| env `WALL_KEY` | read key = HMAC(house key, `jarvis-wall\|read`) | Every TV and phone in the house makes the same key. The Worker keeps only SHA-256 hashes (KV `auth`). |
| env `UPLOAD_CODE` | upload key = HMAC(house key, `jarvis-wall\|upload`) | Nothing to remember: Jarvis on any house phone opens the page signed in. The Wall TV's QR code holds it too. |
| env `WALL_CALENDARS`, `WALL_LAT/LON/TZ` | optional secret, `vars` | Same meaning. |
| none | `POST /api/adopt` | A TV registers the house key hashes. Proof: its saved old Wall key, which the old Netlify site still accepts. Backstop: the feed workflow run by hand with `open_adopt` opens a 30-minute window. |
| none | `POST /api/import/photos` | A TV copies photos from the old site with its old key, 8 per call, same ids. |
| none | `POST /api/feed/push`, `GET /api/calendars/export` | Only the feed workflow: a GitHub OIDC token from this repo's `main` and `wall-feed-build.yml`. No secret is stored. An Ed25519 key (`builder/keygen.mjs`, `FEED_PUBKEY`) also works, for a builder on another computer. |

### Relay (one D1 database)

| Netlify | Cloudflare | Notes |
|---|---|---|
| `rd.mts` (`/rd/*`) | `/rd/*` | Same allow list and CORS. |
| `iptv.mts` (`/iptv`) | `/iptv` | Same checks and user agents. Panels on ports such as 8080 work (`allow_custom_ports`). |
| `house.mts` + Blobs `house` | D1 table `house` | "Newer t wins" in one upsert. Phone codes are read once (`DELETE ... RETURNING`). |
| `invite.mts` + Blobs `invites` | D1 table `invites` | `INSERT OR IGNORE`; old rows go on the next invite. |
| `resume.mts` + Blobs `resume` | D1 table `resume`, one row per title | Newest t wins in one upsert; newest 300 per profile. |

The Worker makes its tables itself. Wrangler makes the KV namespace and the D1 database on the first deploy. Nobody copies an id.

### Free plan fit (6 TVs, 2 phones)

| Limit | Use |
|---|---|
| 100,000 Worker requests a day | About 3,000 to 8,000. |
| 10 ms CPU per request | Each endpoint checks a key, runs one query or streams a body. |
| KV: 1,000 writes, 100,000 reads a day; 1 GB; 25 MiB a value | Feed 144 writes a day. Each new photo is 1 write. 1 GB holds about 2,000 photos at 0.5 MB. |
| D1: 100,000 rows written, 5 million read a day | About 1,000 written. |

## 2. What would break, and what this design does

1. **ical.js does not fit in 10 ms.** Measured: 0.5 MB took 390 ms, 3.3 MB took 4.9 s, and a trimmed cold run still took 32 ms. Free cron runs have the same limit. GitHub Actions builds the feed instead (free for a public repo). If a run is late, the TV keeps the last feed.
2. **Pages Functions have no cron and Pages adds nothing here.** Both are Workers with static assets.
3. **The relay keeps data.** `house`, `invites` and `resume` need compare-and-swap and more than 1,000 writes a day, so D1, not KV.
4. **R2 needs a card.** Photos are in KV. Limits: about 2,000 photos in total, and at most about 850 new photos in one day.
5. **The old keys were lost with the dashboard.** The TVs still have the old Wall key. The first updated TV proves it to the old site and registers keys made from the house key, so no key is ever typed again.
6. **The IPTV panel or Real-Debrid may refuse Cloudflare's addresses.** The apps tried Cloudflare first and Netlify second until December 23, 2026. That day the Netlify sites had served no Jarvis request in 24 hours, so the fallback was removed. The next morning the provider refused Cloudflare and Live TV was empty, so the IPTV fallback is back (`Endpoints.RELAY_FALLBACK`).
7. **No request logs on the relay.** `/iptv?u=` holds the IPTV login.
8. **Calendar links can't be read back** from Netlify. The names and colors come over by themselves; the links are pasted once.
9. **Old Blobs data stays on Netlify** (resume positions shared only there, invites). Each TV keeps its own Continue Watching, and each TV re-sends the house setup and Live TV favorites by itself.

## 3. Order of the move

1. Cloudflare account, workers.dev subdomain `jmcdermott0`, both Workers imported from GitHub (J, dashboard).
2. PR 2 merged and released: TVs and phones switch. The first TV with the Wall registers the house keys and copies the photos.
3. Calendar links pasted once (J, phone: Jarvis > Settings > House and devices > Wall photos and calendars).
4. Done December 23, 2026: the folders `wall/` and `rd-proxy/` are removed. **Keep both Netlify sites.**
   - `jarvis-rd` stays for good. It is the second relay for the IPTV channel list, and on December 24 it was the only one the provider answered.
   - `jarvis-wall` stays until the old-site proof (`OLD_SITE` in `wall/src/index.ts`) is out of the Worker. The Worker takes that address's word for a house's first keys, so whoever claimed the name after a delete could register keys of their own, read the calendar feed and upload photos.

Local test, deploys nothing: `bash cloudflare/tests/run-local.sh` (89 checks). CI runs it on every change under `cloudflare/`.
