package com.mcd.tv.data

import com.mcd.tv.data.Wall.Day
import java.util.Calendar

/**
 * The running week of the work calendar on the Wall: today and the next six days, one cell a day. Pure.
 *
 * Shift calendars have habits this knows: a call day is a one-minute event with "call" in its title, and a
 * 24-hour shift ends a minute early (6:59) on the next day, which then says "Until 7a" and not "Off".
 */
object WorkWeek {
    const val DAYS = 7
    private const val MIN = 60_000L
    private const val HOUR = 60 * MIN
    /** A calendar that failed only just now is not worth a note. */
    private const val OLD_MS = 3 * HOUR
    private val CALL = Regex("\\bcall\\b", RegexOption.IGNORE_CASE)

    /** [main]: "7a-7p", "24 hours", "Call", "Until 7a" or "Off". [extra]: a second line, such as "+ Call". */
    data class Cell(val day: Int, val main: String, val extra: String?, val off: Boolean)

    /**
     * [cells] is empty when the calendar can't be read and nothing is known: never "Off" for a day that may have
     * a shift. [note]: when the shifts were last read, once that is hours ago.
     */
    data class Week(val source: Int, val name: String, val color: Long, val cells: List<Cell>, val note: String?)

    /** The week from [today], or null when the Wall has no work calendar. */
    fun of(feed: Wall.Feed, today: Int, now: Long): Week? {
        val i = feed.sources.indexOfFirst { it.kind == "work" }
        if (i < 0) return null
        val src = feed.sources[i]
        val events = feed.events.filter { it.source == i }
        val name = src.name.ifBlank { "Work" }
        if (src.error != null && events.isEmpty()) return Week(i, name, src.color, emptyList(), "Can't read this calendar right now.")
        val cells = List(DAYS) { d -> Day.plus(today, d).let { day -> cell(events.filter { it.isOn(day) }, day) } }
        val age = src.okAt?.let { now - it } ?: 0L
        val note = if (src.error == null || age < OLD_MS) null
        else if (age < 48 * HOUR) "Read ${age / HOUR} hours ago" else "Read ${age / (24 * HOUR)} days ago"
        return Week(i, name, src.color, cells, note)
    }

    internal fun cell(events: List<Wall.Event>, day: Int): Cell {
        val (calls, shifts) = events.partition { isCall(it) }
        // A shift that starts today comes before the end of last night's.
        val parts = shifts.sortedWith(compareBy({ it.firstDay < day }, { it.start ?: 0L })).map { label(it, day) }.distinct() +
            (if (calls.isEmpty()) emptyList() else listOf("Call"))
        if (parts.isEmpty()) return Cell(day, "Off", null, off = true)
        return Cell(day, parts[0], parts.drop(1).takeIf { it.isNotEmpty() }?.joinToString(" ") { "+ $it" }, off = false)
    }

    private fun isCall(e: Wall.Event): Boolean =
        CALL.containsMatchIn(e.title) && (e.allDay || (e.end ?: 0L) - (e.start ?: 0L) <= MIN)

    private fun label(e: Wall.Event, day: Int): String {
        val start = e.start ?: return "All day"
        val end = roundUp(maxOf(e.end ?: start, start))
        return when {
            e.firstDay < day && e.lastDay > day -> "All day"
            e.firstDay < day -> "Until ${time(end)}"
            end - start <= 2 * MIN -> "From ${time(start)}"
            end - start in 23 * HOUR..25 * HOUR -> "24 hours"
            else -> "${time(start)}-${time(end)}"
        }
    }

    /** 6:59 means 7. */
    private fun roundUp(ms: Long): Long = if (ms / MIN % 60 == 59L) ms + MIN else ms

    /** "7a", "3:30p". */
    private fun time(ms: Long): String {
        val c = Calendar.getInstance().apply { timeInMillis = ms }
        val h = c.get(Calendar.HOUR).let { if (it == 0) 12 else it }
        val m = c.get(Calendar.MINUTE)
        return "$h" + (if (m == 0) "" else ":" + m.toString().padStart(2, '0')) + if (c.get(Calendar.AM_PM) == Calendar.AM) "a" else "p"
    }
}
