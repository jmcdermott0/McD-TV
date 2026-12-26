package com.mcd.tv.player

import android.content.Context
import android.media.session.MediaSession
import android.media.session.PlaybackState
import androidx.media3.common.Player

/**
 * Tells Android that this TV is playing. McD-Server's updater reads it (`dumpsys media_session`, state 3) and leaves a
 * TV that plays alone, also at night. With [controls], play and pause from Alexa or a remote's media keys that reach
 * Android and not Jarvis work too; Multiview's tiles only report.
 */
class PlayingSession(context: Context, private val player: Player, controls: Boolean) : Player.Listener {
    private val session = MediaSession(context, "Jarvis")
    private val actions = if (controls) PlaybackState.ACTION_PLAY or PlaybackState.ACTION_PAUSE or PlaybackState.ACTION_PLAY_PAUSE else 0L

    init {
        if (controls) {
            session.setCallback(object : MediaSession.Callback() {
                override fun onPlay() = player.play()
                override fun onPause() = player.pause()
            })
        }
        report()
        session.isActive = true
        player.addListener(this)
    }

    private fun report() {
        session.setPlaybackState(
            PlaybackState.Builder().setActions(actions)
                .setState(state(player.playWhenReady, player.playbackState), PlaybackState.PLAYBACK_POSITION_UNKNOWN, 1f).build(),
        )
    }

    override fun onPlayWhenReadyChanged(playWhenReady: Boolean, reason: Int) = report()

    override fun onPlaybackStateChanged(playbackState: Int) = report()

    fun release() {
        player.removeListener(this)
        session.isActive = false
        session.release()
    }

    companion object {
        /** Loading counts as playing: someone is waiting for the picture. Ended or failed does not. Pure, for tests. */
        fun state(playWhenReady: Boolean, playbackState: Int): Int = when {
            playbackState == Player.STATE_IDLE || playbackState == Player.STATE_ENDED -> PlaybackState.STATE_STOPPED
            playWhenReady -> PlaybackState.STATE_PLAYING
            else -> PlaybackState.STATE_PAUSED
        }
    }
}
