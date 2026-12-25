package com.mcd.tv.data

/**
 * One Multiview tile's phase and what to do on each player event. Pure (MultiviewTileTest); the tile in
 * ui/MultiviewScreen.kt carries out the action.
 *
 *   Playing --error--> Retrying (one retry after 2.5 s: a provider slot may free up a moment later)
 *   Retrying --ready--> Playing (a fresh retry is earned, so a hiccup an hour later is retried too)
 *   Retrying --error--> Failed (the message shows in this tile only)
 *   Failed --ready--> Playing (the tile was reopened when the app came back)
 * Falling behind the live window is not a failure in any phase: the tile jumps to the live edge.
 */
object MultiviewTile {
    enum class Phase { PLAYING, RETRYING, FAILED }
    enum class Act { NONE, JUMP_TO_LIVE, RETRY_LATER }

    const val RETRY_DELAY_MS = 2_500L

    data class Step(val phase: Phase, val act: Act)

    /** The player shows a picture. */
    fun onReady(@Suppress("UNUSED_PARAMETER") phase: Phase): Phase = Phase.PLAYING

    /** The player reported an error. [behindLiveWindow]: it only fell behind the live edge. */
    fun onError(phase: Phase, behindLiveWindow: Boolean): Step = when {
        behindLiveWindow -> Step(phase, Act.JUMP_TO_LIVE)
        phase == Phase.PLAYING -> Step(Phase.RETRYING, Act.RETRY_LATER)
        else -> Step(Phase.FAILED, Act.NONE)
    }

    /** Media3 codes 3001 and 3002: the answer is not a playlist or container it can read. The same rule as the main player; a busy or refused stream is not one. */
    fun retryAsTs(errorCode: Int): Boolean = errorCode in 3001..3002

    /** The app came back to the front: must the tile be prepared again? ([errored]: the player holds an error or is idle.) */
    fun reopenOnReturn(errored: Boolean): Boolean = errored
}
