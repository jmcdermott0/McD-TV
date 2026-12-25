package com.mcd.tv.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class KidsRuleTest {
    @Test
    fun onlyGAndPgMoviesPass() {
        assertTrue(KidsRule.movieOk(listOf("G")))
        assertTrue(KidsRule.movieOk(listOf("", "PG", "NR")))
        for (r in listOf("PG-13", "R", "NC-17")) assertFalse(r, KidsRule.movieOk(listOf(r)))
        assertFalse("one release rated R", KidsRule.movieOk(listOf("PG", "R")))
    }

    @Test
    fun aMovieWithoutARatingIsBlocked() {
        assertFalse(KidsRule.movieOk(emptyList()))
        assertFalse(KidsRule.movieOk(listOf("", "NR")))
    }

    @Test
    fun onlyKidsShowsPass() {
        assertTrue(KidsRule.showOk(listOf(16, 10762)))
        assertFalse("adult animation", KidsRule.showOk(listOf(16, 35)))
        assertFalse(KidsRule.showOk(emptyList()))
    }

    @Test
    fun movieRequestsAskForGAndPgOnly() {
        val p = KidsRule.discoverParams("movie", mapOf("with_genres" to "35", "certification" to "G|PG|PG-13|R", "certification.lte" to "PG"))
        assertEquals("G|PG", p["certification"])
        assertEquals("US", p["certification_country"])
        assertFalse("lte lets unrated movies in", "certification.lte" in p)
        assertEquals("35", p["with_genres"])
    }

    @Test
    fun showRequestsAlwaysNeedTheKidsGenre() {
        fun g(v: String?) = KidsRule.discoverParams("tv", if (v == null) emptyMap() else mapOf("with_genres" to v))["with_genres"]
        assertEquals("10762", g(null))
        assertEquals("10762", g("10762"))
        assertEquals("16,10762", g("16"))
        assertEquals("10762", g("80|53"))
    }

    @Test
    fun kidsGetNoCollectionsOrWebsitesTile() {
        val k = BrowseHubs.hubs(kids = true, holiday = true, trueCrime = true).map { it.kind }
        assertFalse(HubKind.COLLECTIONS in k)
        assertFalse(HubKind.WEBSITES in k)
        val all = BrowseHubs.hubs(kids = false, holiday = true, trueCrime = true).map { it.kind }
        assertTrue(HubKind.COLLECTIONS in all && HubKind.WEBSITES in all)
    }

    @Test
    fun kidsLiveTvHoldsKidsChannelsOnly() {
        fun ch(name: String, group: String, n: Int) = Channel(name = name, url = "http://h/live/u/p/$n.ts", group = group, logo = null)
        val list = listOf(ch("US: Nick Jr", "US Kids", 1), ch("US: HBO", "US Movies", 2), ch("US: FOX News", "US News", 3), ch("US: Disney Junior", "US Kids", 4))
        val index = LiveOrganizer.build(list)
        val kids = LiveOrganizer.kidsOnly(index)
        assertEquals(listOf("US: Nick Jr", "US: Disney Junior"), kids.channels.map { it.name })
        assertEquals(4, index.channels.size)
    }
}
