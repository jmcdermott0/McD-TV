package com.mcd.tv.data

/** Which agenda rows the Wall shows when the list is longer than the room above the work week. Pure. */
object WallFit {
    /**
     * How many of the first rows to show in [room] pixels, with [gap] between rows. A row is never cut in half,
     * and the list never ends on a day header with no event under it. [heights] and [header] are in list order.
     */
    fun count(heights: IntArray, header: BooleanArray, gap: Int, room: Int): Int {
        var used = 0
        var n = 0
        for (i in heights.indices) {
            val next = used + (if (i == 0) 0 else gap) + heights[i]
            if (next > room) break
            used = next
            n = i + 1
        }
        while (n > 0 && header.getOrElse(n - 1) { false }) n--
        return n
    }
}
