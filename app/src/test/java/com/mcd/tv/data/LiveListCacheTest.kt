package com.mcd.tv.data

import kotlinx.coroutines.runBlocking
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/** Live TV opens on the list this TV saved, whatever the provider does. */
class LiveListCacheTest {
    private val x = M3u.Xtream("http://127.0.0.1:9", "user1", "secretpass")
    private val list = listOf(
        Channel("US| ESPN HD", "http://logo/espn.png", "US| SPORTS", "http://127.0.0.1:9/live/user1/secretpass/1.m3u8", "espn.us", "US| ESPN HD"),
        Channel("Lights, Camera\tAction", null, "US| MOVIES", "http://127.0.0.1:9/live/user1/secretpass/2.m3u8", null, "Lights, Camera\tAction"),
    )
    private fun text() = LiveListCache.pack(x, list, "VLC/3", 2)!!

    @After fun off() { LiveListCache.file = null }

    @Test fun aSavedListComesBackWhole() {
        val s = LiveListCache.unpack(x, text().trimEnd('\n').lineSequence())!!
        assertEquals(list[0], s.channels[0])
        assertEquals(list[1].url, s.channels[1].url)
        assertEquals("Lights, Camera Action", s.channels[1].name)
        assertEquals("VLC/3", s.userAgent)
        assertEquals(2, s.maxConnections)
    }

    @Test fun theLoginIsNeverInTheFile() {
        val t = LiveListCache.pack(x, list + list[0].copy(logo = "http://h/logo?p=secretpass"), "VLC/3", 1)!!
        assertFalse("secretpass" in t)
        assertFalse("user1" in t)
    }

    @Test fun anotherAccountNeverGetsThisList() {
        assertNull(LiveListCache.unpack(M3u.Xtream(x.base, "user2", x.pass), text().lineSequence()))
        assertNull(LiveListCache.pack(M3u.Xtream(x.base, "user2", x.pass), list, "", 0))
    }

    @Test fun aDamagedFileIsNoList() {
        assertNull(LiveListCache.unpack(x, sequenceOf("")))
        assertNull(LiveListCache.unpack(x, text().dropLast(20).lineSequence()))
        assertNull(LiveListCache.unpack(x, sequenceOf("something else")))
    }

    /** Port 9 refuses every connection: the provider is down, as on December 24. */
    @Test fun liveTvOpensOnTheSavedListWhenTheProviderIsDown() = runBlocking {
        val f = File.createTempFile("live", ".txt").apply { writeText(text().trimEnd('\n')) }
        LiveListCache.file = f
        val url = "http://127.0.0.1:9/get.php?username=user1&password=secretpass&type=m3u_plus"
        val t = System.currentTimeMillis()
        assertEquals(2, M3u.load(url = url).size)
        assertTrue("took ${System.currentTimeMillis() - t} ms", System.currentTimeMillis() - t < 2_000)
        assertEquals("VLC/3", M3u.userAgent)
        assertTrue(M3u.guideUrl.startsWith("http://127.0.0.1:9/xmltv.php?"))
        assertEquals(2, M3u.load(url = url).size) // again, while the refresh behind it is still trying
        assertNotNull(f.readText())
        f.delete()
        Unit
    }
}
