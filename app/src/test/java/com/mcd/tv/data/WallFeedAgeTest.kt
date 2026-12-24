package com.mcd.tv.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class WallFeedAgeTest {
    private val now = 1_800_000_000_000L
    private val min = 60_000L
    private val hour = 60 * min

    @Test fun aFreshFeedSaysNothing() {
        assertNull(WallFeedAge.note(now, now))
        assertNull(WallFeedAge.note(now - 10 * min, now))
        assertNull(WallFeedAge.note(now - 44 * min, now))
    }

    @Test fun anOldFeedSaysHowOld() {
        assertEquals("Calendar last updated 45 minutes ago", WallFeedAge.note(now - 45 * min, now))
        assertEquals("Calendar last updated an hour ago", WallFeedAge.note(now - 90 * min, now))
        // The longest real gap between GitHub's builds in December 2026 was about 10 hours.
        assertEquals("Calendar last updated 10 hours ago", WallFeedAge.note(now - 10 * hour - 17 * min, now))
        assertEquals("Calendar last updated 3 days ago", WallFeedAge.note(now - 75 * hour, now))
    }

    /** No build time (an old cached feed) or a TV clock behind the feed: no note, never a negative age. */
    @Test fun unknownOrFutureBuildTimeSaysNothing() {
        assertNull(WallFeedAge.note(0, now))
        assertNull(WallFeedAge.note(now + 5 * min, now))
    }
}
