package com.mcd.tv.data

import org.junit.Assert.assertEquals
import org.junit.Test

class WallFitTest {
    // A day header is 20 high and an event 40, with 6 between rows, as a stand-in for the Wall's agenda.
    private val h = 20
    private val e = 40
    private fun count(room: Int, vararg rows: Int) =
        WallFit.count(rows, BooleanArray(rows.size) { rows[it] == h }, 6, room)

    @Test fun everythingShowsWhenItFits() {
        assertEquals(4, count(138, h, e, h, e))
        assertEquals(4, count(500, h, e, h, e))
        assertEquals(0, count(500))
    }

    /** December 30, 2026: the third day's event was cut in half by the work week bar. */
    @Test fun aRowThatWouldBeCutIsLeftOutWithItsHeader() {
        // Today and tomorrow take 138. Friday's header fits at 164 but its event needs 210: neither shows.
        assertEquals(4, count(190, h, e, h, e, h, e))
        assertEquals(4, count(209, h, e, h, e, h, e))
        assertEquals(6, count(210, h, e, h, e, h, e))
    }

    @Test fun aDayShowsTheEventsThatFit() {
        // Today has three events and there is room for two.
        assertEquals(3, count(115, h, e, e, e))
        assertEquals(4, count(158, h, e, e, e))
    }

    @Test fun neverEndsOnAHeader() {
        assertEquals(0, count(30, h, e))
        assertEquals(2, count(120, h, e, h, h, e))
    }
}
