package com.mcd.tv.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/** Which feed of a network ranks best, what a feed is called, and the leagues Live Games hides. */
class LiveNetworksTest {

    @Test
    fun feedScoreRanksQualityAndPenalizesBackupsWestAndTimeshift() {
        val us = "US"
        val fhd = LiveOrganizer.feedScore("US| AMC FHD", "US| ENTERTAINMENT", us)
        val hd = LiveOrganizer.feedScore("US| AMC HD", "US| ENTERTAINMENT", us)
        val plain = LiveOrganizer.feedScore("AMC", "ENTERTAINMENT", LiveOrganizer.UNKNOWN_COUNTRY)
        val sd = LiveOrganizer.feedScore("US| AMC SD", "US| ENTERTAINMENT", us)
        assertTrue(LiveOrganizer.feedScore("US| AMC 4K", "", us) > fhd)
        assertTrue(fhd > hd)
        assertTrue(hd > plain)
        assertTrue(plain > sd - 10)
        assertTrue(LiveOrganizer.feedScore("US| AMC HD", "", us) > LiveOrganizer.feedScore("US| AMC West HD", "", us))
        assertTrue(LiveOrganizer.feedScore("US| AMC HD", "", us) > LiveOrganizer.feedScore("US| AMC HD (backup)", "", us))
        assertTrue(LiveOrganizer.feedScore("AMC", "", us) > LiveOrganizer.feedScore("AMC +1", "", us))
        // A RAW 60 fps feed beats a plain HD one of the same height.
        assertTrue(LiveOrganizer.feedScore("AT&T: AMC HD RAW 60fps", "", us) > hd)
    }

    @Test
    fun feedLabelDropsTheProvider() {
        assertEquals("AMC FHD", LiveOrganizer.feedLabel("US| AMC FHD"))
        assertEquals("AMC West", LiveOrganizer.feedLabel("AT&T: AMC West"))
    }

    @Test
    fun liveGamesHidesWnbaAndSoccerUntilAProfileChangesIt() {
        assertEquals(setOf(League.WNBA, League.MLS, League.EPL), League.hiddenFrom(null))
        assertEquals(emptySet<League>(), League.hiddenFrom(emptyList()))
        assertEquals(setOf(League.MLS), League.hiddenFrom(listOf("MLS", "XFL")))
    }
}
