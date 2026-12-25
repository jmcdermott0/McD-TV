package com.mcd.tv.data

import org.junit.Assert.assertEquals
import org.junit.Test
import java.util.zip.GZIPInputStream

/**
 * How many channels of the stand-in playlist (tools/livehome/fixture) land in the two biggest sections:
 * a keyword lost from the section rules moves these counts, and no other test sees it.
 */
class LiveAuditTest {
    @Test
    fun sectionCountsOfTheStandInPlaylist() {
        val text = GZIPInputStream(repoFile("tools/livehome/fixture/playlist.m3u.gz").inputStream()).bufferedReader().readText()
        val sections = LiveOrganizer.build(M3u.parse(text)).sections.associate { it.name to it.count }
        assertEquals(1790, sections[LiveOrganizer.SPORTS])
        assertEquals(2076, sections[LiveOrganizer.ENTERTAINMENT])
    }
}
