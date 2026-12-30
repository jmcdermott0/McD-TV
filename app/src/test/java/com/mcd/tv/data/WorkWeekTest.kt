package com.mcd.tv.data

import com.mcd.tv.data.Wall.Day
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Before
import org.junit.Test
import java.util.Calendar
import java.util.TimeZone

class WorkWeekTest {
    private val zone = TimeZone.getDefault()
    @Before fun home() = TimeZone.setDefault(TimeZone.getTimeZone("America/Chicago"))
    @After fun back() = TimeZone.setDefault(zone)

    private val today = 20261229
    private fun at(day: Int, h: Int, m: Int = 0): Long =
        Day.calendar(day).apply { set(Calendar.HOUR_OF_DAY, h); set(Calendar.MINUTE, m) }.timeInMillis
    private fun shift(day: Int, a: Int, b: Int) = Wall.Event(1, "Unit - Day", at(day, a), at(day, b))
    private fun call(day: Int, h: Int) = Wall.Event(1, "Unit - Call - RN", at(day, h), at(day, h, 1))
    private fun feed(vararg e: Wall.Event, error: String? = null, okAt: Long? = null) = Wall.Feed(
        at(today, 12),
        listOf(Wall.Source("Home", "Home", 1, "personal", null), Wall.Source("Partner work", "Work", 2, "work", error, okAt)),
        e.toList(), null,
    )
    private fun week(f: Wall.Feed) = WorkWeek.of(f, today, at(today, 12))!!

    @Test fun sevenDaysFromTodayAcrossTheNewYear() {
        val w = week(feed(shift(today, 7, 19), shift(20270104, 7, 15), shift(20270105, 7, 19)))
        assertEquals(listOf(20261229, 20261230, 20261231, 20270101, 20270102, 20270103, 20270104), w.cells.map { it.day })
        assertEquals(listOf("7a-7p", "Off", "Off", "Off", "Off", "Off", "7a-3p"), w.cells.map { it.main })
        assertEquals("Partner work", w.name)
        assertNull(w.note)
    }

    @Test fun aCallDayIsAOneMinuteEvent() {
        val c = week(feed(shift(today, 7, 19), call(today, 20), call(20261230, 8))).cells
        assertEquals("7a-7p", c[0].main); assertEquals("+ Call", c[0].extra)
        assertEquals("Call", c[1].main); assertNull(c[1].extra)
    }

    @Test fun aTwentyFourHourShiftRunsIntoTheNextDay() {
        val c = week(feed(Wall.Event(1, "Unit - 24 Hour", at(today, 7), at(20261230, 6, 59)))).cells
        assertEquals(listOf("24 hours", "Until 7a", "Off"), c.take(3).map { it.main })
        assertEquals(false, c[1].off)
    }

    @Test fun aNightShiftAndTheNextOne() {
        val c = week(feed(
            Wall.Event(1, "Unit", at(today, 19), at(20261230, 7)), Wall.Event(1, "Unit", at(20261230, 19), at(20261231, 7, 30)),
        )).cells
        assertEquals("7p-7a", c[0].main)
        assertEquals("7p-7:30a", c[1].main); assertEquals("+ Until 7a", c[1].extra)
        assertEquals("Until 7:30a", c[2].main)
    }

    @Test fun otherCalendarsStayOut() =
        assertEquals("Off", week(feed(Wall.Event(0, "Dentist", at(today, 9), at(today, 10)))).cells[0].main)

    /** A calendar that can't be read must not tell the house that everyone is off. */
    @Test fun unreadableIsNotOff() {
        val w = week(feed(error = "failed"))
        assertEquals(emptyList<WorkWeek.Cell>(), w.cells)
        assertEquals("Can't read this calendar right now.", w.note)
    }

    @Test fun oldShiftsSayHowOldTheyAre() {
        fun note(hours: Long) = week(feed(shift(today, 7, 19), error = "failed", okAt = at(today, 12) - hours * 3_600_000)).note
        assertNull(note(1))
        assertEquals("Read 5 hours ago", note(5))
        assertEquals("Read 3 days ago", note(72))
    }

    @Test fun noWorkCalendarNoWeek() =
        assertNull(WorkWeek.of(Wall.Feed(0, listOf(Wall.Source("Home", "Home", 1, "personal", null)), emptyList(), null), today, 0))
}
