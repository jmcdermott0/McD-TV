package com.mcd.tv.player

import android.os.SystemClock
import android.view.KeyEvent
import android.view.View
import androidx.activity.compose.BackHandler
import androidx.annotation.OptIn
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.Row
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.runtime.withFrameNanos
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalLifecycleOwner
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.media3.common.MediaItem
import androidx.media3.common.MimeTypes
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.Tracks
import androidx.media3.common.TrackSelectionOverride
import androidx.media3.common.TrackSelectionParameters
import androidx.media3.common.VideoSize
import androidx.media3.common.C
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.DefaultDataSource
import androidx.media3.datasource.DefaultHttpDataSource
import androidx.media3.exoplayer.DefaultRenderersFactory
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory
import androidx.media3.exoplayer.source.LoadEventInfo
import androidx.media3.exoplayer.source.MediaLoadData
import androidx.media3.exoplayer.trackselection.AdaptiveTrackSelection
import androidx.media3.exoplayer.trackselection.DefaultTrackSelector
import androidx.media3.ui.PlayerView
import androidx.tv.material3.Text
import com.mcd.tv.data.Library
import com.mcd.tv.data.NowPlaying
import com.mcd.tv.data.PlayMeta
import com.mcd.tv.data.StreamDiag
import com.mcd.tv.data.Prefs
import com.mcd.tv.data.BitrateMeter
import com.mcd.tv.data.QualityFallback
import com.mcd.tv.data.QualityLog
import com.mcd.tv.data.QualityMemory
import com.mcd.tv.data.QualityMode
import com.mcd.tv.data.StallWatch
import com.mcd.tv.data.ThroughputEstimator
import com.mcd.tv.data.BadSources
import com.mcd.tv.data.CaptionAction
import com.mcd.tv.data.CaptionDefault
import com.mcd.tv.data.CaptionState
import com.mcd.tv.data.Captions
import com.mcd.tv.data.ExternalSub
import com.mcd.tv.data.PlaybackRescue
import com.mcd.tv.data.SourceHealth
import com.mcd.tv.data.RdErrors
import com.mcd.tv.ui.ActionButton
import com.mcd.tv.ui.McdColors
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import com.mcd.tv.ui.broadcastStyle

private const val SEEK_MS = 10_000L

/** "Try next source" for a video picked from a source list (see com.mcd.tv.ui.rememberNextSource). */
interface NextSource {
    /** True while another source is left to try. */
    fun hasMore(): Boolean

    /** Opens the next source that works and switches the player to it (returns null), or returns what to tell the viewer. */
    suspend fun tryNext(): String?

    /**
     * 4K playback struggles: opens a 1080p source for the same title at [positionMs] and switches the player to it.
     * Returns false when there is none (the player keeps going).
     */
    suspend fun stepDown(positionMs: Long): Boolean = false
}

/** Builds a MediaItem, hinting the format when the URL makes it obvious. [subs]: addon subtitle files to add. */
private fun mediaItemFor(url: String, subs: List<ExternalSub> = emptyList()): MediaItem {
    val lower = url.lowercase()
    val mime = when {
        ".m3u8" in lower -> MimeTypes.APPLICATION_M3U8
        ".mpd" in lower -> MimeTypes.APPLICATION_MPD
        else -> null // let ExoPlayer detect MP4 / MKV / etc. from the file itself
    }
    return MediaItem.Builder().setUri(url).apply {
        if (mime != null) setMimeType(mime)
        if (subs.isNotEmpty()) {
            setSubtitleConfigurations(
                subs.map { s ->
                    MediaItem.SubtitleConfiguration.Builder(android.net.Uri.parse(s.url))
                        .setMimeType(Captions.mimeFor(s.url))
                        .setLanguage(s.lang.ifBlank { null })
                        .setLabel(Captions.externalLabel(s))
                        .build()
                },
            )
        }
    }.build()
}

/** The caption parts of the track parameters: what the CC menu changes (Media3 PlayerControlView). */
private data class TextParams(val overrides: Set<TrackSelectionOverride>, val disabled: Boolean, val ignoredFlags: Int)

private fun textParams(p: TrackSelectionParameters) = TextParams(
    p.overrides.values.filter { it.type == C.TRACK_TYPE_TEXT }.toSet(),
    C.TRACK_TYPE_TEXT in p.disabledTrackTypes,
    p.ignoredTextSelectionFlags,
)

/** One text track for [CaptionDefault], with the group and the place in it that it came from. */
private class TextRef(val track: Captions.Track, val group: Tracks.Group, val index: Int)

/** The text tracks of [tracks], in the player's order. */
@OptIn(UnstableApi::class)
private fun textTracks(tracks: Tracks): List<TextRef> {
    val out = ArrayList<TextRef>()
    for (g in tracks.groups) {
        if (g.type != C.TRACK_TYPE_TEXT) continue
        for (i in 0 until g.length) {
            val f = g.getTrackFormat(i)
            val t = Captions.Track(
                order = out.size,
                language = f.language,
                label = f.label,
                forcedFlag = (f.selectionFlags and C.SELECTION_FLAG_FORCED) != 0,
                sdhFlag = (f.roleFlags and C.ROLE_FLAG_DESCRIBES_MUSIC_AND_SOUND) != 0,
                defaultFlag = (f.selectionFlags and C.SELECTION_FLAG_DEFAULT) != 0,
                selected = g.isTrackSelected(i),
                supported = g.isTrackSupported(i),
            )
            out.add(TextRef(t, g, i))
        }
    }
    return out
}

@OptIn(UnstableApi::class)
@Composable
fun PlayerScreen(
    url: String,
    title: String,
    meta: PlayMeta? = null,
    onEnded: (() -> Unit)? = null,
    headers: Map<String, String> = emptyMap(),
    /** Sees every remote key before the player does (with whether the controls are showing); return true to consume it. */
    onKeyEvent: ((android.view.KeyEvent, Boolean) -> Boolean)? = null,
    /** false: the control bar appears only when a key asks for it (Live TV, so channel surfing isn't interrupted). */
    autoShowControls: Boolean = true,
    /** MENU cycles a sleep timer (Off / 30 / 60 / 90 min / end of this video) on non-live video. */
    sleepTimerEnabled: Boolean = true,
    /** Called when the sleep timer fires, after pausing (e.g. leave the player). Null: just pause. */
    onSleep: (() -> Unit)? = null,
    /** When set, a failed stream shows "Try next source" and Back instead of a dead end. */
    nextSource: NextSource? = null,
    /** The panel's Back button (BACK on the remote works either way). */
    onBack: (() -> Unit)? = null,
    /** A live channel: live-edge, buffer and stall-recovery settings for IPTV (see [LiveTuning]). */
    live: Boolean = false,
    /** Raw channel or source name, for 4K by name ("4K", "UHD", "2160p"). The title is often cleaned of these. */
    qualityLabel: String = "",
    /**
     * Quality Auto and 4K playback struggles on a stream with no lower track: switch to a 1080p stream
     * (Live TV sibling channel, on-demand 1080p source). Gets the current position in ms.
     */
    onStepDown: ((Long) -> Unit)? = null,
    /** Start here (ms) instead of the saved resume position. -1 = resume as usual. */
    startPositionMs: Long = -1L,
    /** Shown for a few seconds when playback opens (e.g. after a switch to 1080p). */
    startNotice: String? = null,
    /** Live TV: the channel's guide key, where [QualityMemory] keeps its measured bitrate and step-downs. */
    qualityKey: String = "",
    /** SourceHealth.key of the playing file: a file that stops far short of the title is flagged for the house. */
    sourceKey: String? = null,
    /** Non-live: position, seeks and the file's first bytes for Play Next at credits (ui/UpNext.kt). */
    hook: PlayerHook? = null,
    /** Drawn over the video (the Play next card). */
    overlay: (@Composable androidx.compose.foundation.layout.BoxScope.() -> Unit)? = null,
    /** Subtitle files the addon sent with this stream. They follow the same English default as the file's own tracks. */
    subtitles: List<ExternalSub> = emptyList(),
) {
    val context = LocalContext.current
    var error by remember { mutableStateOf<String?>(null) }
    var controlsVisible by remember { mutableStateOf(autoShowControls) }
    var audioNote by remember { mutableStateOf<String?>(null) }
    val scope = rememberCoroutineScope()
    // Saved position for this title (this TV, another TV or a phone). Read once, before the player starts.
    // It belongs to the title, not to a source: any source resumes here. After a quality step down
    // ([startPositionMs]) the 1080p copy resumes where the 4K one was, and PlaybackRescue treats that spot
    // like any other resume point.
    val saved = remember { meta?.let { Library.resumeEntry(it) } }
    val resumeMs = if (startPositionMs >= 0) startPositionMs else saved?.positionMs ?: 0L
    val savedDurMs = saved?.durationMs ?: 0L
    // The title's runtime (TMDB, usually cached by Detail): tells a cut-off source from the real end.
    var runtimeMs by remember { mutableStateOf(0L) }
    LaunchedEffect(meta) {
        if (meta != null && !live && meta.tmdbId > 0) {
            runtimeMs = runCatching { com.mcd.tv.data.Tmdb.details(meta.type, meta.tmdbId).runtimeMin * 60_000L }.getOrDefault(0L)
        }
    }
    // Non-live: what to do when the video fails or stalls at one spot (see PlaybackRescue).
    val rescue = remember { PlaybackRescue(if (live) 0L else resumeMs) { nextSource?.hasMore() == true } }
    // Saves the title's length, not a cut-off source's, so a stop there never reads as "watched" elsewhere.
    val progress = remember {
        ProgressSaver(meta, { rescue.keepSavedBelow }) { d -> SourceHealth.progressDurationMs(d, runtimeMs, savedDurMs) }
    }
    // What this TV plays, for the web app ("now" on the relay). Cleared when the player leaves.
    val report = remember { NowReporter(title, meta, live) }
    @Suppress("DEPRECATION") // androidx.compose.ui.platform.LocalLifecycleOwner: always on the classpath with this BOM
    val lifecycleOwner = LocalLifecycleOwner.current
    val currentOnSleep by rememberUpdatedState(onSleep)
    val currentOnEnded by rememberUpdatedState(onEnded)
    // Sleep timer: one for the app (AppSleep.timer), so it carries over to the next episode or source.
    // sleepRev redraws and restarts the countdown when it changes. Each MENU press moves to the next step.
    val sleep = AppSleep.timer
    var sleepRev by remember { mutableIntStateOf(0) }
    DisposableEffect(Unit) {
        sleep.onPlayerStart()
        // Jarvis voice: while a video is open only the in-movie lines may speak (Still watching, sleep timer).
        com.mcd.tv.data.Voice.videoOpened()
        onDispose { sleep.onPlayerLeave(); com.mcd.tv.data.Voice.videoClosed() }
    }
    var sleepToast by remember { mutableStateOf<String?>(null) }
    var sleepToastTick by remember { mutableIntStateOf(0) }
    // Target time while LEFT / RIGHT presses add up (TvPlayerView seeks once they stop).
    var seekLabel by remember { mutableStateOf<String?>(null) }
    // Paused (playWhenReady off): after SCREEN_ON_WHILE_PAUSED_MS the screen may sleep (screensaver).
    var paused by remember { mutableStateOf(false) }
    var keepScreenOn by remember { mutableStateOf(true) }
    // Live: buffering right now (the stall watchdog below), and a short "Reconnecting" note.
    var buffering by remember { mutableStateOf(false) }
    var hadPicture by remember { mutableStateOf(false) }
    // Live: how this channel plays, for Settings > Addons and Live TV.
    val stats = remember { if (live) com.mcd.tv.data.LiveStats.Recorder(title) else null }
    var liveEnds by remember { mutableIntStateOf(0) } // live streams that closed by themselves
    var liveNote by remember { mutableStateOf<String?>(null) }
    // Quality fallback (Settings > Playback > Quality): struggle detection and the "Switched to 1080p" notice.
    val qualityMode = remember { Prefs.qualityMode }
    val stallWatch = remember { StallWatch(SystemClock.elapsedRealtime()) }
    val videoNow = remember { VideoNow() }
    var qualityNote by remember { mutableStateOf(startNotice) }
    val currentOnStepDown by rememberUpdatedState(onStepDown)
    // Player telemetry: throughput from finished segments, the stream's real bitrate per height, quality state.
    val tele = remember { QualityTele() }
    // Non-live: a short note when playback had to recover (reconnect, start over, skip, next source).
    var rescueNote by remember { mutableStateOf<String?>(null) }
    var rescueNoteTick by remember { mutableIntStateOf(0) }
    var rescueJob by remember { mutableStateOf<Job?>(null) }
    // A scheduled reconnect after a player error (live retries, the MPEG-TS reopen, 409 waits).
    var retryJob by remember { mutableStateOf<Job?>(null) }
    // Captions default to English (data/Captions.kt). A pick in the CC menu holds for this title only.
    val captionMode = remember { Prefs.captionsMode }
    val captionKey = remember { meta?.let { "${it.type}:${it.tmdbId}:${it.season}:${it.episode}" } ?: "url:$title" }
    val captions = remember { CaptionDefault(captionMode, Captions.carried(captionKey)) }
    var captionState by remember { mutableStateOf<CaptionState>(CaptionState.Waiting) }
    // Addon subtitles in the video; dropped once if the video fails with them (a dead subtitle link must not stop it).
    var externalSubs by remember { mutableStateOf(if (live) emptyList() else subtitles) }

    // Live TV: the data source the player was built with, so a channel can be reopened in its other format.
    val liveSource = remember { arrayOfNulls<androidx.media3.datasource.DataSource.Factory>(1) }
    val player = remember {
        // Follow http->https redirects (common with debrid and CDN links).
        val http = DefaultHttpDataSource.Factory()
            .setAllowCrossProtocolRedirects(true)
            .setUserAgent(headers["User-Agent"] ?: "McDTV/0.1 (Android TV)")
            .setDefaultRequestProperties(headers.filterKeys { it != "User-Agent" })
            // IPTV servers are often slow to send the first byte of a segment; 8 s (the default) cut them off.
            .setConnectTimeoutMs(12_000)
            .setReadTimeoutMs(20_000)
        val dataSource = DefaultDataSource.Factory(context, http)
        liveSource[0] = dataSource

        // Decoder fallback: if the Fire Stick's main decoder refuses a stream,
        // try the next one instead of failing.
        val renderers = DefaultRenderersFactory(context).setEnableDecoderFallback(true)

        // Multi-quality streams: wait 15 s of good throughput before going up and use 70% of it (no flapping).
        val selector = DefaultTrackSelector(context, AdaptiveTrackSelection.Factory(15_000, 25_000, 25_000, 0.7f))

        ExoPlayer.Builder(context, renderers)
            .setTrackSelector(selector)
            // Play Next at credits: keep the file's first bytes as the player reads them (chapters), no extra request.
            .setMediaSourceFactory(DefaultMediaSourceFactory(if (hook != null && !live) HeaderTap.factory(dataSource, hook.header, only = url) else dataSource))
            // Live: the live buffer. Files: a smaller buffer on 1 GB sticks, else the player's default.
            .apply { (if (live) LiveTuning.loadControl() else LiveTuning.vodLoadControl(context))?.let { setLoadControl(it) } }
            .setSeekBackIncrementMs(SEEK_MS)
            .setSeekForwardIncrementMs(SEEK_MS)
            .build()
            .apply {
                // Max 1080p: never pick a video track above 1080p (a stream with only a 4K track still plays it).
                if (qualityMode == QualityMode.MAX_1080) {
                    trackSelectionParameters = trackSelectionParameters.buildUpon().setMaxVideoSize(1920, 1080).build()
                }
                // Live: once a channel only played as MPEG-TS on this run, open the next ones that way at once.
                val liveUrl = (if (StreamDiag.preferTs) StreamDiag.tsUrl(url) else null) ?: url
                if (live) setMediaSource(LiveTuning.mediaSource(dataSource, liveUrl)) else setMediaItem(mediaItemFor(url, externalSubs))
                // Resume where you left off (Continue Watching), on this TV or another device.
                if (resumeMs > 0) seekTo(resumeMs)
                // Live: stop the previous channel's stream before this one opens (its player is released a moment
                // later). With a one-screen IPTV account, two streams open at once make the provider refuse the
                // new one (HTTP 409). The open itself stays here, at the same moment as before.
                if (live) LiveTuning.takeOver(this)
                prepare()
                playWhenReady = true
            }
    }

    // Failed is the one terminal phase (see STATE-MACHINES.md, "Player phase"). Every "can't play" goes through
    // here: it stops the player and every pending reconnect, so nothing reloads or plays sound behind the panel.
    // A later error, stall or rescue step sees error != null and does nothing.
    fun fail(message: String) {
        if (error != null) return
        rescueJob?.cancel()
        retryJob?.cancel()
        runCatching { player.stop() }
        hook?.failed = true
        error = message
    }

    fun logQuality(from: String, to: String, code: String) {
        QualityLog.add(QualityLog.Entry(System.currentTimeMillis(), title.ifBlank { "Video" }, from, to, code, tele.estimator.estimate()))
    }

    /**
     * Playback struggles ([why] from [StallWatch]). Quality Auto at 4K only, once per playback: cap the track
     * selector at 1080p when the stream has a lower track, else ask the screen to switch to a 1080p stream.
     */
    fun onStruggle(why: String) {
        // Quality phase (STATE-MACHINES.md): only NATIVE may step down. CAPPED, SWITCH_ASKED and LOCKED (ExoPlayer
        // already left 4K by itself) never step again, so a 1080p stall never reads as a 4K one.
        if (qualityMode != QualityMode.AUTO || tele.stepped || tele.locked) return
        val height = maxOf(videoNow.height, player.videoSize.height)
        if (!QualityFallback.is4k(height, qualityLabel)) return
        val heights = ArrayList<Int>()
        for (g in player.currentTracks.groups) {
            if (g.type != C.TRACK_TYPE_VIDEO) continue
            for (i in 0 until g.length) if (g.isTrackSupported(i)) heights.add(g.getTrackFormat(i).height)
        }
        val cap = QualityFallback.canCapTo1080(heights)
        val stepDown = currentOnStepDown
        if (!cap && stepDown == null) return
        // Live sports favor resolution over buffer: step down here; never grow the buffer or live offset (LiveTuning stays fixed).
        tele.stepped = true
        com.mcd.tv.data.RecentErrors.note("Playback: ${title.ifBlank { "video" }}: 4K kept stalling (${QualityLog.words(why)}). Trying 1080p.")
        val from = QualityLog.rendition(player.videoSize.width, height, tele.bitrateAt(height, videoNow.bitrate))
        if (qualityKey.isNotBlank()) {
            QualityMemory.noteChannel(qualityKey, br = tele.uhdBitrate(), down = System.currentTimeMillis())
            QualityMemory.save()
        }
        if (cap) {
            tele.capped = true
            player.trackSelectionParameters = player.trackSelectionParameters.buildUpon().setMaxVideoSize(1920, 1080).build()
            qualityNote = QualityFallback.NOTICE
            logQuality(from, "1080p cap, same stream", why)
        } else {
            logQuality(from, if (live) "1080p channel" else "1080p source", why)
            stepDown?.invoke(player.currentPosition.coerceAtLeast(0L))
        }
    }

    fun showRescueNote(text: String) {
        rescueNote = text
        rescueNoteTick++
    }

    // The length this title should have: the longest of this source's, the runtime and the saved length.
    fun expectedMs(): Long = SourceHealth.expectedMs(player.duration.coerceAtLeast(0L), runtimeMs, savedDurMs)

    // This file stops for good at [atMs], far short of the title: flag it for the whole house and say so.
    fun flagIncomplete(atMs: Long): String {
        val exp = expectedMs()
        if (meta != null && sourceKey != null) {
            BadSources.mark(SourceHealth.titleKey(meta.type, meta.tmdbId, meta.season, meta.episode), sourceKey, atMs)
        }
        val at = com.mcd.tv.data.SeekAccumulator.clock(atMs)
        com.mcd.tv.data.RecentErrors.note("Playback: ${title.ifBlank { "video" }}: source incomplete, stops at $at")
        return "This source appears incomplete. It stops at $at of ${com.mcd.tv.data.SeekAccumulator.clock(exp)}."
    }

    // Leave a broken source: keep the position (it belongs to the title) and switch, or say what to do.
    fun leaveBrokenSource(msg: String) {
        rescueJob?.cancel()
        player.stop()
        // A resume that never played sits at this file's end, before the saved spot: keep the saved spot.
        val keepSaved = rescue.resumePending && player.currentPosition < resumeMs
        if (!keepSaved) progress.save(player, force = true)
        val next = nextSource
        val at = com.mcd.tv.data.SeekAccumulator.clock(if (keepSaved) resumeMs else player.currentPosition)
        if (next != null && next.hasMore()) {
            showRescueNote("$msg Trying the next one at $at.")
            rescueJob = scope.launch {
                val m2 = next.tryNext() ?: return@launch // null: switching to the next source
                fail("$msg $m2")
            }
        } else {
            fail("$msg Pick another source. Jarvis resumes at $at.")
        }
    }

    // Non-live video failed or stalled at the current position: ask PlaybackRescue what to do, and do it.
    fun recover(retryable: Boolean, why: String) {
        if (error != null) return
        val pos = player.currentPosition.coerceAtLeast(0L)
        val step = rescue.onFailure(pos, retryable)
        // It played up to here and won't go on, far short of the title: the file is cut off or broken there.
        if (step.action != PlaybackRescue.Action.RECONNECT && !rescue.failedAtResume && SourceHealth.incomplete(pos, expectedMs())) {
            leaveBrokenSource(flagIncomplete(pos))
            return
        }
        val at = com.mcd.tv.data.SeekAccumulator.clock(pos)
        if (step.action != PlaybackRescue.Action.RECONNECT) {
            com.mcd.tv.data.RecentErrors.note("Playback: ${title.ifBlank { "video" }}: $why at $at, ${step.action.name.lowercase().replace('_', ' ')}")
        }
        rescueJob?.cancel()
        when (step.action) {
            PlaybackRescue.Action.RECONNECT -> {
                showRescueNote("Reconnecting…")
                rescueJob = scope.launch {
                    delay(2_000)
                    player.stop() // keeps the position; stops a load that hangs
                    player.prepare()
                }
            }
            PlaybackRescue.Action.FROM_START, PlaybackRescue.Action.SKIP_AHEAD -> {
                step.note?.let { showRescueNote(it) }
                player.stop()
                player.seekTo(step.seekToMs.coerceAtLeast(0L))
                player.prepare()
                player.playWhenReady = true
            }
            PlaybackRescue.Action.NEXT_SOURCE -> {
                val next = nextSource
                if (next == null) {
                    fail(step.note ?: "This source stopped.")
                    return
                }
                step.note?.let { showRescueNote(it) }
                player.stop()
                // The next source resumes here.
                progress.save(player, force = true)
                rescueJob = scope.launch {
                    val msg = next.tryNext() ?: return@launch // null: switching to the next source
                    fail("This source stopped at $at. $msg")
                }
            }
            PlaybackRescue.Action.GIVE_UP -> fail(step.note ?: "This source stopped.")
        }
    }

    // Checks this source's length once it is known (and again when the runtime arrives). A file far shorter
    // than the title is flagged; if the saved spot is past its end it is left at once, else at its end.
    // Returns true when it moved the player (the caller skips its own handling).
    var shortFlagged by remember { mutableStateOf(false) }
    fun checkSource(): Boolean {
        val dur = player.duration
        if (live || dur <= 0) return false
        val exp = SourceHealth.expectedMs(0L, runtimeMs, savedDurMs)
        val pos = player.currentPosition
        if (SourceHealth.shortSource(dur, exp)) {
            if (shortFlagged) return false
            shortFlagged = true
            val msg = flagIncomplete(dur)
            if (resumeMs > 0 && resumeMs >= dur - 10_000) {
                leaveBrokenSource(msg)
                return true
            }
            showRescueNote(if (nextSource?.hasMore() == true) "$msg Jarvis switches to the next one there." else msg)
            return false
        }
        // The saved spot is at the very end of the title itself: start over.
        if (resumeMs > 0 && rescue.resumePending && PlaybackRescue.resumeTarget(resumeMs, maxOf(dur, exp)) == 0L && pos >= dur - 15_000) {
            rescue.onPlaying(0L)
            player.seekTo(0L)
            player.playWhenReady = true
            showRescueNote("Your saved spot is at the end. Playing from the start.")
            return true
        }
        return false
    }
    LaunchedEffect(runtimeMs) {
        if (runtimeMs > 0 && player.playbackState == Player.STATE_READY) checkSource()
    }

    /** Live: asks the provider for [link] again, off the main thread, and notes what it answered (no link kept). */
    suspend fun probeNow(link: String, format: String) {
        val ua = headers["User-Agent"] ?: "McDTV/0.1 (Android TV)"
        val name = title.ifBlank { "channel" }
        kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.IO) {
            val p = runCatching { StreamDiag.probe(link, ua, name, format) }.getOrNull()
            if (p != null) com.mcd.tv.data.RecentErrors.note("Live: $name ($format): the provider sent ${p.words()}")
        }
    }

    fun probeStream(link: String, format: String) {
        scope.launch { probeNow(link, format) }
    }

    DisposableEffect(player) {
        var networkRetries = 0
        var tsTried = live && StreamDiag.preferTs && StreamDiag.tsUrl(url) != null
        var busyTries = 0
        var hookReady = false
        // The caption parameters Jarvis set last. Any other change came from the CC menu.
        var textSet = textParams(player.trackSelectionParameters)
        var captionLog = ""
        fun applyCaptions(tracks: Tracks) {
            val text = textTracks(tracks)
            val action = captions.onTracks(text.map { it.track }, loaded = !tracks.isEmpty())
            val params = when (action) {
                is CaptionAction.Select -> {
                    val ref = text.first { it.track.order == action.track.order }
                    player.trackSelectionParameters.buildUpon()
                        .setOverrideForType(TrackSelectionOverride(ref.group.mediaTrackGroup, ref.index))
                        .setTrackTypeDisabled(C.TRACK_TYPE_TEXT, false)
                        .setIgnoredTextSelectionFlags(0)
                        .build()
                }
                // The same as the CC menu's "None": forced lines (foreign dialogue) still show.
                CaptionAction.TurnOff -> player.trackSelectionParameters.buildUpon()
                    .clearOverridesOfType(C.TRACK_TYPE_TEXT)
                    .setIgnoredTextSelectionFlags(C.SELECTION_FLAG_FORCED.inv())
                    .build()
                CaptionAction.None -> null
            }
            if (params != null) {
                textSet = textParams(params)
                player.trackSelectionParameters = params
            }
            captionState = captions.state
            captions.choice?.let { Captions.rememberPick(captionKey, it) }
            val line = "${captions.state} tracks=${text.joinToString(",") { r -> val t = r.track; "${t.language ?: "?"}/${t.label ?: ""}${if (t.forced) "/forced" else ""}${if (t.sdh) "/sdh" else ""}${if (t.selected) "*" else ""}" }}"
            if (line != captionLog) {
                captionLog = line
                android.util.Log.i("Captions", "mode=$captionMode ${if (action is CaptionAction.Select) "select=${action.track.order} " else ""}$line note=${Captions.note(captions.state, captionMode) ?: ""}")
            }
        }
        val listener = object : Player.Listener {
            override fun onPlayWhenReadyChanged(playWhenReady: Boolean, reason: Int) {
                paused = !playWhenReady
                report.update(player)
            }

            override fun onPlaybackStateChanged(state: Int) {
                buffering = state == Player.STATE_BUFFERING
                stats?.onState(state)
                val now = SystemClock.elapsedRealtime()
                when (state) {
                    Player.STATE_READY -> stallWatch.onReady(now)
                    Player.STATE_BUFFERING -> if (player.playWhenReady) stallWatch.onBuffering(now)
                    else -> stallWatch.onStop(now)
                }
                stallWatch.check(now).let { if (it.isNotEmpty()) onStruggle(it) }
                if (state == Player.STATE_READY) {
                    hadPicture = true
                    if (live && tsTried) StreamDiag.preferTs = true
                    if (live && busyTries > 0) com.mcd.tv.data.RecentErrors.note("Live: ${title.ifBlank { "channel" }}: played after $busyTries busy answers (HTTP 409)")
                    busyTries = 0
                    networkRetries = 0 // playing again: reset the retry budget
                    liveNote = null
                    if (rescueNote == "Reconnecting…") rescueNote = null
                    report.update(player)
                    checkSource()
                    if (!hookReady && !live && player.duration > 0) {
                        hookReady = true
                        hook?.onReady?.invoke(player.duration)
                    }
                }
                if (state == Player.STATE_ENDED && live) {
                    liveEnds++
                    return
                }
                if (state == Player.STATE_ENDED) {
                    if (checkSource()) return
                    // Ended far short of the title: a cut-off file. Never "watched", never the next episode.
                    val pos = player.currentPosition
                    if (SourceHealth.incomplete(pos, expectedMs())) {
                        leaveBrokenSource(flagIncomplete(pos)) // flagging twice is harmless (one flag per file)
                        return
                    }
                }
                if (state == Player.STATE_ENDED) {
                    progress.save(player, force = true)
                    if (sleep.mode == com.mcd.tv.data.SleepTimer.Mode.EndOfVideo) {
                        // "End of this video": stop here instead of rolling into the next episode.
                        sleep.fired()
                        sleepRev++
                        player.pause()
                        currentOnSleep?.invoke()
                    } else {
                        currentOnEnded?.invoke()
                    }
                }
            }

            override fun onPositionDiscontinuity(oldPosition: Player.PositionInfo, newPosition: Player.PositionInfo, reason: Int) {
                // A seek buffers by design: not a stall.
                if (reason == Player.DISCONTINUITY_REASON_SEEK) {
                    stallWatch.onSeek(SystemClock.elapsedRealtime())
                    if (!live) hook?.onSeek?.invoke(oldPosition.positionMs, newPosition.positionMs, player.duration)
                }
            }

            override fun onVideoSizeChanged(videoSize: VideoSize) {
                if (videoSize.height > 0) videoNow.height = videoSize.height
            }

            override fun onTracksChanged(tracks: Tracks) {
                // Audio tracks exist but none can be decoded here (e.g. DTS / TrueHD on a Fire Stick).
                val audio = tracks.groups.filter { it.type == C.TRACK_TYPE_AUDIO }
                audioNote = if (audio.isNotEmpty() && audio.none { it.isSupported }) {
                    "This file's audio format isn't supported by this device. Try another source."
                } else {
                    null
                }
                applyCaptions(tracks)
            }

            override fun onTrackSelectionParametersChanged(parameters: TrackSelectionParameters) {
                val now = textParams(parameters)
                if (now == textSet) return // Jarvis's own change, or one that leaves captions alone
                textSet = now
                // The CC menu: "None" clears the text override and ignores every text track but forced ones.
                captions.onUserChange(off = now.overrides.isEmpty() && (now.disabled || now.ignoredFlags != 0))
                captionState = captions.state
                captions.choice?.let { Captions.rememberPick(captionKey, it) }
                android.util.Log.i("Captions", "picked in the CC menu: ${captions.state}")
            }

            override fun onPlayerError(e: PlaybackException) {
                if (error != null) return // Failed is terminal: no retries behind the panel
                // Addon subtitle files can be dead links. Play on once without them before any other rescue.
                if (!live && externalSubs.isNotEmpty()) {
                    externalSubs = emptyList()
                    com.mcd.tv.data.RecentErrors.note("Playback: ${title.ifBlank { "video" }}: playing without the addon's subtitles (${e.errorCodeName})")
                    val pos = player.currentPosition.coerceAtLeast(0L)
                    player.setMediaItem(mediaItemFor(url), pos)
                    player.prepare()
                    player.playWhenReady = true
                    return
                }
                // Live stream fell behind the window: jump back to the live edge.
                if (e.errorCode == PlaybackException.ERROR_CODE_BEHIND_LIVE_WINDOW) {
                    player.seekToDefaultPosition()
                    player.prepare()
                    return
                }
                // HTTP status of a refused stream (403 and friends): retrying won't help, so say why at once.
                val http = (e.cause as? androidx.media3.datasource.HttpDataSource.InvalidResponseCodeException)?.responseCode
                // Live: the provider answered the channel's playlist link with something that is not a playlist
                // ("Input does not start with the #EXTM3U header"). Note what it really sent (StreamDiag: HTTP code,
                // type, first bytes; never the link), then open the same channel once as MPEG-TS (".ts"), the format
                // IPTV apps use by default and which this provider also allows.
                if (live && e.errorCode == PlaybackException.ERROR_CODE_PARSING_MANIFEST_MALFORMED) {
                    val ts = StreamDiag.tsUrl(url)
                    val ds = liveSource[0]
                    if (!tsTried && ts != null && ds != null) {
                        tsTried = true
                        liveNote = "Opening this channel another way…"
                        // One connection at a time (many accounts allow only one): the check first, then the channel.
                        retryJob?.cancel()
                        retryJob = scope.launch {
                            probeNow(url, "m3u8")
                            player.setMediaSource(LiveTuning.mediaSource(ds, ts))
                            player.prepare()
                            player.playWhenReady = true
                        }
                        return
                    }
                    if (!tsTried) probeStream(url, "m3u8")
                }
                // Live: the provider says the account's connection is in use (HTTP 409). Often the stream this TV
                // just left is still counted for a few seconds; otherwise another TV is playing. Try again a few
                // times (3, 8, 15, 20 s), then say plainly what is wrong instead of a raw code.
                if (live && StreamDiag.isBusy(http)) {
                    val wait = StreamDiag.busyWait(busyTries)
                    if (wait != null) {
                        busyTries++
                        liveNote = "Your connection is busy. Trying again…"
                        retryJob?.cancel()
                        retryJob = scope.launch {
                            delay(wait)
                            stallWatch.restart(SystemClock.elapsedRealtime())
                            player.seekToDefaultPosition()
                            player.prepare()
                        }
                        return
                    }
                    fail(StreamDiag.busyMessage(com.mcd.tv.data.M3u.maxConnections))
                    com.mcd.tv.data.RecentErrors.note("Live: ${title.ifBlank { "channel" }}: HTTP 409, connection in use, ${busyTries + 1} tries over ~46 s")
                    return
                }
                // Video (not live): a source that fails at one spot (often the resume point from another device)
                // is reconnected, started over, skipped past or swapped for the next source. Never a dead stop.
                // Network (2xxx) and parsing (3xxx, e.g. a seek into a file the source can't serve right) errors.
                // A decoder error counts only right after the resume seek; otherwise the format just can't play here.
                if (!live && (http == null || http !in 400..499)) {
                    val retryable = e.errorCode in 2000..3999
                    if (retryable || rescue.resumePending) {
                        recover(retryable, e.errorCodeName)
                        return
                    }
                }
                // Network hiccup (IO error codes 2000..2999): retry a few times before giving up.
                // Live channels get more tries, further apart (2, 4, 8, 10 s...), and rejoin at the live edge.
                val maxRetries = if (live) 8 else 3
                if (e.errorCode in 2000..2999 && (http == null || http !in 400..499) && networkRetries < maxRetries) {
                    networkRetries++
                    val wait = if (live) minOf(10_000L, 1_000L shl networkRetries) else 2_000L
                    if (live) liveNote = "Reconnecting…"
                    retryJob?.cancel()
                    retryJob = scope.launch {
                        delay(wait)
                        stallWatch.restart(SystemClock.elapsedRealtime())
                        if (live) player.seekToDefaultPosition()
                        player.prepare() // keeps the current position
                    }
                    return
                }
                // The other format failed too: note what the provider sent for it as well.
                if (live && tsTried) StreamDiag.tsUrl(url)?.let { probeStream(it, "ts") }
                fail(RdErrors.stream(http) ?: "${e.errorCodeName}\n${e.cause?.message ?: e.message ?: ""}")
                com.mcd.tv.data.RecentErrors.note("Playback: ${title.ifBlank { "video" }}: ${RdErrors.stream(http) ?: e.errorCodeName}")
            }
        }
        player.addListener(listener)
        // prepare() ran before this listener existed, so its first BUFFERING event was never heard. Without this the
        // stall watchdogs miss a stream that hangs on its first open.
        buffering = player.playbackState == Player.STATE_BUFFERING
        val st = stats
        val analytics = object : androidx.media3.exoplayer.analytics.AnalyticsListener {
            override fun onDroppedVideoFrames(eventTime: androidx.media3.exoplayer.analytics.AnalyticsListener.EventTime, droppedFrames: Int, elapsedMs: Long) {
                if (st != null) st.dropped += droppedFrames
            }

            override fun onVideoInputFormatChanged(
                eventTime: androidx.media3.exoplayer.analytics.AnalyticsListener.EventTime,
                format: androidx.media3.common.Format,
                decoderReuseEvaluation: androidx.media3.exoplayer.DecoderReuseEvaluation?,
            ) {
                // Every rendition change goes in the quality log. ExoPlayer leaving 4K by itself locks 1080p
                // for the rest of this playback, so it never climbs back and flaps.
                val h = format.height
                if (h > 0 && tele.height > 0 && h != tele.height) {
                    val from = QualityLog.rendition(tele.width, tele.height, tele.bitrateAt(tele.height, videoNow.bitrate))
                    var code = when {
                        tele.capped -> "capped"
                        h < tele.height -> "player_down"
                        else -> "player_up"
                    }
                    if (code == "player_down" && !tele.locked && qualityMode == QualityMode.AUTO &&
                        tele.height >= QualityFallback.UHD_MIN_HEIGHT && h < QualityFallback.UHD_MIN_HEIGHT
                    ) {
                        tele.locked = true
                        player.trackSelectionParameters = player.trackSelectionParameters.buildUpon().setMaxVideoSize(1920, 1080).build()
                        code = "locked"
                    }
                    logQuality(from, QualityLog.rendition(format.width, h, tele.bitrateAt(h, format.bitrate)), code)
                }
                if (h > 0) {
                    tele.height = h
                    tele.width = format.width
                    videoNow.height = h
                }
                videoNow.bitrate = format.bitrate // Format.NO_VALUE (-1) when the stream does not say
                if (st != null) {
                    val fps = if (format.frameRate > 0) " ${"%.0f".format(format.frameRate)} fps" else ""
                    val codec = format.sampleMimeType?.substringAfter('/').orEmpty()
                    st.video = "${format.width}x${format.height}$fps $codec".trim()
                }
            }

            override fun onVideoDecoderInitialized(
                eventTime: androidx.media3.exoplayer.analytics.AnalyticsListener.EventTime,
                decoderName: String,
                initializedTimestampMs: Long,
                initializationDurationMs: Long,
            ) {
                st?.decoder = decoderName
            }

            override fun onBandwidthEstimate(
                eventTime: androidx.media3.exoplayer.analytics.AnalyticsListener.EventTime,
                totalLoadTimeMs: Int,
                totalBytesLoaded: Long,
                bitrateEstimate: Long,
            ) {
                st?.kbps = (bitrateEstimate / 1000).toInt()
            }

            // One finished media segment: throughput (same estimator as the web app) against the stream's
            // real bitrate (segment bytes over its media time; the declared bitrate when that is unknown).
            // Whole-file and endless TS loads have no segment length and are skipped.
            override fun onLoadCompleted(
                eventTime: androidx.media3.exoplayer.analytics.AnalyticsListener.EventTime,
                loadEventInfo: LoadEventInfo,
                mediaLoadData: MediaLoadData,
            ) {
                if (mediaLoadData.dataType != C.DATA_TYPE_MEDIA) return
                if (mediaLoadData.trackType != C.TRACK_TYPE_VIDEO && mediaLoadData.trackType != C.TRACK_TYPE_DEFAULT) return
                val start = mediaLoadData.mediaStartTimeMs
                val end = mediaLoadData.mediaEndTimeMs
                if (start == C.TIME_UNSET || end == C.TIME_UNSET || end <= start || end - start > 60_000L) return
                val bytes = loadEventInfo.bytesLoaded
                if (bytes <= 0) return
                val fmt = mediaLoadData.trackFormat
                val h = fmt?.height?.takeIf { it > 0 } ?: videoNow.height
                tele.estimator.sample(loadEventInfo.loadDurationMs, bytes)
                tele.meter.add(h, bytes, end - start)
                val measured = tele.meter.bps()
                if (measured > 0) tele.bpsByHeight[h] = measured
                if (st != null && measured > 0) st.bitrateKbps = (measured / 1000).toInt()
                val est = tele.estimator.estimate()
                QualityMemory.noteEstimate(est, System.currentTimeMillis())
                val now = SystemClock.elapsedRealtime()
                val bitrate = if (measured > 0) measured else (fmt?.bitrate ?: videoNow.bitrate).toDouble()
                // The struggle check takes this segment's own speed: the in-a-row counts are the smoothing, and
                // an average still full of earlier fast downloads would react 15 s late (web test A, Oct 19).
                val segBps = bytes * 8000.0 / maxOf(loadEventInfo.loadDurationMs, 50L)
                stallWatch.sample(now, segBps, bitrate)
                stallWatch.check(now).let { if (it.isNotEmpty()) onStruggle(it) }
            }
        }
        player.addAnalyticsListener(analytics)
        onDispose {
            stats?.finish()
            // What this playback learned, for the next up-front pick (one write).
            val uhd = tele.uhdBitrate()
            if (qualityKey.isNotBlank() && uhd > 0) QualityMemory.noteChannel(qualityKey, br = uhd)
            QualityMemory.save()
            player.removeAnalyticsListener(analytics)
            retryJob?.cancel()
            rescueJob?.cancel()
            progress.save(player, force = true)
            report.clear()
            if (!live) runCatching { hook?.onLeave?.invoke(player.currentPosition, player.duration, player.playbackState == Player.STATE_ENDED) }
            player.removeListener(listener)
            if (live) LiveTuning.left(player)
            player.release() // frees the hardware decoder; important on low-RAM Fire Sticks
        }
    }

    // Leaving the app (Home button, screensaver, TV off): pause so audio does not play behind the launcher.
    DisposableEffect(lifecycleOwner, player) {
        val observer = LifecycleEventObserver { _, event ->
            if (event == Lifecycle.Event.ON_STOP) {
                player.pause()
                progress.save(player, force = true)
            }
        }
        lifecycleOwner.lifecycle.addObserver(observer)
        onDispose { lifecycleOwner.lifecycle.removeObserver(observer) }
    }

    // Live: a channel stuck buffering for STALL_MS is reconnected at the live edge (a frozen picture often never
    // recovers by itself). After MAX_RECOVERIES in a row with no picture, say so instead of spinning forever.
    var recoveries by remember { mutableIntStateOf(0) }
    LaunchedEffect(buffering, live) {
        if (!live) return@LaunchedEffect
        if (!buffering) {
            if (player.playbackState == Player.STATE_READY) recoveries = 0
            return@LaunchedEffect
        }
        // A loop, not one pass: stop() and prepare() leave [buffering] true as Compose sees it, so this effect does
        // not start again by itself. stop() first, because prepare() does nothing while the player is buffering.
        while (true) {
            delay(if (hadPicture) LiveTuning.STALL_MS else LiveTuning.FIRST_OPEN_MS)
            if (player.playbackState != Player.STATE_BUFFERING || error != null) return@LaunchedEffect
            if (!player.playWhenReady) continue
            if (recoveries >= LiveTuning.MAX_RECOVERIES) {
                fail("This channel keeps freezing. The provider may be busy. Try another channel or come back in a minute.")
                return@LaunchedEffect
            }
            recoveries++
            stats?.let { it.reconnects++ }
            liveNote = "Reconnecting…"
            stallWatch.restart(SystemClock.elapsedRealtime())
            player.stop()
            player.seekToDefaultPosition()
            player.prepare()
        }
    }

    // Live: a channel has no end. When its stream closes, open it again instead of leaving a dead picture.
    LaunchedEffect(liveEnds) {
        if (!live || liveEnds == 0) return@LaunchedEffect
        liveNote = "Reconnecting…"
        delay(3_000)
        if (player.playbackState != Player.STATE_ENDED || error != null) return@LaunchedEffect
        stats?.let { it.reconnects++ }
        player.seekToDefaultPosition()
        player.prepare()
    }

    // While buffering, look once a second for a stall that has gone on too long (8 s, or 12 s within a minute).
    LaunchedEffect(buffering) {
        if (!buffering || stallWatch.fired) return@LaunchedEffect
        while (true) {
            delay(1_000)
            val why = stallWatch.check(SystemClock.elapsedRealtime())
            if (why.isNotEmpty()) {
                onStruggle(why)
                break
            }
        }
    }

    // "No English captions for this title" shows for 6 s the first time this playback finds that.
    var captionToast by remember { mutableStateOf<String?>(null) }
    var noEnglishShown by remember { mutableStateOf(false) }
    LaunchedEffect(captionState) {
        if (captionState is CaptionState.NoEnglish && !noEnglishShown) {
            noEnglishShown = true
            captionToast = Captions.note(captionState, captionMode)
            try {
                delay(6_000)
            } finally {
                captionToast = null // also when the state moves on (a pick in the CC menu)
            }
        }
    }

    // "Switched to 1080p for smoother playback" stays up for 5 s.
    LaunchedEffect(qualityNote) {
        if (qualityNote != null) {
            delay(5_000)
            qualityNote = null
        }
    }

    // Video (not live): buffering for PlaybackRescue.STALL_MS with no new data is a stall, e.g. a source
    // that hangs after a seek to another device's resume point. Without this it spins forever.
    LaunchedEffect(buffering, paused, live) {
        if (live || !buffering || paused) return@LaunchedEffect
        // Keeps watching after a reconnect (see the live effect above), so a second hang reaches the next step.
        while (true) {
            var loaded = player.bufferedPosition
            var still = 0L
            while (still < PlaybackRescue.STALL_MS) {
                delay(5_000)
                if (!player.playWhenReady || player.playbackState != Player.STATE_BUFFERING || error != null) return@LaunchedEffect
                val b = player.bufferedPosition
                if (b > loaded + 1_000) {
                    loaded = b
                    still = 0L
                } else {
                    still += 5_000
                }
            }
            recover(retryable = true, why = "stalled")
        }
    }

    // Hide the recovery note after 8 seconds (a reconnect note goes when the picture is back).
    LaunchedEffect(rescueNoteTick) {
        if (rescueNote != null && rescueNote != "Reconnecting…") {
            delay(8_000)
            rescueNote = null
        }
    }

    // Keep the screen on while playing. Paused for 10 minutes: let it go, so the screensaver can run.
    LaunchedEffect(paused) {
        if (paused) {
            delay(SCREEN_ON_WHILE_PAUSED_MS)
            keepScreenOn = false
        } else {
            keepScreenOn = true
        }
    }

    // Save the position every 15 seconds so Continue Watching survives a crash or power-off.
    LaunchedEffect(player) {
        while (true) {
            delay(15_000)
            if (player.isPlaying) rescue.onPlaying(player.currentPosition)
            progress.save(player)
            report.update(player)
        }
    }

    // Play Next at credits: position twice a second (UpNext decides; nothing is sent anywhere).
    LaunchedEffect(player, hook) {
        if (hook == null || live) return@LaunchedEffect
        while (true) {
            delay(500)
            hook.onTick?.invoke(player.currentPosition, player.duration, player.isPlaying)
        }
    }

    // Jarvis voice: this video is quieter while a line plays (this player's own volume; the TV's is untouched).
    LaunchedEffect(player) {
        com.mcd.tv.data.Voice.ducking.collect { d -> runCatching { player.volume = if (d) 0.3f else 1f } }
    }

    // Sleep timer countdown (restarts whenever the setting changes).
    LaunchedEffect(sleepRev) {
        if (live) return@LaunchedEffect // the timer is for videos, as before; Live TV leaves it as it is
        hook?.stopAtEnd = sleep.mode == com.mcd.tv.data.SleepTimer.Mode.EndOfVideo
        // Carried over from the last episode or source: say so once, so it is never a surprise.
        if (sleepRev == 0 && sleep.mode != com.mcd.tv.data.SleepTimer.Mode.Off) {
            sleepToast = sleep.label()
            sleepToastTick++
        }
        val left = sleep.remainingMs()
        if (left >= 0) {
            // One minute before: a note on screen, and Jarvis voice says the same (silent with no key).
            if (left > 65_000) {
                delay(left - 60_000)
                sleepToast = com.mcd.tv.data.VoiceLines.SLEEP_WARNING
                sleepToastTick++
                com.mcd.tv.data.Voice.say(com.mcd.tv.data.VoiceKind.SLEEP, com.mcd.tv.data.VoiceLines.SLEEP_WARNING)
            }
            delay(sleep.remainingMs().coerceAtLeast(0L))
            sleep.fired()
            sleepRev++
            player.pause()
            progress.save(player, force = true)
            currentOnSleep?.invoke()
        }
    }

    // Hide the "Sleep timer: ..." note 2.5 s after the last MENU press.
    LaunchedEffect(sleepToastTick) {
        if (sleepToast != null) {
            delay(if (sleepToast == com.mcd.tv.data.VoiceLines.SLEEP_WARNING) 8_000 else 2_500)
            sleepToast = null
        }
    }

    // MENU cycles the sleep timer on non-live video. Consumes both down and up so Media3 ignores it.
    val handleSleepKey: (KeyEvent) -> Boolean = { e ->
        if (e.keyCode != KeyEvent.KEYCODE_MENU || player.isCurrentMediaItemLive) {
            false
        } else {
            if (e.action == KeyEvent.ACTION_UP) {
                sleep.next()
                sleepRev++
                sleepToast = sleep.label()
                sleepToastTick++
            }
            true
        }
    }
    val keyHandler: (KeyEvent, Boolean) -> Boolean = { e, showing ->
        onKeyEvent?.invoke(e, showing) == true || (sleepTimerEnabled && handleSleepKey(e))
    }

    // With a next-source panel, the player view leaves the screen so its focus guard can't pull focus
    // away from the panel's buttons. The player is already stopped by the error.
    val showNextPanel = error != null && nextSource != null

    Box(modifier = Modifier.fillMaxSize().background(Color.Black)) {
        if (!showNextPanel) AndroidView(
            modifier = Modifier.fillMaxSize(),
            factory = { ctx ->
                TvPlayerView(ctx).apply {
                    this.player = player
                    useController = true
                    controllerShowTimeoutMs = 4000
                    controllerAutoShow = autoShowControls
                    setShowBuffering(PlayerView.SHOW_BUFFERING_ALWAYS)
                    setShowSubtitleButton(true) // CC button appears when the stream has subtitles
                    setShowFastForwardButton(true)
                    setShowRewindButton(true)
                    setShowNextButton(false)
                    setShowPreviousButton(false)
                    setControllerVisibilityListener(
                        PlayerView.ControllerVisibilityListener { v ->
                            controlsVisible = v == View.VISIBLE
                            if (v != View.VISIBLE) keepFocus() // the hidden buttons can't take remote keys
                        },
                    )
                    this.keepScreenOn = true
                    seekPreview = { label -> seekLabel = label }
                    isFocusable = true
                    isFocusableInTouchMode = true
                    post { requestFocus() } // remote key presses go to the player
                }
            },
            update = { view ->
                view.keyInterceptor = keyHandler
                view.keepScreenOn = keepScreenOn
            },
        )

        // No English captions: say so for a few seconds when the video opens, not only with the controls.
        if (error == null && !live && !controlsVisible) captionToast?.let { note ->
            Text(
                text = note,
                color = McdColors.White,
                fontSize = 16.sp,
                modifier = Modifier
                    .align(Alignment.TopStart)
                    .padding(top = 80.dp, start = 40.dp, end = 40.dp)
                    .background(McdColors.Card.copy(alpha = 0.9f))
                    .padding(horizontal = 16.dp, vertical = 8.dp),
            )
        }

        if (error == null) audioNote?.let { note ->
            Text(
                text = note,
                color = McdColors.White,
                fontSize = 16.sp,
                modifier = Modifier
                    .align(Alignment.BottomCenter)
                    .padding(bottom = 96.dp)
                    .background(McdColors.Card.copy(alpha = 0.9f))
                    .padding(horizontal = 20.dp, vertical = 12.dp),
            )
        }

        if (error == null && live) liveNote?.let { note ->
            Text(
                text = note,
                color = McdColors.White,
                fontSize = 16.sp,
                modifier = Modifier
                    .align(Alignment.TopStart)
                    .padding(top = 28.dp, start = 40.dp)
                    .background(McdColors.Card.copy(alpha = 0.9f))
                    .padding(horizontal = 16.dp, vertical = 8.dp),
            )
        }

        if (error == null && !live) rescueNote?.let { note ->
            Text(
                text = note,
                color = McdColors.White,
                fontSize = 16.sp,
                modifier = Modifier
                    .align(Alignment.TopStart)
                    .padding(top = 28.dp, start = 40.dp, end = 40.dp)
                    .background(McdColors.Card.copy(alpha = 0.9f))
                    .padding(horizontal = 16.dp, vertical = 8.dp),
            )
        }

        if (error == null) seekLabel?.let { label ->
            Text(
                text = label,
                color = McdColors.White,
                fontSize = 26.sp,
                modifier = Modifier
                    .align(Alignment.BottomCenter)
                    .padding(bottom = 48.dp)
                    .background(McdColors.Card.copy(alpha = 0.9f))
                    .padding(horizontal = 24.dp, vertical = 12.dp),
            )
        }

        if (error == null) qualityNote?.let { note ->
            Text(
                text = note,
                color = McdColors.White,
                fontSize = 18.sp,
                modifier = Modifier
                    .align(Alignment.BottomCenter)
                    .padding(bottom = 150.dp)
                    .background(McdColors.Card.copy(alpha = 0.9f))
                    .padding(horizontal = 20.dp, vertical = 12.dp),
            )
        }

        sleepToast?.let { msg ->
            Text(
                text = msg,
                color = McdColors.White,
                fontSize = 18.sp,
                modifier = Modifier
                    .align(Alignment.TopEnd)
                    .padding(top = 32.dp, end = 40.dp)
                    .background(McdColors.Card.copy(alpha = 0.9f))
                    .padding(horizontal = 20.dp, vertical = 12.dp),
            )
        }

        if (error == null) overlay?.invoke(this)

        val failed = error
        if (failed != null && nextSource != null) {
            NextSourcePanel(failed, nextSource, onBack, Modifier.align(Alignment.Center))
        } else if (failed != null) {
            val msg = failed
            Column(
                modifier = Modifier
                    .align(Alignment.Center)
                    .background(McdColors.Card.copy(alpha = 0.95f))
                    .padding(32.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
            ) {
                Text(text = "CAN'T PLAY THIS STREAM", style = broadcastStyle(28.sp, McdColors.Red))
                Text(text = msg, color = McdColors.White, fontSize = 16.sp, modifier = Modifier.padding(top = 12.dp))
                Text(
                    text = "Press BACK to return",
                    color = McdColors.Muted,
                    fontSize = 14.sp,
                    modifier = Modifier.padding(top = 16.dp),
                )
            }
        }
    }
}

/** The app's one sleep timer (main thread), shared by every player screen. */
object AppSleep {
    val timer = com.mcd.tv.data.SleepTimer { SystemClock.elapsedRealtime() }
}

/** How long the screen stays on while the player is paused. */
private const val SCREEN_ON_WHILE_PAUSED_MS = 10 * 60_000L

/** Height and bitrate of the video playing, for the quality fallback (0 / -1 = not known yet). */
private class VideoNow {
    var height = 0
    var bitrate = -1
}

/** Quality telemetry for one playback (main thread only). */
private class QualityTele {
    val estimator = ThroughputEstimator()
    val meter = BitrateMeter()
    /** Measured bitrate (bps) per picture height seen in this playback. */
    val bpsByHeight = HashMap<Int, Double>()
    /** The rendition on screen (from the decoder's input format). */
    var width = 0
    var height = 0
    /** Stepped down once (cap or switch), capped by us, or locked at 1080p after ExoPlayer left 4K. */
    var stepped = false
    var capped = false
    var locked = false

    /** Measured bitrate at [h], else the declared one (<= 0 = unknown). */
    fun bitrateAt(h: Int, declared: Int): Double = bpsByHeight[h] ?: declared.toDouble().coerceAtLeast(0.0)

    /** The highest measured bitrate of a 4K rendition, 0 when none played. */
    fun uhdBitrate(): Double = bpsByHeight.filterKeys { it >= QualityFallback.UHD_MIN_HEIGHT }.values.maxOrNull() ?: 0.0
}

/** Keeps [NowPlaying] current for this player: title, play or pause, position. Relay decides when to send it. */
private class NowReporter(private val title: String, private val meta: PlayMeta?, private val live: Boolean) {
    fun update(player: Player) {
        val dur = player.duration
        NowPlaying.set(
            NowPlaying.State(
                media = if (live) "live" else meta?.type ?: "video",
                id = meta?.tmdbId ?: 0,
                name = meta?.name?.ifBlank { null } ?: title,
                season = meta?.season ?: 0,
                episode = meta?.episode ?: 0,
                playing = player.playWhenReady && player.playbackState != Player.STATE_ENDED,
                positionMs = player.currentPosition.coerceAtLeast(0L),
                durationMs = if (dur > 0) dur else 0L,
                ts = System.currentTimeMillis(),
            ),
        )
    }

    fun clear() = NowPlaying.clear()
}

/**
 * Writes the resume position, skipping writes when the position moved 5 s or less since the last one.
 * Positions below [keepBelow] are not written: after a resume that failed, the saved spot stays until passed.
 */
private class ProgressSaver(
    private val meta: PlayMeta?,
    private val keepBelow: () -> Long = { 0L },
    /** The length to save for this player's length (SourceHealth.progressDurationMs). */
    private val lengthFor: (Long) -> Long = { it },
) {
    private var lastSavedMs = -1L

    fun save(player: Player, force: Boolean = false) {
        if (meta == null) return
        val dur = player.duration
        if (dur <= 0) return // C.TIME_UNSET is negative too
        val pos = player.currentPosition
        if (pos < keepBelow()) return
        if (!force && lastSavedMs >= 0 && kotlin.math.abs(pos - lastSavedMs) <= 5_000) return
        if (force && pos == lastSavedMs) return
        lastSavedMs = pos
        Library.record(meta, pos, lengthFor(dur), urgent = force)
    }
}

/** Error panel with "Try next source" (focused) and Back. Says "No more sources." when the list is used up. */
@Composable
private fun NextSourcePanel(detail: String, next: NextSource, onBack: (() -> Unit)?, modifier: Modifier = Modifier) {
    val scope = rememberCoroutineScope()
    var busy by remember { mutableStateOf(false) }
    var note by remember { mutableStateOf<String?>(null) }
    var more by remember { mutableStateOf(next.hasMore()) }
    val nextFocus = remember { FocusRequester() }
    val backFocus = remember { FocusRequester() }
    var tryJob by remember { mutableStateOf<Job?>(null) }
    // Leaving stops a lookup still running, so it can't open a player on top of the page you went back to.
    fun leave() {
        tryJob?.cancel()
        onBack?.invoke()
    }
    BackHandler(enabled = onBack != null) { leave() }
    // Focus the main choice; when the list runs out, the Try button goes away and Back takes focus.
    LaunchedEffect(more) {
        withFrameNanos { }
        runCatching { if (more) nextFocus.requestFocus() else backFocus.requestFocus() }
    }
    Column(
        modifier = modifier
            .background(McdColors.Card.copy(alpha = 0.95f))
            .padding(32.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Text(text = "CAN'T PLAY THIS STREAM", style = broadcastStyle(28.sp, McdColors.Red))
        Text(text = detail, color = McdColors.White, fontSize = 16.sp, modifier = Modifier.padding(top = 12.dp))
        val line = when {
            busy -> "Getting the next source…"
            note != null -> note
            !more -> "No more sources."
            else -> null
        }
        if (line != null) {
            Text(text = line, color = McdColors.Amber, fontSize = 15.sp, modifier = Modifier.padding(top = 12.dp))
        }
        Row(
            modifier = Modifier.padding(top = 20.dp),
            horizontalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            if (more) {
                ActionButton(
                    "Try next source",
                    {
                        if (!busy) {
                            busy = true
                            note = null
                            tryJob = scope.launch {
                                val msg = next.tryNext()
                                // null: the player is switching to the next source.
                                if (msg != null) {
                                    note = msg
                                    more = next.hasMore()
                                    busy = false
                                }
                            }
                        }
                    },
                    Modifier.focusRequester(nextFocus),
                    primary = true,
                )
            }
            ActionButton("Back", { leave() }, Modifier.focusRequester(backFocus))
        }
    }
}
