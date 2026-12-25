package com.mcd.tv.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class LiveFeedsTest {
    @Test fun aDeadFeedMovesToTheNextOne() {
        assertEquals(1, LiveFeeds.next(4, 0, setOf(0)))
        assertEquals(0, LiveFeeds.next(4, 3, setOf(3))) // wraps
        assertEquals(3, LiveFeeds.next(4, 1, setOf(1, 2)))
    }
    @Test fun itStopsAndAsks() {
        assertNull(LiveFeeds.next(1, 0, setOf(0)))
        assertNull(LiveFeeds.next(2, 1, setOf(0, 1)))
        assertNull(LiveFeeds.next(20, 2, setOf(0, 1, 2))) // three tries, then the viewer decides
    }
}
