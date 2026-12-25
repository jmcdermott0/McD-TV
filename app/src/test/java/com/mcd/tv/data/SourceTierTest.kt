package com.mcd.tv.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class SourceTierTest {
    @Test fun remuxAndFourKDiscAreS() {
        assertEquals(SourceTier.S, SourceTier.of(5, "4K", hdr = false))
        assertEquals(SourceTier.S, SourceTier.of(5, "1080p", hdr = false)) // 1080p REMUX
    }

    @Test fun fourKWebDlWithHdrIsSWithoutHdrIsA() {
        assertEquals(SourceTier.S, SourceTier.of(4, "4K", hdr = true))
        assertEquals(SourceTier.A, SourceTier.of(4, "4K", hdr = false))
    }

    @Test fun tenEightyDiscOrWebDlIsA() {
        assertEquals(SourceTier.A, SourceTier.of(4, "1080p", hdr = false))
        assertEquals(SourceTier.A, SourceTier.of(4, "1080p", hdr = true))
    }

    @Test fun webRipIsBAndTheRestIsC() {
        assertEquals(SourceTier.B, SourceTier.of(3, "1080p", hdr = false))
        assertEquals(SourceTier.B, SourceTier.of(3, "4K", hdr = true)) // a 4K WEBRip stays B: HDR does not lift it
        assertEquals(SourceTier.C, SourceTier.of(2, "720p", hdr = false))
        assertEquals(SourceTier.C, SourceTier.of(1, "", hdr = false))
    }

    /** The letter never ranks two sources differently from the stars they replace. */
    @Test fun aHigherStarCountNeverGetsALowerTier() {
        for (res in listOf("4K", "1080p", "720p", "SD", "")) for (hdr in listOf(false, true)) {
            val tiers = (1..5).map { SourceTier.of(it, res, hdr).ordinal }
            assertTrue("$res hdr=$hdr $tiers", tiers.zipWithNext().all { (lo, hi) -> hi <= lo })
        }
    }
}

class StreamSlotsTest {
    @Test fun oneStreamAccountCoversOneTile() {
        assertEquals(1, StreamSlots.covered(4, 1))
        assertEquals(3, StreamSlots.over(4, 1))
        assertEquals("4 TILES · 1 PROVIDER STREAM", StreamSlots.label(4, 1))
        assertEquals("Your provider plays 1 stream at a time. One of these channels plays; the others wait. Press OK on a tile to switch to it.", StreamSlots.note(4, 1))
    }

    @Test fun aSetupThatFitsSaysSo() {
        assertEquals(0, StreamSlots.over(1, 1))
        assertEquals("1 TILE · 1 PROVIDER STREAM", StreamSlots.label(1, 1))
        assertEquals("Your provider plays 1 stream at a time. These channels fit.", StreamSlots.note(1, 1))
        assertEquals("Your provider plays 4 streams at a time. These channels fit.", StreamSlots.note(2, 4))
    }

    @Test fun moreTilesThanStreams() {
        assertEquals(2, StreamSlots.covered(4, 2))
        assertEquals("4 TILES · 2 PROVIDER STREAMS", StreamSlots.label(4, 2))
        assertEquals("Your provider plays 2 streams at a time. 2 of these channels wait. Press OK on a tile to switch to it.", StreamSlots.note(4, 2))
    }

    @Test fun aFailedTileNamesTheLimitOnlyWhenItIsKnownAndExceeded() {
        assertEquals("Couldn't play this channel. Your provider plays 1 stream at a time, so another TV or phone may be using it.", StreamSlots.failNote(4, 1))
        assertEquals("Couldn't play this channel. Your provider plays 2 streams at a time, so another TV or phone may be using it.", StreamSlots.failNote(4, 2))
        assertTrue(StreamSlots.failNote(2, 0).startsWith("Couldn't play this channel"))
        assertTrue(StreamSlots.failNote(2, 4).startsWith("Couldn't play this channel"))
        assertTrue(StreamSlots.failNote(1, 1).startsWith("Couldn't play this channel"))
    }

    /** The playlist did not say (plain M3U): no numbers are made up. */
    @Test fun unknownLimitKeepsTheGeneralAdvice() {
        assertEquals(2, StreamSlots.covered(2, 0))
        assertEquals(0, StreamSlots.over(4, 0))
        assertEquals("2 TILES", StreamSlots.label(2, 0))
        assertTrue(StreamSlots.note(2, 0).startsWith("Many IPTV providers"))
    }
}
