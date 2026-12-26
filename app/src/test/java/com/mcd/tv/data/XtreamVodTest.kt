package com.mcd.tv.data

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import java.io.StringReader

/** IPTV on-demand sources: parsing the provider's library, episode lookup, links and labels. */
class XtreamVodTest {

    private val fixture: JSONObject by lazy {
        val f = listOf(
            File("src/test/resources/xtream-vod-fixture.json"),
            File("app/src/test/resources/xtream-vod-fixture.json"),
        ).first { it.isFile }
        JSONObject(f.readText())
    }

    private fun list(key: String) = fixture.getJSONArray(key).toString()
    private val acct = XtreamVod.Account("http://iptv.example:8080", "u1", "p1")

    private fun movies() = XtreamVod.readList(StringReader(list("get_vod_streams")), "stream_id")
    private fun series() = XtreamVod.readList(StringReader(list("get_series")), "series_id")

    @Test
    fun tmdbIdIsStringOrNumber() {
        assertEquals(398978, XtreamVod.tmdbOf("398978"))
        assertEquals(398978, XtreamVod.tmdbOf(398978))
        assertEquals(398978, XtreamVod.tmdbOf(" 398978 "))
        assertNull(XtreamVod.tmdbOf(""))
        assertNull(XtreamVod.tmdbOf("0"))
        assertNull(XtreamVod.tmdbOf(null))
        assertNull(XtreamVod.tmdbOf("abc"))
    }

    @Test
    fun movieIndexGroupsCopiesByTmdb() {
        val m = movies()
        assertEquals(4, m[398978]!!.size)
        assertEquals(listOf("900001", "900002", "900003", "900004"), m[398978]!!.map { it.id })
        assertEquals("EN - The Irishman (2019)", m[398978]!![0].name)
        assertEquals("mkv", m[1185806]!![0].ext)
        // The Odyssey (2026, tmdb 1368337) is not in this library; titles without an id are dropped.
        assertNull(m[1368337])
        assertFalse(m.values.flatten().any { it.name.contains("Without Id") })
    }

    @Test
    fun seriesIndexKeepsEveryCopy() {
        val s = series()
        assertEquals(listOf("4716", "3147"), s[57532]!!.map { it.id })
    }

    @Test
    fun streamingReaderSkipsNestedValuesAndEscapes() {
        val json = """[{"stream_id":1,"name":"EN - A \"B\" é","tmdb":"5","category_ids":[1,{"x":"]}"}],
            "container_extension":"mp4","info":{"name":"nested"}}, 7, {"stream_id":"2","tmdb":0}]"""
        val m = XtreamVod.readList(StringReader(json), "stream_id")
        assertEquals(1, m.size)
        assertEquals("EN - A \"B\" é", m[5]!![0].name)
        assertEquals("1", m[5]!![0].id)
    }

    @Test
    fun errorReplyGivesEmptyIndex() {
        assertTrue(XtreamVod.readList(StringReader("""{"user_info":{"auth":0}}"""), "stream_id").isEmpty())
        assertTrue(XtreamVod.readList(StringReader(""), "stream_id").isEmpty())
    }

    @Test
    fun indexFileRoundTrips() {
        val idx = XtreamVod.Index(movies(), series())
        val sb = StringBuilder()
        XtreamVod.encode(idx, "k1", 1234L, sb)
        assertFalse(sb.contains("p1"))
        val back = XtreamVod.decode(sb.lineSequence())!!
        assertEquals("k1", back.accountKey)
        assertEquals(1234L, back.savedAt)
        assertEquals(idx.movies[398978], back.index.movies[398978])
        assertEquals(idx.series[57532], back.index.series[57532])
        assertNull(XtreamVod.decode(sequenceOf("garbage")))
    }

    @Test
    fun seriesInfoEpisodes() {
        val eps = XtreamVod.parseSeriesInfo(fixture.getJSONObject("get_series_info_4716").toString())
        assertEquals(4, eps.size)
        val e1 = XtreamVod.findEpisode(eps, 1, 1)!!
        assertEquals("274994", e1.id)
        assertEquals(718, e1.height)
        assertEquals("mp4", e1.ext)
        assertEquals("274996", XtreamVod.findEpisode(eps, 1, 3)!!.id)
        // Season 8 starts at episode 0.
        assertEquals("1246661", XtreamVod.findEpisode(eps, 8, 0)!!.id)
        assertNull(XtreamVod.findEpisode(eps, 2, 1))
    }

    @Test
    fun episodeFoundByTitleWhenNumberIsMissing() {
        val eps = listOf(XtreamVod.Episode("77", 3, -1, "EN - Show - S03E05", "mkv", null))
        assertEquals("77", XtreamVod.findEpisode(eps, 3, 5)!!.id)
        assertNull(XtreamVod.findEpisode(eps, 3, 6))
    }

    @Test
    fun accountFromPlaylistLink() {
        val a = XtreamVod.Account.of("http://iptv.example:8080/get.php?username=u%401&password=p1&type=m3u_plus&output=ts")!!
        assertEquals("http://iptv.example:8080", a.base)
        assertEquals("u@1", a.user)
        assertEquals("http://iptv.example:8080/player_api.php?username=u%401&password=p1&action=get_vod_streams", a.api("get_vod_streams"))
        assertNull(XtreamVod.Account.of("http://iptv.example/playlist.m3u"))
        assertNull(XtreamVod.Account.of("http://iptv.example/get.php?username=u1"))
        assertFalse(a.toString().contains("p1"))
        assertFalse(a.key.contains("p1"))
    }

    @Test
    fun linksFollowTheXtreamPattern() {
        val item = movies()[398978]!![0]
        assertEquals("http://iptv.example:8080/movie/u1/p1/900001.mp4", acct.movieUrl(item))
        val ep = XtreamVod.Episode("274994", 1, 1, "EN - PAW Patrol - S01E01", "mp4", 718)
        assertEquals("http://iptv.example:8080/series/u1/p1/274994.mp4", acct.episodeUrl(ep))
    }

    @Test
    fun labelsComeFromPrefixHeightAndType() {
        assertEquals(listOf("EN", "MP4"), XtreamVod.tags("EN - The Irishman (2019)", "mp4", null))
        assertEquals(listOf("4K", "NF", "MKV"), XtreamVod.tags("4K-NF - The Irishman (2019)", "mkv", null))
        assertEquals(listOf("EN", "720p", "MP4"), XtreamVod.tags("EN - PAW Patrol - S01E01", "mp4", 718))
        assertEquals(listOf("SD"), XtreamVod.tags("Some Title", "ts", 480))
        assertEquals("The Irishman (2019)", XtreamVod.displayTitle("TOP - The Irishman (2019)"))
        assertEquals("Star Wars - A New Hope", XtreamVod.displayTitle("Star Wars - A New Hope"))
    }

    @Test
    fun movieSourcesAreDirectLinksWithoutRealDebrid() {
        val srcs = XtreamVod.movieSources(acct, movies()[398978]!!, "IPTVSmartersPro")
        assertEquals(4, srcs.size)
        srcs.forEach {
            assertEquals(XtreamVod.ADDON, it.addon)
            assertNull(it.infoHash)
            assertNotNull(it.url)
            assertTrue(XtreamVod.isIptv(it))
            assertEquals("IPTVSmartersPro", it.headers["User-Agent"])
        }
        assertEquals("IPTV 4K NF MKV", srcs[3].name)
        assertEquals("4K", srcs[3].quality)
        assertEquals("The Irishman (2019)", srcs[0].title)
    }

    @Test
    fun episodeSourceCarriesSeasonAndEpisode() {
        val ep = XtreamVod.Episode("274994", 1, 1, "EN - PAW Patrol - S01E01", "mp4", 718)
        val s = XtreamVod.episodeSource(acct, ep, null)
        assertEquals(1, s.season)
        assertEquals(1, s.episode)
        assertEquals("720p", s.quality)
        assertTrue(s.headers.isEmpty())
    }

    // ---- Relay fallback (issue #62): the provider empties this house's own requests, answers the relay ----

    /**
     * A fake provider API transport (no network). Sign-in answers [auth]; the lists answer [movies] and
     * [series]; every call's action is recorded in [calls] in order.
     */
    private fun fakeApi(auth: Int = 1, movies: String = "[]", series: String = "[]",
                        calls: MutableList<String>): XtreamVod.Transport =
        XtreamVod.Transport { url, _ ->
            val action = url.substringAfter("action=", "sign-in").substringBefore("&")
            calls += action
            XtreamVod.Reply(200, StringReader(when (action) {
                "sign-in" -> """{"user_info":{"auth":$auth,"status":"Active"}}"""
                "get_vod_streams" -> movies
                "get_series" -> series
                else -> "{}"
            }))
        }

    @Test
    fun vodDirectEmptyThenRelayFullServesRelayIndex() {
        val directCalls = ArrayList<String>()
        val relayCalls = ArrayList<String>()
        var route: M3u.Route? = null
        var diag = ""
        val got = XtreamVod.downloadIndex(acct,
            fakeApi(calls = directCalls),
            fakeApi(movies = list("get_vod_streams"), series = list("get_series"), calls = relayCalls),
            M3u.Route.DIRECT, listOf("IPTVSmartersPro"),
            onDiag = { diag = it }, onRoute = { route = it })
        assertNotNull(got)
        assertEquals(4, got!!.index.movies[398978]!!.size)
        assertEquals(listOf("4716", "3147"), got.index.series[57532]!!.map { it.id })
        assertEquals(M3u.Route.RELAY, route)
        // Playback links stay direct on the provider host, never through the relay.
        assertEquals("http://iptv.example:8080/movie/u1/p1/900001.mp4",
            acct.movieUrl(got.index.movies[398978]!![0]))
        // One relay call per action (the relay loops its own user agents server-side).
        assertEquals(listOf("sign-in", "get_vod_streams", "get_series"), relayCalls)
        assertEquals("", diag)
    }

    @Test
    fun vodFreshRelayRouteIsTriedFirst() {
        val directCalls = ArrayList<String>()
        val relayCalls = ArrayList<String>()
        val got = XtreamVod.downloadIndex(acct,
            fakeApi(movies = list("get_vod_streams"), calls = directCalls),
            fakeApi(movies = list("get_vod_streams"), calls = relayCalls),
            M3u.Route.RELAY, listOf("IPTVSmartersPro"),
            onDiag = {}, onRoute = {})
        assertNotNull(got)
        assertTrue(directCalls.isEmpty())
        assertTrue(relayCalls.isNotEmpty())
    }

    @Test
    fun vodAuthErrorOnDirectMakesNoRelayCall() {
        val relayCalls = ArrayList<String>()
        val e = runCatching {
            XtreamVod.downloadIndex(acct,
                fakeApi(auth = 0, calls = ArrayList()),
                fakeApi(movies = list("get_vod_streams"), calls = relayCalls),
                M3u.Route.DIRECT, listOf("IPTVSmartersPro"),
                onDiag = {}, onRoute = {})
        }.exceptionOrNull()
        assertTrue(e is XtreamVod.AuthRejected)
        assertTrue(relayCalls.isEmpty())
    }

    @Test
    fun vodBothRoutesEmptyNamesTheReason() {
        var diag = ""
        val got = XtreamVod.downloadIndex(acct,
            fakeApi(calls = ArrayList()), fakeApi(calls = ArrayList()),
            M3u.Route.DIRECT, listOf("IPTVSmartersPro"),
            onDiag = { diag = it }, onRoute = {})
        assertNull(got)
        assertTrue(diag.contains("empty on-demand lists"))
        assertFalse(diag.contains("p1"))
    }

    // Ranking (StreamInfo.playOrder, IPTV first) has no test: it reads Prefs, which plain JVM tests don't have.
    @Test
    fun iptvSourcesAreFlaggedAndNotCam() {
        val rd = StreamSource("Torrentio", "RD+ 2160p", "The.Irishman.2019.2160p.REMUX.mkv", null, "abc", 0, "4K", "60 GB", 60.0, true)
        val iptv = XtreamVod.movieSources(acct, movies()[398978]!!, null)
        assertFalse(XtreamVod.isIptv(rd))
        assertTrue(iptv.all { XtreamVod.isIptv(it) })
        assertTrue(iptv.none { StreamInfo.parse(it).cam })
        assertEquals("4K", StreamInfo.parse(iptv[3]).resolution)
    }

    @Test(timeout = 5_000)
    fun aStrayBraceInTheListDoesNotHang() {
        val got = ArrayList<String?>()
        JsonScan(StringReader("""[{"name":"A"}},{"name":"B"}]""")).eachObject(setOf("name")) { got += it["name"] }
        assertEquals(listOf<String?>("A", "B"), got)
    }

    /** Movies answer and the series list fails (null = refused). */
    private fun moviesOnlyApi(calls: MutableList<String>) = XtreamVod.Transport { url, _ ->
        val action = url.substringAfter("action=", "sign-in")
        calls += action
        when (action) {
            "get_vod_streams" -> XtreamVod.Reply(200, StringReader(list("get_vod_streams")))
            "get_series" -> XtreamVod.Reply(502, null)
            else -> XtreamVod.Reply(200, StringReader("""{"user_info":{"auth":1,"status":"Active"}}"""))
        }
    }

    @Test
    fun aFailedSeriesListTriesTheOtherRouteAndIsNeverSavedAsNoSeries() {
        val relayCalls = ArrayList<String>()
        val whole = XtreamVod.downloadIndex(acct, moviesOnlyApi(ArrayList()),
            fakeApi(movies = list("get_vod_streams"), series = list("get_series"), calls = relayCalls),
            M3u.Route.DIRECT, listOf("IPTVSmartersPro"), onDiag = {}, onRoute = {})!!
        assertFalse(whole.seriesMissing)
        assertTrue(whole.index.series.isNotEmpty())
        val part = XtreamVod.downloadIndex(acct, moviesOnlyApi(ArrayList()), moviesOnlyApi(ArrayList()),
            M3u.Route.DIRECT, listOf("IPTVSmartersPro"), onDiag = {}, onRoute = {})!!
        assertTrue(part.seriesMissing)
        assertTrue(part.index.movies.isNotEmpty())
    }

    @Test
    fun aConnectionDroppedDuringSignInTriesTheOtherRoute() {
        val broken = XtreamVod.Transport { _, _ ->
            XtreamVod.Reply(200, object : java.io.Reader() {
                override fun read(b: CharArray, off: Int, len: Int): Int = throw java.io.IOException("reset")
                override fun close() {}
            })
        }
        val got = XtreamVod.downloadIndex(acct, broken,
            fakeApi(movies = list("get_vod_streams"), series = list("get_series"), calls = ArrayList()),
            M3u.Route.DIRECT, listOf("IPTVSmartersPro"), onDiag = {}, onRoute = {})
        assertNotNull(got)
    }
}
