package com.mcd.tv.data

import com.mcd.tv.data.MultiviewTile.Act
import com.mcd.tv.data.MultiviewTile.Phase
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class MultiviewTileTest {
    @Test fun firstErrorIsRetriedOnce() {
        assertEquals(MultiviewTile.Step(Phase.RETRYING, Act.RETRY_LATER), MultiviewTile.onError(Phase.PLAYING, false))
        assertEquals(2_500L, MultiviewTile.RETRY_DELAY_MS)
    }

    @Test fun secondErrorInARowFails() {
        assertEquals(MultiviewTile.Step(Phase.FAILED, Act.NONE), MultiviewTile.onError(Phase.RETRYING, false))
        assertEquals(MultiviewTile.Step(Phase.FAILED, Act.NONE), MultiviewTile.onError(Phase.FAILED, false))
    }

    /** The bug fixed on November 9, 2026: the retry was spent for good, so a hiccup an hour later failed at once. */
    @Test fun aPictureEarnsAFreshRetry() {
        var phase = MultiviewTile.onError(Phase.PLAYING, false).phase
        phase = MultiviewTile.onReady(phase)
        assertEquals(Phase.PLAYING, phase)
        assertEquals(Act.RETRY_LATER, MultiviewTile.onError(phase, false).act)
    }

    @Test fun aFailedTileThatPlaysAgainIsPlaying() {
        assertEquals(Phase.PLAYING, MultiviewTile.onReady(Phase.FAILED))
    }

    @Test fun fallingBehindTheLiveEdgeIsNeverAFailure() {
        for (p in Phase.values()) assertEquals(MultiviewTile.Step(p, Act.JUMP_TO_LIVE), MultiviewTile.onError(p, true))
    }

    @Test fun onlyAnErroredTileIsReopenedOnReturn() {
        assertTrue(MultiviewTile.reopenOnReturn(errored = true))
        assertFalse(MultiviewTile.reopenOnReturn(errored = false))
    }

    @Test
    fun onlyAnUnreadableAnswerIsOpenedAsMpegTs() {
        assertTrue(MultiviewTile.retryAsTs(3002)) // manifest malformed
        assertFalse(MultiviewTile.retryAsTs(2004)) // refused or busy (403, 409)
        assertFalse(MultiviewTile.retryAsTs(4001)) // decoder
    }
}
