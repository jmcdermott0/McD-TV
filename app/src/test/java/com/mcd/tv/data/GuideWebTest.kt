package com.mcd.tv.data

import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/** TV listings read by the TV for the known networks that no other guide has. The programmes are made up. */
class GuideWebTest {
    private var n = 0
    private fun ch(name: String) = Channel(name, null, "g", "http://h/live/u/p/${++n}.m3u8", null)
    private fun item(i: Int, st: String, min: Int, show: String, ep: String = "", more: String = "") =
        """<div id="itemheader$i"class="list-group-item"data-st="$st"data-duration="$min"data-showName="$show"data-episodeTitle="$ep"data-repeat=""data-live=""data-showType="Sitcom, Holidays"$more data-description="A > B &amp; C"data-team1=""data-team2="">"""
    private fun page(vararg items: String, zone: String = "America/Chicago") =
        """<select id="timezone_selector"><option value="America/New_York" > Eastern </option><option value="$zone" selected> Central </option></select>""" + items.joinToString("")

    // 2026-12-25 19:00 Central
    private val seven = 1798246800000L

    @Test fun readsAPage() {
        val game = """<div id="itemheader3"data-st="2026-12-25 21:00:00"data-duration="150"data-showName="NBA Basketball"data-episodeTitle="Heat at Celtics"data-live="1"data-showType="Sports, Basketball"data-team1="Heat"data-team2="Celtics">"""
        val p = GuideWeb.parse(page(item(2, "2026-12-25 19:30:00", 90, "Movie", "A Film"), item(1, "2026-12-25 19:00:00", 30, "Tom &amp; Ann", "Part 1"), game, item(4, "soon", 30, "Bad"), item(5, "2026-12-25 23:30:00", 0, "Bad")))
        assertEquals(listOf("Tom & Ann", "A Film", "NBA Basketball: Heat at Celtics"), p.map { it.title })
        assertEquals(seven, p[0].start)
        assertEquals(seven + 30 * 60_000, p[0].end)
        assertEquals("Part 1", p[0].sub)
        assertEquals("A > B & C", p[0].desc)
        assertEquals(listOf("Sitcom", "Holidays"), p[0].categories)
        assertTrue(p[2].live && !p[0].live)
        assertEquals(seven - 3600_000, GuideWeb.parse(page(item(1, "2026-12-25 19:00:00", 30, "X"), zone = "America/New_York"))[0].start)
        assertTrue(GuideWeb.parse("<html>Not here</html>").isEmpty())
    }

    @Test fun findsRealPlaylistNames() {
        val real = repoFile("app/src/test/resources/live-lineup-fixture.txt").readText().lines().filter { it.isNotBlank() && !it.startsWith("#") && !it.startsWith("GROUP") }.map { ch(it.split('|')[2]) }
        val m = GuideWeb.missing(real, emptyMap(), seven)
        val byUrl = real.associateBy { it.url }
        val got = m.entries.associate { (s, k) -> s.names[0] to k.map { byUrl.getValue(it).name } }
        assertEquals("every station finds a channel", GuideWeb.STATIONS.map { it.names[0] }.toSet(), got.keys)
        assertTrue(got.values.flatten().none { it.startsWith("CA:") })
        assertTrue("US: FX HD" in got.getValue("FX") && got.getValue("FX").none { "FXM" in it })
        assertTrue("US: REELZ FAMUS HD" in got.getValue("REELZ") && got.getValue("REELZ").none { "FAMOUS" in it })
        assertTrue(got.getValue("HBO").none { "2" in it || "SIGNATURE" in it })
        assertEquals(listOf("US: ESPN 2 HD"), got.getValue("ESPN 2").filter { it.startsWith("US:") })
    }

    @Test fun otherCountriesAndWestFeedsAreLeftAlone() {
        val l = listOf(ch("UK: DISCOVERY"), ch("CA: A & E"), ch("US: HBO WEST HD"), ch("US: AMC HD"))
        assertEquals(listOf(l[3].url), GuideWeb.missing(l, emptyMap(), seven).values.flatten())
    }

    @Test fun onlyChannelsWithoutAGuideAreRead() = runBlocking {
        val l = listOf(ch("US: ESPN HD"), ch("TV: ESPN"), ch("US: AMC HD"))
        val has = mapOf(l[2].url to listOf(Programme("Long", seven, seven + 9 * 3600_000L, "")), l[0].url to listOf(Programme("Old", 0, 1, "")))
        val asked = ArrayList<String>()
        val day = page(item(1, "2026-12-25 19:00:00", 600, "Game Day"))
        val g = GuideWeb.load(l, has, {}, { asked += it; day }, seven)
        assertEquals(setOf(l[0].url, l[1].url), g.keys)
        assertEquals(listOf("espn-hd/3036/2026-12-25"), asked)
        assertEquals("Game Day", GuideWeb.over(has, g).getValue(l[0].url).single().title)
        GuideWeb.load(l, has, {}, { asked += it; day }, seven + 60_000)
        assertEquals("kept for hours", 1, asked.size)
    }

    @Test fun lateAtNightTheNextDayIsReadToo() = runBlocking {
        val now = seven + 9 * 3600_000L // 4 AM: still the listings of the 25th
        val asked = ArrayList<String>()
        val g = GuideWeb.load(listOf(ch("US: HGTV HD")), emptyMap(), {}, { asked += it.substringAfterLast('/'); page(item(1, it.substringAfterLast('/').let { d -> if (d.endsWith("25")) "2026-12-26 03:30:00" else "2026-12-26 06:00:00" }, 150, "Show")) }, now)
        assertEquals(listOf("2026-12-25", "2026-12-26"), asked)
        assertEquals(2, g.values.single().size)
    }

    @Test fun aSiteThatIsAwayIsNotAskedForEveryStation() = runBlocking {
        val asked = java.util.concurrent.atomic.AtomicInteger()
        val l = GuideWeb.STATIONS.drop(20).map { ch("US: " + it.names[0]) }
        assertTrue(GuideWeb.load(l, emptyMap(), {}, { asked.incrementAndGet(); null }, seven + 400 * 24 * 3600_000L).isEmpty())
        assertTrue("asked ${asked.get()}", asked.get() <= 12)
    }

    private fun withDirectory() { GuideWeb.source = { repoFile("app/src/main/res/raw/tv_stations.txt").readText() } }
    private fun chIn(name: String, group: String) = Channel(name, null, group, "http://h/live/u/p/${++n}.m3u8", null)

    @Test fun everyOtherStationIsKnownByNameOrCallSign() {
        withDirectory()
        fun page(name: String, group: String = "US| ENTERTAINMENT") = GuideWeb.stationOf(chIn(name, group))?.path?.substringAfter('/')
        assertEquals("5643", page("US: SYFY HD"))
        assertEquals("6659", page("US: E! ENTERTAINMENT HD"))
        assertEquals("6659", page("US| E! HD"))
        assertEquals("6220", page("US: WE TV HD"))
        assertEquals("4724", page("TV: CNN ᴿᴬᵂ"))
        assertEquals("6313", page("US: HBO 2 HD", "US| MOVIES"))
        assertEquals("4553", page("US: ABC 7 NEW YORK (WABC) HD", "US| ABC"))
        assertEquals("6738", page("US| FOX 29 WTXF Philadelphia", "US| LOCALS"))
        assertEquals("My Guide's stations stay", "espn-hd/3036", GuideWeb.stationOf(chIn("US: ESPN HD", "US| SPORT"))?.path)
    }

    @Test fun namesakesHaveNoStation() {
        withDirectory()
        for ((name, group) in listOf("UK: SYFY" to "UK| GENERAL", "US: SYFY WEST HD" to "US| ENTERTAINMENT", "TUBI: FOX 5 NY (WNYW)" to "US| TUBI", "24/7: SYFY" to "24/7 CHANNELS",
            "ESPN+ 012: Duke vs UNC" to "US| ESPN+ PPV", "RK: REELZ FAMOUS AND INFAMOUS" to "US| ROKU", "CA: CNN" to "CA| CANADA"))
            assertEquals(name, null, GuideWeb.stationOf(chIn(name, group)))
    }

    @Test fun aRowIsReadOnceAndHandedOver() = runBlocking {
        withDirectory()
        val c = chIn("US: BRAVO HD", "US| ENTERTAINMENT")
        assertEquals(null, GuideWeb.known(c, seven))
        var asked = 0
        val day = page(item(1, "2026-12-25 19:00:00", 600, "Top Chef"))
        repeat(2) { assertEquals("Top Chef", GuideWeb.forChannel(c, { asked++; day }, seven).single().title) }
        assertEquals(1, asked)
        assertEquals("Top Chef", GuideWeb.known(c, seven)?.single()?.title)
        assertEquals(setOf(c.url), GuideWeb.takeFresh().keys)
        assertTrue(GuideWeb.takeFresh().isEmpty())
    }
}
