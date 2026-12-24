# State machines in Jarvis

Every flow in Jarvis that has phases (loading, retrying, waiting, failed and so on) is listed here. For each one, this file gives the code that owns it, its states, its tests, and what is still loose. Read this before you change any flow that has states. When you add a flow like that, add its row.

Audit: November 9, 2026. The TV player, TV data and sync, TV screens and the web app were read in full.

## The house rule

1. **Keep one value for the state.** Do not use several booleans or nullable variables that must agree. Use an `enum`, a `sealed` type, or, on the web, a `{ status, ... }` object that you replace whole and never change in place.
2. **Put the transitions in one place.** Use a pure function or class in `data/` (TV) or a pure module function (web) that takes an event and returns the next state or an action. The screen only carries out what that code decides.
3. **Make one way in for terminal states.** A failure goes through a single function that also cancels timers and jobs. An example is `PlayerScreen.fail()`.
4. **Check async answers against the current request.** An answer to an older request must be dropped. Use a generation counter, a request key or a captured token, as `connGen`, the `RDL` poll's `mine` and the `LV` load key do.
5. **Test it.** On the TV, a JUnit test of the pure part. On the web, a vector or `qa.mjs` step that drives the real functions with slow stand-ins. The best example to copy is `PlaybackRescue` with `PlaybackRescueTest`.

Good examples already in the code:

- TV: `PlaybackRescue`, `PlayNextTrigger`, `NextEpisode.Result`, `RdLimiter` and `RdAddGate` (clock injected), `KeepAwake`, `WallWatch`, `Load<T>` with `rememberLoad`, and the sealed `Screen`, `RemoteNav` and `SettingsDialog`.
- Web: `LV`'s `st.status` (`idle|none|loading|ok|error`, replaced whole, key-guarded), `S.status` with `setStatus()`, the `QF.monitor` vectors shared with the TV, and the `rdSlot` and `rdAddGate` promise queues.

## Registry

Status values:

- **explicit**: one state value with a pure transition, and tested.
- **fixed 11-09**: the bug is fixed and the flow is guarded, but the states are still not one type.
- **open**: listed in BACKLOG.md.

### TV player

| Machine | Owner | States | Status | Tests |
|---|---|---|---|---|
| Player phase | `player/PlayerScreen.kt` `fail()` | Playing, Reconnecting, SwitchingSource, Restarting, Failed (terminal) | fixed 11-09: every failure goes through `fail()`, which stops the player and cancels `rescueJob` and `retryJob`. Before, the live "keeps freezing" panel played on behind itself, and a reconnect job could reload a source behind an error. | glue untested; `PlaybackRescueTest` covers the decider |
| Rescue decider | `data/PlaybackRescue.kt` | RECONNECT, FROM_START, NEXT_SOURCE, SKIP_AHEAD, GIVE_UP | explicit | `PlaybackRescueTest` |
| Quality step-down | `PlayerScreen.onStruggle`, `QualityTele` | NATIVE, CAPPED, SWITCH_ASKED, LOCKED | fixed 11-09: LOCKED no longer steps down again, so a 1080p stall no longer logs a "4K" step and biases `QualityMemory` | `QualityFallbackTest`, `QualityVectorsTest` (StallWatch) |
| Sleep timer | `data/SleepTimer.kt`, `PlayerScreen` `AppSleep` | Off, At(minutes, deadline), EndOfVideo | explicit (11-10): one app-wide timer, so it survives a source or episode change; it drops if no player runs for 3 minutes. EndOfVideo blocks the early Play next card. | `SleepTimerTest` |
| Play Next card | `ui/UpNext.kt`, `data/PlayNext.kt` `PlayNextTrigger` | Hidden, Showing, Held, Dismissed, then the end card | fixed 11-09: `hold()` puts back a SHOW the screen could not use (next episode not known yet, a failure, "Still watching?"), so the card still comes. The card takes no keys after the player fails. | `PlayNextTest` (23) |
| Multiview tile | `data/MultiviewTile.kt` (carried out by `ui/MultiviewScreen.kt`) | Playing, Retrying, Failed | explicit (12-23): one `Phase` value; `onReady` and `onError` decide every change. Kept from 11-09: a picture earns a fresh retry, and a failed tile is prepared again on resume. | `MultiviewTileTest` |
| Live retry budgets | `PlayerScreen` `networkRetries`, `busyTries`, `tsTried`, `recoveries` | NetRetry(n), Busy409(n), TsFallback, StallRecover(n) | open: these budgets do not share one cap (they do not overlap in practice) | `StreamDiagTest` (busyWait) |
| Stall watch | `data/QualityFallback.kt` `StallWatch` | stall list plus `started`, `seekPending` | fixed 11-10: `onSeek(now)` ignores buffering only for 2 s after the seek, so a seek inside the buffer no longer hides the next stall | `QualityFallbackTest` |
| Live zap / pre-swap | `ui/LivePlayer.kt` | Zapping, Resolving, Playing | open (no bug found; depends on effect order) | none |
| Captions default | `data/Captions.kt` `CaptionDefault`, glue in `PlayerScreen` `applyCaptions` | Waiting, NoCaptions, English, NoEnglish, DefaultOff, Chosen | explicit (11-11): one `CaptionState`; `onTracks` decides Select, TurnOff or None. A change to the caption parameters that Jarvis did not make is the CC menu (`onUserChange`), so Jarvis never switches it back. The pick holds for that title only (`Captions.carried`), in memory. | `CaptionsTest`; emulator QA 4cap |
| Holiday intro sound | `ui/IntroScreen.kt`, `data/HolidayIntro.kt` | Original, HolidayTrack (video muted); both players Released | explicit (11-11): one value (`IntroSound`), set by the pure `HolidayIntro.start(holiday, trackBuilt)`; one change, `afterTrackError()` (back to Original, so the intro is never silent); the video's volume always comes from `videoVolume(sound)`. The track starts once, when the video first plays, at the video's position. Both players are released in one `onDispose`, so a skip or the end stops both. Snow and greeting read the video's position, not a second timer. Holiday mode off: Original, volume untouched. | `HolidayIntroTest`, `HolidayTest` (source check), QA 1b |

### TV data and sync

| Machine | Owner | States | Status | Tests |
|---|---|---|---|---|
| App update | `data/Updater.kt`, rules in `data/UpdateRules.kt` | Idle, Checking, Downloading, HandedOver, Failed | rules explicit (12-23): what a release answer holds, newer or not, when a check is due, a whole download, and when Update now comes back are pure and tested. A download from outside this repo's releases is refused and a cut download is not installed. The Compose state in `Updater` is still several values (`busy`, `checking`, `handedOverAt`). Kept from 11-09: `busy` stays on until the installer answers or 3 minutes pass. | `UpdateRulesTest` (real release answer) |
| House membership | `data/HouseSync.kt` `join`/`leave` | Member, Joining (stamp 0), CopyOnceWaiting (`house_once`) | fixed 11-09: `leave()` ends a pending copy-once, and copy-once into the house you are already in stays Member. Before, both cases cut off profile sync and the tv_link announce for good. Open: Joining has no timeout. | none |
| Join with a code | `data/HouseJoin.kt`, rules in `data/HouseJoinRules.kt` | Offered, Waiting(code, since), Joined, TimedOut | explicit (12-23): topic, key, invite, the 15-minute wait and the offer rule are pure. The topic and key are checked against the phone's math. | `HouseJoinRulesTest` |
| Opens by itself | `data/StartRules.kt`, receivers in `data/UpdateReceiver.kt` | after an update: reopen only after Jarvis's own update; at TV start: only a Wall TV | explicit (12-23) | `StartRulesTest` |
| Relay listener | `data/Relay.kt` `listen` | generation per link | fixed 11-09: an old listener can no longer write `relay_since` after "New link" | none |
| IPTV VOD index | `data/IptvVod.kt` | Memory, File, Downloading(account), Failed | fixed 11-09: a load is shared only with callers of the same account. Before, a new playlist could wait on the old account's index and build its links. Route fallback (12-11, issue #62): downloads share Live TV's route memory (`live_route`, per TV, 24 h TTL) — preferred route first, then the other when the first gives no titles, sequential, one relay call per action, playback links stay direct. A rejected sign-in never falls back. Empty or failed downloads name their reason in Recent errors instead of vanishing, and empty episode answers are not cached for 6 h | `XtreamVodTest` (parsing; relay fallback: direct-empty then relay-full, fresh RelayFirst, auth error makes no relay call, both-empty names the reason) |
| Extra guide cache | `data/GuideExtra.kt` | Fresh (6 h), Partial (1 h), Failed (retry 10 min) | fixed 11-09: another playlist's rows are never served, and a partial load (McD-Server away) is fetched again after an hour, not 6 | `GuideExtraTest` (parsing) |
| Provider guide cache | `data/Epg.kt` | Empty, Fresh, Failed-90s, Expired | open (mostly sound: mutex) | `EpgTimeTest`, `GuideMatchTest` |
| Playlist load | `data/Live.kt` `M3u` | Cached, Loading (DirectFirst, RelayFirst), Failed (30 s) | fixed 11-10: a failure is kept for 30 s (no retry storm unless forced), and `maxConnections` resets when the playlist changes. Fixed 12-08: an empty parse no longer ends the load. The user-agent loop accepts only a body that parses to channels, the Xtream path reports why a signed-in attempt gave no channels (with the account expiry), and an empty result names its reason from the parse counts (empty file, web page, not a playlist, movies/series only), notes it in Recent errors, and serves the session's last good list for the same link instead of the error when one exists. Route memory (12-10): the Xtream channel list is asked direct first (DirectFirst); when the provider gives this TV no channels but answers the Jarvis relay, the relay serves the list and the route is remembered per TV (`live_route`, never house-synced), so loads go RelayFirst for 24 h. After the 24 h TTL the record is stale and the next load is DirectFirst again, so a provider that answers this house once more is picked back up. A rejected sign-in throws at once and never falls back to the other route | `M3uTest` (parse stats: empty body, VOD-only, HTML body; load: next user agent after an empty body, empty-file and VOD-only reasons; relay fallback: direct-empty then relay-full, fresh RelayFirst, stale record back to DirectFirst, auth error makes no relay call) |
| Real-Debrid sign-in / tokens | `data/RealDebrid.kt` | Disconnected, Valid, Expired, Refreshing, GrantDead | open (high risk: house-synced keys) | `RdErrorsTest` |
| Resume push | `data/ResumeCloud.kt` | Idle, Scheduled, Pushing | open: a failed "stopped" push is not retried | `ProgressMergeTest` |
| Profile sync scheduler | `data/sync/ProfileSync.kt` | many timers | open (policies explicit: FlushPolicy, Backoff) | `SyncPolicyTest` |
| Wall mode | `data/WallFireplace.kt` (pure), `ui/WallScreen.kt` | `wall_mode` "" (photos and calendar), "photos", "fireplace" | explicit (12-11, issue #63; reworked 12-15 at John's direction): unknown values clean to ""; fireplace is per-TV (never house-synced), needs no wall feed/key; John's YouTube live fireplace (crackle audio ON) opens in the TV's YouTube app ONLY on an explicit action (Fireplace selected while the Wall is up, or OK on the calm state); opening the Wall/app already in fireplace mode never launches (launching on open trapped the Wall TV 2026-12-15: open-in-Wall-on-start + fireplace redirected to YouTube every open, Settings unreachable) and shows the calm state or embed+prompt instead (explicit packages only: Fire TV, then Android/Google TV, watch URL then vnd.youtube; manifest `<queries>` for both packages plus the Appstore; never a generic intent, which opened Amazon Silk on the Wall TV 2026-12-15 when no YouTube app was installed), because the in-app embed's cookie jar can never sign in (Google blocks embedded WebViews, seen on the Wall TV) so Premium could not remove ads there; backing out of YouTube returns to the same calm "press OK to open it" state with no automatic relaunch (panel state saveable across process death), OK opens, Back leaves the Wall to Home so Settings stays reachable; no YouTube app installed (PackageManager check) or none able to open the link falls back to the official embed in Jarvis (RecentErrors note); when the app is missing an install prompt overlays embed/clip and OK opens its Amazon Appstore listing (amzn:// then market://, Appstore package only), and after installing, OK launches the YouTube app, and embed error/stream ended/no playback in 45s falls back to the cached muted Mixkit loop (downloaded once to filesDir, bad cache dropped and source streamed) until the mode is selected again; in-app states keep the ScreenAwake.WALL hold and night dim (neither applies inside the YouTube app, whose playback keeps the screensaver away); leaving Wall destroys the embed WebView so audio never leaks; the Settings YouTube sign-in row was removed as a dead end | `WallFireplaceTest` |
| Wall evidence | `data/WallRecorder.kt`, `WallWatch.kt` | `wall_left` "", "screen on", "screen off" | explicit core; values are wire strings | `WallWatchTest` |
| Wall move to Cloudflare | `data/WallAuth.kt` `WallMove`, `Wall.ensureReady` (under a Mutex) | NEW, ADOPTED, DONE (terminal); pref `wall_cf_state` | explicit (12-15): network errors keep the state and the next feed or photo load tries again | `WallAuthTest` |
| Jarvis voice speaker | `data/VoiceMachine.kt` (transitions), `data/Voice.kt` (carries out actions) | Idle, Fetching(gen), Playing(gen); queue of up to 3; Resting until a time (1, 5, 15 min backoff); Blocked (key, credit, voice) | explicit (11-23): one `VoiceMachine.State`, one pure `reduce`. Every fetch and play carries a generation; Stop bumps it, so a late answer is dropped. A block is noted once in Recent errors and clears when the key or voice changes. While resting, cached lines still play and others are dropped (their text is on screen). | `VoiceMachineTest` |
| Jarvis voice on the Wall | `data/WallVoice.kt` (pure), `data/WallSpeaker.kt` | per line: Upcoming, Frozen (text fixed, audio fetched up to 6 min ahead), Said (pref `voice_wall_said`) | explicit (11-23): `WallVoice.step` decides; a frozen line speaks once inside its window or not at all | `WallVoiceTest` |

### TV screens

| Machine | Owner | States | Status | Tests |
|---|---|---|---|---|
| Search | `ui/BrowseScreens.kt` SearchScreen | Typing, Searching, Results, Failed | fixed 11-09: submitting the same words again retries the title search too, not only Ask Jarvis | none |
| Service catalog grid | `ui/BrowseScreens.kt` ServiceGridScreen | Loading, Shown, Failed, Ended | fixed 11-09: an empty catalog said "Loading…" forever and Load more never stopped | none |
| Real-Debrid Cloud | `ui/RdCloudScreen.kt` | List, Folder, Opening | fixed 11-09: one file opens at a time, old notes clear on folder change or Refresh, and Refresh reloads an open folder | none |
| Sources | `ui/SourcesScreen.kt`, `data/SourcePick.kt` | Idle(note), Working(note), Opened | explicit (11-10): one `SourcePick` value; Retry clears the old message; a cancel no longer leaves the screen busy | `SourcePickTest`, `SourceQueueTest` |
| Games board | `ui/GamesScreen.kt` `LeagueLoad` | Loading, Ok, Failed | fixed 11-10: a request number per league; an older answer is dropped, and a cancel puts back the previous state | `GamesParseTest` |
| Screen loads | `ui/Common.kt` `Load<T>`, `rememberLoad` | Loading, Ok, Err | explicit (no Empty or Refreshing state; callers add retry keys) | indirect |
| Settings dialogs | `ui/SettingsScreen.kt` `SettingsDialog?` | sealed | explicit | `SettingsModelTest` |

### Web app (`docs/app/js/*.js`; one file, `docs/app/index.html`, until December 2026)

| Machine | Owner | States | Status | Tests |
|---|---|---|---|---|
| Relay connection | `connect()`, `unpair()`, `S.status` | none, connecting, online, offline | fixed 11-09: generation `connGen`. Overlapping connects no longer leak a second EventSource, and an unpair during the poll leaves no stream. | `qa.mjs` "state machines" |
| Live TV playlist | `LV` `st`, `loading` | idle, none, loading, ok, error | fixed 11-09: the load in flight is keyed by link, `reset()` drops it, and `st` is no longer changed in place. Before, a new link could spin for good. Fixed 12-08: an empty result names its reason, from the parse counts (empty file, web page, not a playlist, movies/series only) or from the Xtream check (signed in but the API returned no channel list, with the account expiry), instead of the one generic line | `livehome-qa.mjs` |
| Real-Debrid device sign-in | `RDL`, `rdLoginStart()` | Idle, Waiting(code), Connected | fixed 11-09: each poll belongs to one code. Cancel during a poll saves nothing and starts no second loop. | `qa.mjs` "state machines" |
| Watchlist queue | `WLQ.flush()` | Queued, Sent, Acked | fixed 11-09: a flush re-reads each title, so an edit made during the flush wins | `qa.mjs` "state machines" |
| VOD player | `renderPlayer` | loading(i), needTap, playing, stalled, stepping, broken, gone | open (largest): `brokenDone` means two things; `started` and `goodT` are not reset per candidate | `interchange.mjs` |
| Live TV player | `LV.play` | started, stepped, locked, done | fixed 11-10: a switch gets its own 25 s limit (`armSwitch`), then goes back to the copy that played or fails; nothing runs after `done` | `qf-net.mjs` |
| Profile photos | `PH` | pending, confirmed, tombstone | open: a failed send can be undone by the TV's older copy | `qa.mjs` photos |
| Update flow | `updateBusy()` | idle, ready, busy | open: busy is worked out from the DOM, not from a registry | `qa.mjs` update |
| Control page save | `docs/index.html` `dirtyFlag` | clean, dirty, sent | open: a state message can overwrite a save still in flight | none |
