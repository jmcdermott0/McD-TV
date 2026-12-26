package com.mcd.tv.data

import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertSame
import org.junit.Test
import java.io.File

/** A saved guide comes back whole, only for its own playlist, and never holds the login. */
class GuideCacheTest {
    private val x = M3u.Xtream("http://127.0.0.1:9", "user1", "secretpass")
    private val url = "http://127.0.0.1:9/xmltv.php?username=user1&password=secretpass"
    private fun ch(id: Int) = "http://127.0.0.1:9/live/user1/secretpass/$id.m3u8"
    private val game = Programme("Eagles\tat Cowboys", 1000, 2000, "Line one\nline two", sub = "Week 16", categories = listOf("Sports", "Pro | Football"), live = true)
    private val news = Programme("News", 2000, 3000, "", rerun = true)
    private val saved = GuideCache.Saved(mapOf(ch(1) to listOf(game, news), ch(2) to listOf(game)), at = 555, channels = 9, withId = 3, listed = 2)
    private fun text() = StringBuilder().also { GuideCache.pack(x, url, saved, it) }.toString()
    private fun lines(t: String) = t.trimEnd('\n').lineSequence()

    @After fun off() { GuideCache.file = null }

    @Test fun aSavedGuideComesBackWhole() {
        val s = GuideCache.unpack(x, url, 9, lines(text()))!!
        assertEquals(555L, s.at)
        assertEquals(3, s.withId)
        assertEquals(news, s.guide.getValue(ch(1))[1])
        assertEquals(game.copy(title = "Eagles at Cowboys", desc = "Line one line two", categories = listOf("Sports", "Pro / Football")), s.guide.getValue(ch(2))[0])
        assertSame("copies of a channel share a programme", s.guide.getValue(ch(1))[0], s.guide.getValue(ch(2))[0])
    }

    @Test fun theLoginIsNeverInTheFile() {
        assertFalse(text().contains("secretpass"))
        assertFalse(text().contains("user1"))
    }

    @Test fun anotherPlaylistOrACutFileIsNotUsed() {
        assertNull(GuideCache.unpack(x, "$url&x=1", 9, lines(text())))
        assertNull(GuideCache.unpack(x, url, 10, lines(text())))
        for (n in 1 until text().trimEnd('\n').lines().size) assertNull(GuideCache.unpack(x, url, 9, lines(text()).take(n)))
    }

    @Test fun theFileIsReadBack() {
        val f = File.createTempFile("guide", ".gz")
        GuideCache.file = f
        GuideCache.write(x, url, saved)
        assertNotNull(GuideCache.read(x, url, 9))
        f.writeText("not a gzip file")
        assertNull(GuideCache.read(x, url, 9))
        f.delete()
    }
}
