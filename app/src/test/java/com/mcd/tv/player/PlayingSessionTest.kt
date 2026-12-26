package com.mcd.tv.player

import androidx.media3.common.Player
import org.junit.Assert.assertEquals
import org.junit.Test

/** The number McD-Server's updater looks for (tools/mcd-server/update-tvs.sh greps state=3). */
class PlayingSessionTest {
    @Test fun aPlayingOrLoadingVideoHoldsTheUpdateBack() {
        assertEquals(3, PlayingSession.state(true, Player.STATE_READY))
        assertEquals(3, PlayingSession.state(true, Player.STATE_BUFFERING))
    }

    @Test fun aPausedEndedOrFailedVideoDoesNot() {
        assertEquals(2, PlayingSession.state(false, Player.STATE_READY))
        assertEquals(1, PlayingSession.state(true, Player.STATE_ENDED))
        assertEquals(1, PlayingSession.state(true, Player.STATE_IDLE))
    }
}
