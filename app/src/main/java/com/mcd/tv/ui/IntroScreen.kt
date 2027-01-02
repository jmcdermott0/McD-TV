package com.mcd.tv.ui

import android.media.MediaPlayer
import android.util.Log
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.LinearOutSlowInEasing
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.focusable
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.key.KeyEventType
import androidx.compose.ui.input.key.onKeyEvent
import androidx.compose.ui.input.key.type
import androidx.compose.ui.platform.LocalContext
import com.mcd.tv.R
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

/** How long the logo stays up, fades included. */
private const val LOGO_MS = 2_000L
private const val FADE_IN_MS = 450
private const val FADE_OUT_MS = 300

/**
 * The opening: the Jarvis wordmark on the page color with one soft sound (res/raw/logo_sound.ogg, made by
 * tools/intro/make_sound.py), two seconds, then [onDone]. Any key ends it at once. The time decides when it ends, not the
 * sound, so a TV that cannot play the sound still moves on.
 */
@Composable
fun IntroScreen(onDone: () -> Unit) {
    val context = LocalContext.current
    val done by rememberUpdatedState(onDone)
    var finished by remember { mutableStateOf(false) }
    val focus = remember { FocusRequester() }
    val alpha = remember { Animatable(0f) }
    val grow = remember { Animatable(0.97f) }
    val finish: () -> Unit = {
        if (!finished) {
            finished = true
            Log.i("JarvisIntro", "logo closed")
            done()
        }
    }

    DisposableEffect(Unit) {
        Log.i("JarvisIntro", "logo shown")
        val sound = runCatching { MediaPlayer.create(context, R.raw.logo_sound)?.apply { start() } }
            .onFailure { Log.w("JarvisIntro", "logo sound failed", it) }.getOrNull()
        onDispose { runCatching { sound?.release() } }
    }
    LaunchedEffect(Unit) {
        runCatching { focus.requestFocus() }
        launch { grow.animateTo(1f, tween(LOGO_MS.toInt(), easing = LinearOutSlowInEasing)) }
        launch { alpha.animateTo(1f, tween(FADE_IN_MS, easing = FastOutSlowInEasing)) }
        delay(LOGO_MS - FADE_OUT_MS)
        launch { alpha.animateTo(0f, tween(FADE_OUT_MS)) }
        delay(FADE_OUT_MS.toLong())
        finish()
    }

    Box(
        Modifier
            .fillMaxSize()
            .background(McdColors.Navy)
            .focusRequester(focus)
            .focusable()
            .onKeyEvent { e ->
                if (e.type == KeyEventType.KeyUp) finish()
                true
            },
        contentAlignment = Alignment.Center,
    ) {
        McdLogo(
            scale = 2.6f,
            modifier = Modifier.graphicsLayer { this.alpha = alpha.value; scaleX = grow.value; scaleY = grow.value },
        )
    }
}
