package com.mcd.tv.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.util.zip.GZIPInputStream

/** Live TV's All Channels ([LiveDirectory]) on the stand-in playlist (tools/livehome/fixture, 12,520 channels). */
class LiveDirectoryTest {

    private fun ch(name: String, group: String, n: Int) = Channel(name, null, group, "http://127.0.0.1/$n.ts")

    private fun groupsOf(chs: List<Channel>): LiveGroups {
        val country = chs.map { LiveOrganizer.country(it.group, it.name) }
        return LiveHome.groups(chs, { country[it] }, { LiveOrganizer.section(chs[it].group, chs[it].name, country[it]) })
    }

    private val big: List<Channel> by lazy {
        val text = GZIPInputStream(repoFile("tools/livehome/fixture/playlist.m3u.gz").inputStream()).bufferedReader().readText()
        val out = ArrayList<Channel>()
        var name = ""
        var group = ""
        for (l in text.lines()) {
            if (l.startsWith("#EXTINF")) {
                name = l.substringAfterLast(",").trim()
                group = Regex("group-title=\"([^\"]*)\"").find(l)?.groupValues?.get(1) ?: ""
            } else if (l.isNotBlank() && !l.startsWith("#")) out += ch(name, group, out.size)
        }
        out
    }
    private val bigGroups by lazy { groupsOf(big) }

    @Test
    fun categoriesStartWithAllAndEndWithMore() {
        val c = LiveDirectory.categories(bigGroups)
        assertEquals(listOf("all", "local", "sports", "news", "ent", "docs", "movies", "kids", "music", "more"), c)
        assertEquals("Entertainment", LiveDirectory.labelOf("ent"))
    }

    @Test
    fun allHoldsNetworksOnly() {
        val p = LiveDirectory.page(bigGroups, big, LiveDirectory.ALL, { true })
        assertTrue(p.rows.none { it.folder })
        assertTrue(p.tiles.isEmpty())
        assertTrue("${p.rows.size}", p.rows.size in 120..200)
        assertTrue(p.rows.none { it.label.contains("channels") })
        assertEquals(p.rows.map { it.id }.distinct().size, p.rows.size)
    }

    /** Nothing is lost: every channel can be reached from a category. */
    @Test
    fun everyChannelIsReachable() {
        val seen = HashSet<Int>()
        for (c in LiveDirectory.categories(bigGroups).filter { it != LiveDirectory.ALL }) {
            val p = LiveDirectory.page(bigGroups, big, c, { it % 3 == 0 })
            (p.rows + p.tiles.flatMap { it.items }).forEach { e ->
                if (e.folder) LiveDirectory.inside(e, bigGroups, big, { it % 2 == 0 }).let { it.rows + it.tiles.flatMap { t -> t.items } }.forEach { x -> x.feeds.forEach { seen += it } }
                else e.feeds.forEach { seen += it }
            }
        }
        assertEquals(big.size, seen.size)
    }

    @Test
    fun networksWithoutListingsAreTiles() {
        val p = LiveDirectory.page(bigGroups, big, "news", { false })
        assertTrue(p.rows.isEmpty())
        assertEquals(LiveDirectory.NO_LISTINGS, p.tiles.first().title)
    }

    @Test
    fun moreHasShortNamesUnderHeadings() {
        val t = LiveDirectory.page(bigGroups, big, LiveDirectory.MORE, { true }).tiles
        assertEquals(listOf("Events and pay-per-view", "Free streaming channels", "24/7 channels", "Other countries", "Everything else"), t.map { it.title })
        assertTrue(t[1].items.any { it.label == "Pluto TV" && it.folder })
        assertTrue(t[3].items.any { it.label == "Albania" })
    }

    private val small = listOf(
        ch("US| FOX 54 WZDX Huntsville", "US| LOCALS", 0),
        ch("US| FOX 5 New York", "US| LOCALS", 1),
        ch("US| FOX 11 Los Angeles", "US| LOCALS", 2),
        ch("US| AMC FHD", "US| ENTERTAINMENT", 3),
        ch("US| AMC West", "US| ENTERTAINMENT", 4),
        ch("US| AMC HD", "US| ENTERTAINMENT", 5),
        ch("US| HBO Zone FHD", "US| PREMIUM", 6),
        ch("US| HBO Zone HD", "US| PREMIUM", 7),
        ch("US| HBO Comedy HD", "US| PREMIUM", 8),
    )
    private val smallGroups by lazy { groupsOf(small) }

    @Test
    fun otherCitiesAreAFolder() {
        val p = LiveDirectory.page(smallGroups, small, "local", { it == 0 })
        assertEquals(listOf(0), p.rows.single().feeds.toList())
        val f = p.tiles.single().items.single()
        assertEquals("FOX in other cities", f.label)
        assertEquals(setOf(1, 2), f.feeds.toSet())
    }

    @Test
    fun listingsComeFromTheSameFeedOrACopyNeverWest() {
        assertEquals(5, LiveDirectory.page(smallGroups, small, "ent", { it == 5 || it == 4 }).rows.single().listing)
        assertTrue(LiveDirectory.page(smallGroups, small, "ent", { it == 4 }).rows.isEmpty())
        // What plays first does not change with the listings.
        assertEquals(3, LiveDirectory.page(smallGroups, small, "ent", { it == 5 }).rows.single().feeds[0])
    }

    @Test
    fun copiesInAFolderAreOneEntry() {
        val f = LiveDirectory.page(smallGroups, small, "movies", { false }).tiles.single { it.title == LiveDirectory.FOLDERS }.items.single()
        assertEquals("HBO", f.label)
        val inside = LiveDirectory.inside(f, smallGroups, small, { it == 8 })
        assertEquals(listOf("HBO Comedy"), inside.rows.map { it.label })
        val zone = inside.tiles.single().items.single()
        assertEquals("HBO Zone", zone.label)
        assertEquals(listOf(6, 7), zone.feeds.toList())
    }

    /** A network whose listings can be looked up is a guide row at once; real listings on another copy win. */
    @Test
    fun rowsForListingsThatCanBeLookedUp() {
        assertEquals(3, LiveDirectory.page(smallGroups, small, "ent", { false }, { true }).rows.single().listing)
        assertEquals(5, LiveDirectory.page(smallGroups, small, "ent", { it == 5 }, { true }).rows.single().listing)
    }
}
