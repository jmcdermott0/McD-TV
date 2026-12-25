package com.mcd.tv.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class M3uTest {

    @Test
    fun parsesAttributesGroupLogoAndName() {
        val text = """
            #EXTM3U
            #EXTINF:-1 tvg-id="espn.us" tvg-name="US| ESPN HD" tvg-logo="http://logo/espn.png" group-title="US| SPORTS",US| ESPN HD
            http://host/live/u/p/1.ts
        """.trimIndent()
        val list = M3u.parse(text)
        assertEquals(1, list.size)
        val c = list[0]
        assertEquals("US| ESPN HD", c.name)
        assertEquals("US| SPORTS", c.group)
        assertEquals("http://logo/espn.png", c.logo)
        assertEquals("http://host/live/u/p/1.ts", c.url)
        assertEquals("espn.us", c.tvgId)
        assertEquals("US| ESPN HD", c.tvgName)
    }

    @Test
    fun headerGuideUrlUsesTheFirstOne() {
        val guides = ArrayList<String>()
        M3u.parseLines(sequenceOf("#EXTM3U url-tvg=\" http://a/guide.xml.gz , http://b/guide.xml\""), onGuideUrl = { guides += it })
        assertEquals(listOf("http://a/guide.xml.gz"), guides)
        guides.clear()
        M3u.parseLines(sequenceOf("#EXTM3U x-tvg-url=\"http://c/epg.xml\""), onGuideUrl = { guides += it })
        assertEquals(listOf("http://c/epg.xml"), guides)
        guides.clear()
        M3u.parseLines(sequenceOf("#EXTM3U"), onGuideUrl = { guides += it })
        assertTrue(guides.isEmpty())
    }

    @Test
    fun missingOrBlankAttributesFallBack() {
        val text = """
            #EXTM3U
            #EXTINF:-1 tvg-logo="" group-title="",CNN
            http://host/2.ts
            #EXTINF:-1 tvg-id="  " tvg-name="Fallback Name",
            http://host/3.ts
            #EXTINF:-1,
            http://host/4.ts
        """.trimIndent()
        val list = M3u.parse(text)
        assertEquals(3, list.size)
        assertEquals("CNN", list[0].name)
        assertEquals("Other", list[0].group)
        assertNull(list[0].logo)
        assertNull(list[1].tvgId)
        assertEquals("Fallback Name", list[1].name)
        assertEquals("Channel", list[2].name)
    }

    @Test
    fun titleIsEverythingAfterTheFirstCommaOutsideQuotes() {
        // Commas inside attribute values and inside the title itself (common in event channel names).
        val text = """
            #EXTINF:-1 tvg-id="nfl3" group-title="Sports, Live",NFL 03: Packers @ Bears, 1:00 PM
            http://host/nfl3.ts
        """.trimIndent()
        val c = M3u.parse(text).single()
        assertEquals("NFL 03: Packers @ Bears, 1:00 PM", c.name)
        assertEquals("Sports, Live", c.group)
    }

    @Test
    fun extinfWithoutCommaDoesNotUseTheRawLineAsName() {
        val text = """
            #EXTINF:-1 tvg-name="UK: Sky Sports Main Event FHD" group-title="UK| SPORTS"
            http://host/sky.ts
            #EXTINF:-1 group-title="UK| SPORTS"
            http://host/nameless.ts
        """.trimIndent()
        val list = M3u.parse(text)
        assertEquals("UK: Sky Sports Main Event FHD", list[0].name)
        assertEquals("Channel", list[1].name)
    }

    @Test
    fun malformedLinesAreSkipped() {
        val text = listOf(
            "#EXTM3U",
            "http://host/orphan.ts", // URL with no #EXTINF before it
            "#EXTINF:-1,Dropped (no URL before the next entry)",
            "#EXTINF:-1 group-title=\"US| NEWS\",ᴿᴬᵂ CNN\r", // Windows line ending
            "#EXTVLCOPT:http-user-agent=VLC",
            "#EXTGRP:News",
            "",
            "   http://host/cnn.ts   ",
            "# just a comment",
            "garbage line after the entry",
        ).joinToString("\n")
        val list = M3u.parse(text)
        assertEquals(1, list.size)
        assertEquals("ᴿᴬᵂ CNN", list[0].name)
        assertEquals("US| NEWS", list[0].group) // #EXTGRP does not override group-title
        assertEquals("http://host/cnn.ts", list[0].url)
    }

    @Test
    fun vodEntriesAreSkipped() {
        val text = """
            #EXTINF:-1 group-title="VOD",Some Movie (2024)
            http://host/movie/u/p/9.mp4
            #EXTINF:-1 group-title="VOD",Some Show S01E01
            http://host/series/u/p/10.mkv
            #EXTINF:-1 group-title="24/7",24/7: Brooklyn Nine Nine
            http://host/live/u/p/11.ts
        """.trimIndent()
        val list = M3u.parse(text)
        assertEquals(listOf("24/7: Brooklyn Nine Nine"), list.map { it.name })
    }

    @Test
    fun parseStatsEmptyBody() {
        var stats: M3u.ParseStats? = null
        val list = M3u.parseLines(emptySequence(), onStats = { stats = it })
        assertTrue(list.isEmpty())
        assertEquals(0, stats!!.entries)
        assertEquals(0, stats!!.vodSkipped)
        assertEquals(0, stats!!.extinf)
        assertEquals(false, stats!!.header)
        assertEquals(0L, stats!!.chars)
    }

    @Test
    fun parseStatsVodOnlyPlaylist() {
        val text = """
            #EXTM3U
            #EXTINF:-1 group-title="VOD",Some Movie (2024)
            http://host/movie/u/p/9.mp4
            #EXTINF:-1 group-title="VOD",Some Show S01E01
            http://host/series/u/p/10.mkv
        """.trimIndent()
        var stats: M3u.ParseStats? = null
        val list = M3u.parseLines(text.lineSequence(), onStats = { stats = it })
        assertTrue(list.isEmpty())
        assertEquals(2, stats!!.entries)
        assertEquals(2, stats!!.vodSkipped)
        assertEquals(2, stats!!.extinf)
        assertEquals(true, stats!!.header)
    }

    @Test
    fun parseStatsHtmlBodyIsNotAPlaylist() {
        val text = "<html><head><title>Blocked</title></head><body>Go away</body></html>"
        var stats: M3u.ParseStats? = null
        val list = M3u.parseLines(text.lineSequence(), onStats = { stats = it })
        assertTrue(list.isEmpty())
        assertEquals(true, stats!!.html)
        assertEquals(false, stats!!.header)
        assertEquals(0, stats!!.entries)
    }

    @Test
    fun parseStatsNormalPlaylist() {
        val text = """
            #EXTM3U url-tvg="http://a/guide.xml"
            #EXTINF:-1,CNN
            http://host/live/u/p/1.ts
            #EXTINF:-1,ESPN
            http://host/live/u/p/2.ts
        """.trimIndent()
        var stats: M3u.ParseStats? = null
        val list = M3u.parseLines(text.lineSequence(), onStats = { stats = it })
        assertEquals(2, list.size)
        assertEquals(2, stats!!.entries)
        assertEquals(0, stats!!.vodSkipped)
        assertEquals(2, stats!!.extinf)
        assertEquals(true, stats!!.header)
        assertEquals(false, stats!!.html)
        assertTrue(stats!!.chars > 0)
    }

    /**
     * A throwaway local playlist server; [respond] maps a request's user agent to a body (null = no body).
     * Raw sockets, not com.sun.net.httpserver: that JDK module is not on the Android unit-test
     * compile classpath, so referencing it fails testReleaseUnitTest compilation in CI.
     */
    private fun withPlaylistServer(respond: (ua: String, hit: Int) -> String?, block: (url: String) -> Unit) {
        val hits = java.util.concurrent.atomic.AtomicInteger(0)
        val server = java.net.ServerSocket(0, 50, java.net.InetAddress.getByName("127.0.0.1"))
        val thread = Thread {
            while (!server.isClosed) {
                val socket = runCatching { server.accept() }.getOrNull() ?: break
                socket.use { s ->
                    val reader = s.getInputStream().bufferedReader()
                    var ua = ""
                    while (true) {
                        val line = reader.readLine() ?: break
                        if (line.isEmpty()) break
                        if (line.startsWith("User-Agent:", ignoreCase = true)) ua = line.substringAfter(":").trim()
                    }
                    val bytes = respond(ua, hits.incrementAndGet())?.toByteArray(Charsets.UTF_8) ?: ByteArray(0)
                    val out = s.getOutputStream()
                    out.write("HTTP/1.1 200 OK\r\nContent-Length: ${bytes.size}\r\nConnection: close\r\n\r\n".toByteArray(Charsets.US_ASCII))
                    out.write(bytes)
                    out.flush()
                }
            }
        }
        thread.isDaemon = true
        thread.start()
        try {
            block("http://127.0.0.1:${server.localPort}/playlist.m3u")
        } finally {
            server.close()
        }
    }

    @Test
    fun loadTriesNextUserAgentAfterAnEmptyBody() {
        // First answer is a 2xx with no body at all (a block/empty page for that user agent);
        // the next user agent gets the real playlist, so Live TV must still load.
        val playlist = "#EXTM3U\n#EXTINF:-1,CNN\nhttp://host/live/u/p/1.ts\n"
        withPlaylistServer({ _, hit -> if (hit == 1) "" else playlist }) { url ->
            Prefs.m3uUrl = url
            val list = kotlinx.coroutines.runBlocking { M3u.load(force = true) }
            assertEquals(listOf("CNN"), list.map { it.name })
        }
    }

    @Test
    fun loadNamesTheEmptyFileReason() {
        withPlaylistServer({ _, _ -> "" }) { url ->
            Prefs.m3uUrl = url
            val e = runCatching { kotlinx.coroutines.runBlocking { M3u.load(force = true) } }.exceptionOrNull()
            assertTrue(e != null && e.message!!.contains("empty file"))
        }
    }

    @Test
    fun loadNamesTheVodOnlyReason() {
        val vodOnly = "#EXTM3U\n#EXTINF:-1,Some Movie (2024)\nhttp://host/movie/u/p/9.mp4\n"
        withPlaylistServer({ _, _ -> vodOnly }) { url ->
            Prefs.m3uUrl = url
            val e = runCatching { kotlinx.coroutines.runBlocking { M3u.load(force = true) } }.exceptionOrNull()
            assertTrue(e != null && e.message!!.contains("movies or series"))
        }
    }

    // ---- Relay fallback: a provider that empties this TV's own requests but answers the relay ----

    /**
     * A fake provider API transport (no network). Sign-in answers [auth]; the channel list answers
     * [streams] (a JSON array text). Every call's action is recorded in [calls] in order.
     */
    private fun fakeApi(auth: Int = 1, streams: String, calls: MutableList<String>): M3u.ApiGet =
        M3u.ApiGet { url, _ ->
            val action = url.substringAfter("action=", "sign-in")
            calls += action
            200 to when (action) {
                "get_live_categories" -> "[]"
                "get_live_streams" -> streams
                else -> """{"user_info":{"auth":$auth,"status":"Active","max_connections":"1"}}"""
            }
        }

    private val oneStream = """[{"stream_id":7,"name":"CNN","category_id":"1"}]"""

    @Test
    fun directEmptyThenRelayFullServesRelayListAndRecordsRelay() {
        val directCalls = ArrayList<String>()
        val relayCalls = ArrayList<String>()
        var servedBy: M3u.Route? = null
        val list = M3u.loadXtreamRoutes(
            M3u.Xtream("http://host:8080", "u", "p"),
            fakeApi(streams = "[]", calls = directCalls),
            fakeApi(streams = oneStream, calls = relayCalls),
            M3u.Route.DIRECT, {}, {}, {}) { servedBy = it }
        assertEquals(listOf("CNN"), list!!.map { it.name })
        // Playback links still point at the provider, never at the relay.
        assertEquals("http://host:8080/live/u/p/7.m3u8", list[0].url)
        assertEquals(M3u.Route.RELAY, servedBy)
        assertTrue(directCalls.isNotEmpty() && relayCalls.isNotEmpty())
    }

    @Test
    fun freshRelayRecordIsTriedFirst() {
        val now = 1_800_000_000_000L
        assertEquals(M3u.Route.RELAY, M3u.preferredRoute(M3u.routeRecord(M3u.Route.RELAY, now - 3600_000L), now))
        val directCalls = ArrayList<String>()
        val relayCalls = ArrayList<String>()
        var servedBy: M3u.Route? = null
        val list = M3u.loadXtreamRoutes(
            M3u.Xtream("http://host:8080", "u", "p"),
            fakeApi(streams = oneStream, calls = directCalls),
            fakeApi(streams = oneStream, calls = relayCalls),
            M3u.preferredRoute(M3u.routeRecord(M3u.Route.RELAY, now - 3600_000L), now),
            {}, {}, {}) { servedBy = it }
        assertEquals(listOf("CNN"), list!!.map { it.name })
        assertEquals(M3u.Route.RELAY, servedBy)
        assertTrue("direct must not be asked when the relay answers first", directCalls.isEmpty())
    }

    @Test
    fun staleRelayRecordTriesDirectFirst() {
        val now = 1_800_000_000_000L
        // Older than the 24 h trust window: direct is tried first again.
        assertEquals(M3u.Route.DIRECT,
            M3u.preferredRoute(M3u.routeRecord(M3u.Route.RELAY, now - 25 * 3600_000L), now))
        assertEquals(M3u.Route.DIRECT, M3u.preferredRoute(M3u.routeRecord(M3u.Route.DIRECT, now), now))
        assertEquals(M3u.Route.DIRECT, M3u.preferredRoute("", now))
        assertEquals(M3u.Route.DIRECT, M3u.preferredRoute("garbage", now))
        val directCalls = ArrayList<String>()
        val relayCalls = ArrayList<String>()
        var servedBy: M3u.Route? = null
        val list = M3u.loadXtreamRoutes(
            M3u.Xtream("http://host:8080", "u", "p"),
            fakeApi(streams = oneStream, calls = directCalls),
            fakeApi(streams = oneStream, calls = relayCalls),
            M3u.preferredRoute(M3u.routeRecord(M3u.Route.RELAY, now - 25 * 3600_000L), now),
            {}, {}, {}) { servedBy = it }
        assertEquals(listOf("CNN"), list!!.map { it.name })
        assertEquals(M3u.Route.DIRECT, servedBy)
        assertTrue("relay must not be asked when direct answers", relayCalls.isEmpty())
    }

    @Test
    fun authErrorOnDirectMakesNoRelayCall() {
        val directCalls = ArrayList<String>()
        val relayCalls = ArrayList<String>()
        val e = runCatching {
            M3u.loadXtreamRoutes(
                M3u.Xtream("http://host:8080", "u", "p"),
                fakeApi(auth = 0, streams = oneStream, calls = directCalls),
                fakeApi(streams = oneStream, calls = relayCalls),
                M3u.Route.DIRECT, {}, {}, {}) {}
        }.exceptionOrNull()
        assertTrue(e != null && e.message!!.contains("rejected the username or password"))
        assertTrue("the relay cannot fix wrong credentials", relayCalls.isEmpty())
    }

    @Test
    fun maxCapStopsParsing() {
        var pulled = 0
        val lines = generateSequence(0) { it + 1 }.flatMap { i ->
            sequenceOf("#EXTINF:-1,Channel $i", "http://host/$i.ts")
        }.onEach { pulled++ }
        val list = M3u.parseLines(lines, max = 3)
        assertEquals(listOf("Channel 0", "Channel 1", "Channel 2"), list.map { it.name })
        // Stops reading right after the cap (an infinite playlist must not hang).
        assertEquals(6, pulled)
    }

    @Test
    fun aFailedRefreshKeepsTheLastGoodList() {
        val playlist = "#EXTM3U\n#EXTINF:-1,CNN\nhttp://host/live/u/p/1.ts\n"
        var up = true
        withPlaylistServer({ _, _ -> if (up) playlist else "" }) { url ->
            Prefs.m3uUrl = url
            assertEquals(1, kotlinx.coroutines.runBlocking { M3u.load(force = true) }.size)
            up = false
            assertEquals(listOf("CNN"), kotlinx.coroutines.runBlocking { M3u.load(force = true) }.map { it.name })
        }
    }
}
