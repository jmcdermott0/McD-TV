# Working on Jarvis

Read HANDOFF.md first. It explains the parts and how they fit. This file holds the rules every session and every agent follows.

## Budget rule: Cloudflare Workers Free plan

The relay (cloudflare/relay, Worker jarvis-relay) and the Wall (cloudflare/wall, Worker jarvis-wall) run on the Cloudflare Workers Free plan since December 2026. Netlify no longer hosts the relay or the Wall and its folders are gone from the repo; do not deploy there. One thing still runs there and must stay: the old relay site `jarvis-rd` is the second try for the IPTV channel list (`Endpoints.RELAY_FALLBACK`, `JARVIS_RELAY_FALLBACK`). Some providers refuse Cloudflare and answer Netlify. Do not remove it from the lists and do not delete that site. Its source is in git history (`rd-proxy/` at commit 21cb0e4). Deploys are free. The limits are per day, for the whole account, reset 00:00 UTC:

- 100,000 Worker requests. Static pages (public/) do not count.
- 10 ms of CPU per request. Never parse calendars, big JSON or anything heavy in a Worker. Pass bodies through as streams. The Wall feed is built outside the Worker for this reason: by GitHub Actions (`.github/workflows/wall-feed-build.yml`, one long run that builds every 10 minutes) and by McD-Server once `tools/mcd-server` is installed.
- D1 (relay): 100,000 rows written, 5 million rows read. KV (Wall): 1,000 writes, 100,000 reads, 1 GB. The feed uses 144 writes a day; each new photo is one write. No R2: it needs a card on file.
- No secrets in Cloudflare. Wall keys come from the house key (`data/WallAuth.kt`); the feed workflow proves itself with a GitHub OIDC token.
- Test Worker changes with `bash cloudflare/tests/run-local.sh` (local, deploys nothing) before you push.

## Other costs

- GitHub Actions and GitHub Pages are free here. Build APK and QA run on app changes; Web QA runs on docs/ changes.
- ntfy.sh (the TV link) has per-IP rate limits. Do not add polling loops faster than every 10 seconds.
- ESPN's public scoreboard is free but be polite: counts use one request per league; the full week loads only when a league is opened.

## Before you remove a fallback

"Nothing used it yesterday" is not proof. A fallback is idle until the day it is the only thing that works. On December 24, 2026 the Netlify IPTV relay was removed after a day with no requests; the next morning the provider refused the house and Cloudflare, and Live TV was empty on every updated TV. Emulator QA uses a made-up playlist and never calls a real provider or a relay, so it cannot catch this. Keep the fallback, or prove with the real provider that the first path covers its case.

## House rules

1. J adds addons, playlists and websites himself. Never hardcode third-party addons, IPTV providers or torrent indexers.
2. Video never passes through the relay. Only small metadata (channel lists, guide rows, links) does.
3. Never put passwords, API keys, tokens or IPTV credentials in code, commits, logs or replies. J pastes them himself.
4. User-facing text: short plain sentences, no em dashes. Never name the model provider in the app.
5. Do not label content politically. J controls "Topics to skip".

## State machines

Any flow with phases (loading, retrying, waiting, failed) follows STATE-MACHINES.md: one state value (enum, sealed type, or a web `{status}` object replaced whole), transitions in one pure place, one way into a terminal state that also cancels timers, async answers checked against the current request (generation, key or token), and a test. Add or update its row in STATE-MACHINES.md in the same change.

## How to check work

- Kotlin unit tests: `bash tools/run-unit-tests.sh`
- Kotlin syntax (no Android SDK here): tree-sitter-kotlin parse of the changed files. CI builds the APK.
- Web app: its code is `docs/app/js/*.js` and `docs/app/app.css`; `index.html` holds the markup, `const BUILD` and the script tags. Run `node --check` on each script, then `python3 tools/webtest/srv.py &` and `node tools/webtest/qa.mjs` and `node tools/webtest/sw-qa.mjs` (needs `npm install` in tools/webtest).
- Run `node tools/webtest/bump-build.mjs` on every web change. It sets `const BUILD` and every `?v=` together, so phones pick up the new version and never mix files of two versions. Web QA fails if they differ.
- A new script file goes in three places: a `<script src="js/...?v=BUILD">` tag in index.html (order matters: the files share one scope and a file may only use, at load time, what an earlier file defines), `APP_FILES` in `docs/app/sw.js`, and nothing else; `bump-build.mjs --check` compares the two lists.

## Shipping

Work on a branch, open a pull request, run Build APK and QA on the branch (Actions tab or `gh api`), merge, and confirm that Build APK published the Release. A merge to main that touches the app is a release to every TV. Addresses live in `data/Endpoints.kt`; `EndpointsTest` fails the build on a stale account name.

## Focus agents

.claude/agents/ holds four specialists: live-tv, web-app, tv-app and qa. Give each one a single area. They report findings and changes; the main session reviews, tests and commits.
