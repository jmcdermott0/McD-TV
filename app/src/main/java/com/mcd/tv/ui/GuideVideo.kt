package com.mcd.tv.ui

import android.view.ViewGroup
import androidx.annotation.OptIn
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.media3.common.C
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.DefaultDataSource
import androidx.media3.datasource.DefaultHttpDataSource
import androidx.media3.exoplayer.DefaultRenderersFactory
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory
import androidx.media3.ui.AspectRatioFrameLayout
import androidx.media3.ui.PlayerView
import coil.compose.AsyncImage
import com.mcd.tv.data.Channel
import com.mcd.tv.data.M3u
import com.mcd.tv.data.Prefs
import com.mcd.tv.data.StreamDiag
import com.mcd.tv.player.LiveTuning
import kotlinx.coroutines.delay

/** When My Guide shows the focused channel's picture, without sound (Settings > Live TV > Guide). */
internal object GuideVideo {
    /** Focus must rest this long on a channel: scrolling through the guide opens no streams. */
    const val REST_MS = 1_500L

    /**
     * "auto" shows it only when the account is known to play two or more streams: on a one-stream account a preview
     * would stop whatever another TV or phone is watching. "on" and "off" are the viewer's own choice.
     */
    fun enabled(): Boolean = !Prefs.qaMode && com.mcd.tv.data.GuidePreviewRule.shows(Prefs.guidePreview, M3u.maxConnections)
}

/** The preview box: the channel's logo, then its picture when focus has rested on it. */
@Composable
internal fun GuidePreviewVideo(ch: Channel?, modifier: Modifier) {
    var resting by remember { mutableStateOf<Channel?>(null) }
    LaunchedEffect(ch?.url) {
        resting = null
        if (ch == null) return@LaunchedEffect
        delay(GuideVideo.REST_MS)
        resting = ch
    }
    // Leaving the app closes the stream; coming back opens it again.
    var front by remember { mutableStateOf(true) }
    @Suppress("DEPRECATION")
    val owner = androidx.compose.ui.platform.LocalLifecycleOwner.current
    DisposableEffect(owner) {
        val o = LifecycleEventObserver { _, e ->
            if (e == Lifecycle.Event.ON_STOP) front = false else if (e == Lifecycle.Event.ON_START) front = true
        }
        owner.lifecycle.addObserver(o)
        onDispose { owner.lifecycle.removeObserver(o) }
    }
    Box(modifier.background(McdColors.Card).border(1.dp, McdColors.Line.copy(alpha = 0.6f), HudShapeSmall), contentAlignment = Alignment.Center) {
        if (ch?.logo != null) {
            AsyncImage(model = ch.logo, contentDescription = null, contentScale = ContentScale.Fit, modifier = Modifier.size(width = 110.dp, height = 56.dp))
        }
        val r = resting
        if (front && r != null && r.url == ch?.url) key(r.url) { PreviewPlayer(r) }
    }
}

@OptIn(UnstableApi::class)
@Composable
private fun PreviewPlayer(ch: Channel) {
    val context = LocalContext.current
    var picture by remember { mutableStateOf(false) }
    val player = remember {
        val http = DefaultHttpDataSource.Factory().setAllowCrossProtocolRedirects(true).setUserAgent(M3u.userAgent)
            .setConnectTimeoutMs(12_000).setReadTimeoutMs(20_000)
        ExoPlayer.Builder(context, DefaultRenderersFactory(context).setEnableDecoderFallback(true))
            .setMediaSourceFactory(DefaultMediaSourceFactory(DefaultDataSource.Factory(context, http)))
            .setLoadControl(LiveTuning.loadControl(tile = true))
            .build()
            .apply {
                volume = 0f
                trackSelectionParameters = trackSelectionParameters.buildUpon().setTrackTypeDisabled(C.TRACK_TYPE_AUDIO, true)
                    .setMaxVideoSize(960, 540).setForceLowestBitrate(true).build()
                val url = (if (StreamDiag.preferTs) StreamDiag.tsUrl(ch.url) else null) ?: ch.url
                setMediaItem(multiviewMediaItem(url))
                playWhenReady = true
            }
    }
    DisposableEffect(player) {
        val l = object : Player.Listener {
            override fun onRenderedFirstFrame() { picture = true }
            // No retry and no message: it is only a preview. The logo stays.
            override fun onPlayerError(error: PlaybackException) { picture = false; player.stop() }
        }
        player.addListener(l)
        LiveTuning.takeOver(player) // one live stream at a time: the full player stops this one before it opens its own
        player.prepare()
        onDispose {
            LiveTuning.left(player)
            player.removeListener(l)
            player.release()
        }
    }
    AndroidView(
        modifier = Modifier.fillMaxSize().padding(1.dp).alpha(if (picture) 1f else 0f),
        factory = { ctx ->
            PlayerView(ctx).apply {
                layoutParams = ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
                useController = false
                resizeMode = AspectRatioFrameLayout.RESIZE_MODE_ZOOM
                isFocusable = false
                isFocusableInTouchMode = false
                descendantFocusability = ViewGroup.FOCUS_BLOCK_DESCENDANTS
                this.player = player
            }
        },
    )
}
