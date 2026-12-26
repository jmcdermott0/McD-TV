package com.mcd.tv.data

import kotlinx.coroutines.runBlocking
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.util.Base64

/** The guide channel by channel through the relay, when the provider sends this house a web page instead. */
class GuideRelayTest {
    private var acct = 0
    private fun ch(id: Int, tvg: String? = null, name: String = "C$id") = Channel(name, null, "g", "http://h/live/u$acct/p/$id.m3u8", tvg)
    private fun body(title: String) =
        """{"epg_listings":[{"title":"${Base64.getEncoder().encodeToString(title.toByteArray())}","start_timestamp":"1000","stop_timestamp":"2000"}]}"""
    private fun id(url: String) = url.substringAfter("stream_id=").toInt()
    /** A new account each time: answers are remembered per account. */
    private fun account() { acct = (System.nanoTime() % 1_000_000).toInt(); Prefs.m3uUrl = "http://h/get.php?username=u$acct&password=p" }

    @After fun off() { Prefs.m3uUrl = "" }

    @Test fun readsTheProvidersAnswer() {
        val p = GuideRelay.parse(body("Heat at Celtics"))!!.single()
        assertEquals("Heat at Celtics", p.title)
        assertEquals(1_000_000L, p.start)
        assertEquals(2_000_000L, p.end)
        assertNull(GuideRelay.parse("<html>Blocked</html>"))
        assertTrue(GuideRelay.parse("""{"epg_listings":[]}""")!!.isEmpty())
    }

    @Test fun copiesShareAListingAndWestFeedsDoNot() = runBlocking {
        account()
        val all = listOf(ch(1, "espn.us"), ch(2, "ESPN.us"), ch(3, "espn.us", "ESPN West"), ch(4))
        val parts = ArrayList<Int>()
        val g = GuideRelay.load(listOf(all[0], all[3]), all, { parts += it.size }, { u -> if (id(u) == 1) body("Game") else """{"epg_listings":[]}""" })
        assertEquals(setOf(all[0].url, all[1].url), g.keys)
        assertTrue(parts.isNotEmpty())
    }

    @Test fun oneBadChannelDoesNotStopTheRest() = runBlocking {
        account()
        val all = List(40) { ch(it + 1) }
        val g = GuideRelay.load(all, all, {}, { u -> if (id(u) == 1) throw java.io.IOException("reset") else body("S${id(u)}") })
        assertEquals(39, g.size)
    }

    @Test fun aRefusedRelayIsNotAskedForEveryChannel() = runBlocking {
        account()
        val asked = java.util.concurrent.atomic.AtomicInteger()
        val all = List(150) { ch(it + 1) }
        assertTrue(GuideRelay.load(all, all, {}, { asked.incrementAndGet(); null }).isEmpty())
        assertTrue("asked ${asked.get()}", asked.get() <= 17)
    }

    @Test fun anAnswerIsKeptForTwoHours() = runBlocking {
        account()
        val asked = java.util.concurrent.atomic.AtomicInteger()
        var now = 0L
        val all = listOf(ch(1))
        val f = { _: String -> asked.incrementAndGet(); body("X") }
        repeat(3) { GuideRelay.load(all, all, {}, f, { now }) }
        assertEquals(1, asked.get())
        now = 3 * 3600_000L
        GuideRelay.load(all, all, {}, f, { now })
        assertEquals(2, asked.get())
    }

    @Test fun aBlockByTheHomeInternetIsNamed() {
        val att = "<!doctype html><script>var url=\"https://myhomenetwork.att.com\";var reason=[\"phishing\"];</script>url+\"/networkprotected/index.html"
        assertEquals(HomeBlock.ATT, HomeBlock.reason(att))
        assertEquals("", HomeBlock.reason("<html>403 Forbidden</html>"))
        assertEquals("", HomeBlock.reason("""{"user_info":{"auth":1}}"""))
    }

    @Test fun theRelayThatAnsweredLastIsAskedFirstAndNoneIsDropped() {
        Prefs.putJson("iptv_relay_last", Endpoints.IPTV_RELAYS[1])
        assertEquals(Endpoints.IPTV_RELAYS.reversed(), M3u.relays())
        Prefs.putJson("iptv_relay_last", "")
        assertEquals(Endpoints.IPTV_RELAYS, M3u.relays())
    }

    @Test fun anEmptyProviderGuideStopsEarlyAndIsNamed() = runBlocking {
        account()
        val asked = java.util.concurrent.atomic.AtomicInteger()
        val all = List(150) { ch(it + 1, "id$it") }
        assertTrue(GuideRelay.load(all, all, {}, { asked.incrementAndGet(); """{"epg_listings":[]}""" }).isEmpty())
        assertTrue(GuideRelay.providerEmpty && asked.get() <= 17)
        account()
        GuideRelay.load(all.take(1).map { ch(1) }, all, {}, { null })
        assertTrue(!GuideRelay.providerEmpty)
    }
}
