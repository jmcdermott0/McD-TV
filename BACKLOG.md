# Backlog

Ranked upgrades from the October 2026 review by the four focus agents (.claude/agents). Effort: S small, M medium, L large. "Relay" marks items in the relay Worker (`cloudflare/relay`). Deploys are free; the limits are in CLAUDE.md.

## Done October 18 (device identity, JARVIS integration spec)

- Every TV has a name (pref `tv_label`, TV Settings > This TV or Control page > This TV, prefill Living Room TV / Office TV / The Wall) and a platform from the real maker and model (`TvIdentity.kt`; known models only: AFTHY7ABBA = Fire TV, the Office TV). `tv_link` carries label, platform, maker, model and version. The Control page lists every TV in the house (Find my TVs on the house topic) with name, platform, version, on or off and last seen, and can open that TV's page or start and stop its Wall. The web app names the linked TV in the header pill, lists every TV under Settings > Your TV with what it plays, and (with more than one TV) the pill opens a picker; Play on TV and Open on TV carry `to: <device id>`. Now playing per TV (`NowPlaying.kt`, "tv_status" on the house topic on play, pause and stop, at most once per 10 s). Wall start, stop and mode (photos only, or photos and calendar) from the Control page. Open: the Wall stick's real model is not known yet; when it posts `tv_link`, read its `model` from the Control page (shown next to the platform) and add it to `TvIdentity.KNOWN_MODELS` as "Fire TV Stick". Old `mcdtv_tvs` entries with no device id stay until Forget.

## Done October 16

- Real-Debrid name filter: RD refuses names with WEB-DL, WEB.x264, WEB.H264, HDTV.x264 or HDTV.XviD (exact case, rule of October 14, 2026) with error 35. Those sources sort last and show "May be blocked" (`RdFilter`, TV and web). A source RD refused is skipped for 6 hours. Play best source tries 8 and does not stop early: RD refuses more names than the published tags. The rule changes often: update `RdFilter.TAGS` and `RD_TAGS` together.

- Real-Debrid probe (real data, see the project doc rd-probe-2026-10-16.md): since October 14, RD refuses most torrents at addMagnet (HTTP 451, error 35), clean names and tagged names alike, with the device sign-in and with a personal API token, through the relay. Some hashes are accepted (Tears of Steel). Torrents already in the account still play. The error 35 text no longer says "by its name" (TV and web).
- Real-Debrid add throttle (real data, October 17): an addMagnet a few seconds after another add gets HTTP 451 error 35, the same answer as a blocked file, even for files RD accepts with a 26 s gap. After one fast add, allowed files stay refused for more than 30 s; 2 minutes of quiet cleared it. So many October 16 refusals were the throttle, not blocks; Paw Patrol and The Odyssey hashes are still refused with full gaps. Fix (TV `RdLimiter.kt`, web `rdSlot`/add gate): one add per 25 s per device (kept across restarts), all RD calls at most 1 per 250 ms and 120 per minute, 429 / error 34 pauses all calls (Retry-After, else 5, 15, 30 s) and Play best source stops, the torrent list is cached 60 s, sources already in the account are tried first, and only refusals after a full gap are remembered. Background Noise tries account sources plus at most 2 adds per round. Open: devices do not share the add gap (two devices adding within 25 s can still trip the throttle); the relay does not forward Retry-After (next relay deploy: forward it and expose it with Access-Control-Expose-Headers).
- IPTV provider sources (October 18, real data): J's provider's app API has 28,795 movies and 8,602 shows, 98% with TMDB ids (string or number). Every Sources screen (TV `XtreamVod.kt` / `IptvVod.kt`, web `IV` module) now lists matching copies as "Your IPTV provider", first, and Play best source plays them before any Real-Debrid call. Index refreshes every 24 h; episode lists 6 h. Verified on J's Mac: PAW Patrol S1E1 from the provider played in IINA. The Odyssey (2026) is not in the provider. The account plays one stream at a time (max_connections 1). Live TV on the web: player apps get the provider's .ts link when it allows .ts; IINA stopped at 1:20 and replayed on .m3u8, and played on with .ts (verified on J's Mac). Not yet verified: IPTV playback and list download time on a Fire stick.
- TV link: TVs announce their current link on the house topic ("tv_link", answer to a phone's "tv_who", at most once per 20 s; at start only when the link changed or 11 h passed). The web app finds TVs through the house (Settings > Find my TVs, and once per app open when the TV does not answer) and relinks to the same TV (device id, or a unique name). The web app also takes the house link the Control page saved in `mcdtv_tvs`, so a phone syncs with the house with no TV answering. Data behind it: the saved Fire TV link got no answer for 12 h while two TVs were active on the house topic.

## Done in the October 12 overnight run

- Live TV: Huntsville call signs go to Local even with "News" in the name (TV and web); a failed guide fetch retries after 90 s (the TV kept an empty guide for 6 hours); the web guide cache survives app launches (15 minutes, per playlist, no login stored); My Guide and For You use the event and game fallbacks; "Tap to play" in the web Live TV player.
- Web app: updates wait during playback, source lookups, sign-in and the hand-off question ("Update ready. Tap to update."); service worker cache tied to BUILD with a 3 s shell timeout; Settings > Recent errors; watchlist edits queue while the TV is off; the dead Websites route is gone; shared b64u and sha helpers.
- TV app: "Still watching?" after 3 automatic episodes; the Home hero holds still while focused; LEFT/RIGHT presses add up into one seek; HouseSync compares settings when they change (60 s fallback, 10 s after a failure) instead of every 4 s; the screen may sleep after 10 minutes paused; the update screen says leaving stops the download; one app-wide image loader (RGB565 JPEGs, bounded caches).
- Real-Debrid: plain messages for refusals; a refused token refresh asks to reconnect and no longer clears the sign-in on every linked TV.
- Web QA: TMDB and ntfy mocked as 200; checks for the update prompt, error log, watchlist queue, guide cache and Live TV tap to play.

## Done in the October 10 agent run (commits 269f649 to e1634b4)

- Live TV: West feeds keep their own guide (`gkey` / `LiveFill.guideKey`); event channels show their game as the current program; ESPN, FOX, CBS, SECN, ACCN and BTN rows with no guide show the live or next game from loaded schedules; Huntsville stations first in Local and Games. TV and web.
- Web app: a TV that is off fails in about 6 s (`tvAlive`); "Tap to play" when the iPhone blocks autoplay; play position saved on background (hidden, pagehide, freeze); Settings > Check network.
- TV app: R8 and resource shrinking on release; baseline profile with profileinstaller; "Try next source" when playback fails; Back returns to the row and tile on Home.
- Follow-ups: call-sign-only stations ("WHNT News 19") land in News, not Local (change `LO.section` and `sectionFor` together); give `LiveGuide.kt` and `LiveForYou` the `LiveFill.nowNext` fallbacks; add "Tap to play" to the web Live TV player; check Live TV load time on a Fire stick; mock TMDB and ntfy as 200 in Web QA so the "OK" path of Check network is tested.

## Done in the October 11 cleanup

- Removed the unused account server (`server/`) and the app's Account page and its 2-minute background loop.
- Web app: "TV online" now turns to "TV offline" when the TV stops answering; the live link to the TV reconnects after the app comes back from the background; Live TV makes 8 ESPN requests on open instead of 36; the search page no longer scrolls sideways on phones.
- TV app: "Join my other TVs" waits 10 s between checks instead of 3 s (it could trip ntfy.sh's rate limit for the whole house).
- Web QA in CI (`.github/workflows/web-qa.yml`, tests in `tools/webtest/`).
- CLAUDE.md with the Netlify budget rule, and four focus agents.

## Done December 23 (review items 1, 2, 3, 9, 10, 11, 15, 16)

- Addresses: every address in `data/Endpoints.kt`; the QR code, install guide and update check no longer name the old GitHub account (`EndpointsTest`).
- Netlify folders removed. The Netlify IPTV fallback was removed too and put back on December 24: the provider needed it that morning (see CLAUDE.md, "Before you remove a fallback"). Wall feed: the GitHub builder really builds every 10 minutes now, and the Wall says "Calendar last updated ..." when the feed is 45 minutes old (`WallFeedAge`).
- Watch history and episode progress live in their own settings file (`mcdtv_history`, `HistoryStore`); the 15-second save no longer rewrites every setting, and a read parses the list only after it changed.
- Movie buffer: 48 MB on 1 GB sticks (`VodBuffer`); other TVs unchanged.
- A Wall TV opens Jarvis by itself when it starts (`BootStart`). An install from outside (adb, Downloader) no longer opens Jarvis; only Jarvis's own Update now does (`StartRules`).
- Tests: updater rules on a real release answer, Multiview tile phase, join-with-a-code rules, start rules (`UpdateRulesTest`, `MultiviewTileTest`, `HouseJoinRulesTest`, `StartRulesTest`).
- `tools/mcd-server`: Wall feed builder, TV updates over adb, status page. Written and tested as far as possible off the machine; not installed on McD-Server yet.

## Night Ops redesign: what is left (design canvas "Jarvis UI Overhaul")

Done December 23 and 24: the quality letter (S, A, B, C) on the TV Sources screen and the web Sources page (`SourceTier`, `srcTier`); the stream meter on the Multiview setup page and the stream-limit note on a tile that can't play (`StreamSlots`); the Home banner for a favorite team's live or soon game (`HomeBanner`, `ui/HomeBannerCard.kt`); My Guide's panel, cells and headers in the new look (`ui/LiveGuide.kt`). To see them without a TV: the UI shots workflow (`.github/workflows/ui-shots.yml`) and the sample page `ui/QaGallery.kt`.

1. My Guide: the muted video preview and channel numbers from board "Live guide". The preview opens a provider stream on every focus change; with a one-stream account that needs care (a delay, and never while Multiview holds the stream). M
2. Multiview on one screen as on board "Multiview": tiles, a side panel (layout, audio, full screen) and the channel picker as a strip of chips and cards; the "One big, three small" layout; "Swap with the other tile" on a tile without a stream (needs a paused tile state: add it to `MultiviewTile`). L
3. Home banner: show it on the web app's Home too. S
4. One pass for the same margins and headers on every screen. Take the pictures with a push to a `shots/` branch. M

## McD-Server as the house relay (looked at December 24, not built)

What moved to McD-Server: the Wall feed builder and the nightly TV update (`tools/mcd-server`, waiting for the install on McD-Server itself), next to the house guide it already serves. What did not, and why:

- `/iptv` must not run from the house. The TV uses that route because some providers give this house's own address an empty channel list and answer the relay (`M3u.Route`). A relay on McD-Server calls from the house address, so it would get the empty list and the TV would accept it.
- `/house` and `/resume` (sync) are read by phones away from home. A second store on McD-Server would make two copies that disagree. McD-Server can hold the only copy if phones can reach it: a Cloudflare Tunnel from McD-Server, with the Worker left as a thin front. That needs J at McD-Server once (tunnel login) and a move of the D1 rows. L

## State machines (open items from the November 9 audit; details in STATE-MACHINES.md)

1. Web VOD player (`renderPlayer`) as a pure reducer with shared vectors, like QF: `brokenDone` means two things, and `started` and `goodT` are not reset per candidate. L
2. House membership: Joining (stamp 0) needs a timeout and a note in Settings. M
3. Profile photos (web): a failed send must not be undone by the TV's older copy. M
4. Real-Debrid client and token written as one unit (house-synced keys; high risk). M
5. Resume push: retry a failed "stopped" push. S
6. qf-net.mjs case C sometimes counts one freeze at 3 Mbps on the old page and the new one alike (flaky test). S

## Live TV (agent: live-tv)

1. Games matching parity with the TV: abbreviation pairs, one team plus "vs", guide titles near kickoff. M
2. TV guide: use the playlist's accepted user agent, keep a trimmed guide on disk for cold starts. M
3. "On now" strip on Favorites and Sports, plus a Comedy shortcut. S/M
4. Check My Guide and For You speed on a Fire stick now that they use the LiveFill fallbacks. S
- Relay: block IPv6 private addresses and redirects to internal hosts in `/iptv` (`cloudflare/relay/src/index.ts` still follows redirects and checks only IPv4 ranges).
- Relay: in `/iptv` `window=1`, keep listings that ended up to 3 hours ago (stop > now - 3 h), so West feeds on the web show the show on now (they read the East table 3 hours later; see HANDOFF, guide matching).

## Web and phone app (agent: web-app)

1. Apply a waiting update by itself when a busy state ends without a page change (closing the Live TV player). S
2. Recent errors: skip known harmless rejections (a TMDB 404 nobody waits for) so the list stays useful. S

## TV app (agent: tv-app)

- Play Next at credits (Nov 1): read the house "tv_guide" report's `playnext` block after the TVs update, to see which of J's real files carry a credits chapter (MKV from Real-Debrid, MP4 and MKV from the IPTV provider). If most carry only generic chapter names, the learned offset and the setting do the work. MP4 files with moov at the end are not read (no extra request on purpose). S

1. Jarvis Wall photos now decode as RGB565 (app-wide image loader): if gradients band, add `allowRgb565(false)` to the Wall's image request. S
2. Movie buffer on 1.5 and 2 GB devices: they keep the player's default (about 140 MB). Read `totalMem` and stalls from real TVs before changing it; `VodBuffer` only shrinks the buffer on 1 GB sticks. S
3. Boot start on Android 10 and later needs "draw over other apps" allowed once; McD-Server's TV updater does it over adb when it is installed (`tools/mcd-server`). Until then only Fire OS 7 sticks open the Wall by themselves after a power cut. S
- Risks: every launch sends a house sync request that every other TV answers; "TV started" goes to ntfy on every launch.

## QA

- Web QA now runs on docs/ changes. Next: run the Kotlin unit tests as a fast job before the 40-minute emulator job; mock TMDB and ESPN in the emulator QA so a vendor outage can't fail it.
