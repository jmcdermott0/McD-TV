package com.mcd.tv.data

import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import java.net.HttpURLConnection
import java.net.URL
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone

/**
 * TV listings for the best known US networks and the Huntsville stations, read by the TV itself (December 25, 2026).
 * The provider answers every guide request with an empty list, so this fills the channels that no other source has:
 * after the provider, the relay and [GuideExtra], only for channels that still have nothing. The source is the one J
 * chose for the house guide (tools/house-guide): tvpassport.com, one page per station and day. The listings stay on
 * the TV: they are never sent to a relay or published.
 *
 * Two ways in (January 2, 2027): [STATIONS], the networks of My Guide and What's On, are read ahead by [load]. Every
 * other known station ([directory], about 270 networks and 1,400 local stations) is read by [forChannel] when its row
 * comes on screen, so a long list costs nothing until somebody looks at it. The switch "Guide for free channels" is about Roku and Plex only.
 */
internal object GuideWeb {
    const val HOST = "tvpassport.com"
    private const val BASE = "https://www.tvpassport.com/tv-listings/stations/"
    private const val FRESH_MS = 4 * 3600_000L
    private const val RETRY_MS = 15 * 60_000L
    private const val AHEAD_MS = 6 * 3600_000L
    private const val SOON_MS = 3 * 3600_000L
    private const val AT_ONCE = 2
    private const val PART = 6

    class Station(val path: String, val names: List<String>)

    /** The page of each station and its names in a playlist (compared like [GuideExtra] does, without tags and "HD"). */
    val STATIONS: List<Station> = """
fox541-huntsville-al-hd/6726|FOX 54 (WZDX) HUNTSVILLE
nbc-waff-hunstville-al-hd/6724|NBC 48 (WAFF) HUNTSVILLE
cbs-whnt-huntsville-al-hd/6719|CBS 19 (WHNT) HUNTSVILLE
abc-waay-huntsville-al-hd/5758|ABC 31 HUNTSVILLE AL (WAAY)
espn-hd/3036|ESPN
espn2-hd/3379|ESPN 2
espn-u-hd/6245|ESPN U
espn-news-hd/6246|ESPN NEWS|ESPNEWS
sec-network-hd/13712|SEC NETWORK
acc-network-hd/33965|ACC NETWORK
big-ten-network-hd/4500|BIG TEN NETWORK|BTN
fox-sports-1-hd/11137|FOX SPORTS 1|FS1
fox-sports-2-hd/10263|FOX SPORTS 2|FS2
nfl-network-hd/3601|NFL NETWORK
nfl-redzone-hd/7536|NFL REDZONE
mlb-network-hd/6218|MLB NETWORK
nhl-network-usa-hd/14157|NHL NETWORK
nba-tv-usa-hd/5645|NBA TV
tnt-hd-east-feed/3037|TNT
cbs-sports-network-usa-hd/6985|CBS SPORTS NETWORK
nbc-sports-philadelphia-hd/6413|NBC SPORTS PHILADELPHIA|NBC SPORTS PHILADELFIA
reelzchannel-hd/8836|REELZ|REELZ FAMUS
law-crime-network/32823|LAW & CRIME
oxygen-true-crime-hd-eastern/6846|OXYGEN|OXYGEN TRUE CRIME
court-tv-network-hd/33651|COURT TV
hbo-hd-eastern-feed/627|HBO
cinemax-eastern-hd/3567|CINEMAX
paramount-with-showtime-eastern-feed/665|SHOWTIME
starz-hd-eastern/3388|STARZ
amc-eastern-feed-hd/6219|AMC
discovery-channel-us-eastern-feed/649|DISCOVERY
history-channel-us-hd-east/4660|HISTORY
ae-us-hd-eastern-feed/17034|A&E
fx-networks-east-coast-hd/6111|FX
usa-network-hd-east/5490|USA NETWORK
comedy-central-hd-eastern-feed/6957|COMEDY CENTRAL
food-network-usa-hd-eastern-feed/3438|FOOD NETWORK
hgtv-usa-hd-eastern/3690|HGTV
smithsonian-channel-usa-hd/6237|SMITHSONIAN CHANNEL
tbs-east-hd/6090|TBS
investigation-discovery-usa-hd-eastern/6997|INVESTIGATION DISCOVERY
turner-classic-movies-usa-hd/7049|TCM
national-geographic-us-hd-eastern/4436|NATIONAL GEOGRAPHIC
paramount-network-usa-hd-eastern-feed/6334|PARAMOUNT NETWORK
""".trim().lines().map { l -> l.split('|').let { Station(it[0], it.drop(1)) } }

    /** "CA: HISTORY" and "UK: TNT" are other channels with the same name. US, TV and RK (Roku) are lineups here. */
    private val TAG = Regex("^\\s*([A-Z]{2,3})\\s*[|:]")
    private val HERE = setOf("US", "USA", "TV", "RK")
    private fun foreign(name: String) = TAG.find(name)?.groupValues?.get(1)?.let { it !in HERE } ?: false

    /** Two letters are enough here (FX): the names are a short fixed list. */
    private fun keys(name: String): List<String> = GuideExtra.playlistKeys(name).ifEmpty {
        listOf(SHORT.replace(name.substringAfter(':'), "").lowercase(Locale.ROOT)).filter { it == "fx" }
    }
    private val SHORT = Regex("(?i)\\b(?:hd|fhd|4k|raw)\\b|[^A-Za-z0-9]")

    // ---------------------------------------------------------------- every other station, when its row is on screen

    private class Directory(val byName: Map<String, Station>, val byCall: Map<String, Station>)

    /** The text of res/raw/tv_stations.txt (tools/epg/make_stations.py). Set once at start, read on first use. */
    @Volatile var source: (() -> String)? = null
    private val directory: Directory by lazy {
        val names = HashMap<String, Station>()
        val calls = HashMap<String, Station>()
        for (s in STATIONS) for (n in s.names) for (k in keys(n)) names.putIfAbsent(k, s)
        for (line in source?.invoke().orEmpty().lineSequence()) {
            val p = line.trim().split('|')
            if (p.size < 2) continue
            val s = Station(p[0], p.drop(1))
            for (n in s.names) if (n.startsWith("#")) calls[n.drop(1)] = s else for (k in nameKeys(n)) names.putIfAbsent(k, s)
        }
        Directory(names, calls)
    }

    /** Short names ("E!", "WE", "USA") are safe here only as the whole name. */
    private fun nameKeys(name: String): List<String> = GuideExtra.playlistKeys(name).ifEmpty {
        listOf(SHORT.replace(name.substringAfter(':').substringAfter('|'), "").lowercase(Locale.ROOT)).filter { it.length in 1..3 }
    }

    private val CALL = Regex("\\(([KW][A-Z]{2,3})(?:-[A-Z0-9]+)?\\)|(?:^|[^A-Z0-9])([KW][A-Z]{3})(?:-?(?:TV|DT))?(?![A-Z0-9])")
    /** A free service carries a city's news stream under the station's name, not its programmes. Folders of events and loops have none. */
    private val NOT_A_STATION = Regex("(?i)TUBI|PLUTO|SAMSUNG|XUMO|ROKU|RK:|PLEX|FREEVEE|VIZIO|LG CHANNELS|STIRR|DISTRO|24/7|PPV|REPLAY|EVENT")

    /** The station whose listings [ch] has, or null. */
    fun stationOf(ch: Channel): Station? = stationOf.getOrPut(ch.name + "|" + ch.group) { arrayOf(find(ch)) }[0]
    private val stationOf = java.util.concurrent.ConcurrentHashMap<String, Array<Station?>>()

    private fun find(ch: Channel): Station? {
        if (foreign(ch.name) || NOT_A_STATION.containsMatchIn(ch.name) || NOT_A_STATION.containsMatchIn(ch.group)) return null
        if (LiveOrganizer.country(ch.group, ch.name).let { it != "US" && it != LiveOrganizer.UNKNOWN_COUNTRY }) return null
        if (LiveHome.isWest(ch.name)) return null // three hours behind
        nameKeys(ch.name).firstNotNullOfOrNull { directory.byName[it] }?.let { return it }
        return CALL.findAll(ch.name).firstNotNullOfOrNull { m -> directory.byCall[m.groupValues[1].ifEmpty { m.groupValues[2] }] }
    }

    /** What was read for [ch] and is still fresh: null = not asked yet, empty = the site has nothing. */
    fun known(ch: Channel, now: Long = System.currentTimeMillis()): List<Programme>? =
        stationOf(ch)?.let { s -> got[s.path]?.takeIf { now - it.at < if (it.list.isEmpty()) RETRY_MS else FRESH_MS }?.list }

    private val few = kotlinx.coroutines.sync.Semaphore(3)

    /** Reads [ch]'s listings now, three stations at a time. Cancelled while it waits when its row leaves the screen. */
    suspend fun forChannel(ch: Channel, fetch: (String) -> String? = ::page, now: Long = System.currentTimeMillis()): List<Programme> {
        val s = stationOf(ch) ?: return emptyList()
        few.acquire()
        try {
            val list = kotlinx.coroutines.withContext(Dispatchers.IO) {
                try { station(s, now, fetch) } catch (e: CancellationException) { throw e } catch (_: Exception) { emptyList<Programme>().also { got[s.path] = Got(now, it) } }
            }
            if (list.isNotEmpty()) fresh[Epg.keyOf(ch)] = list
            return list
        } finally { few.release() }
    }

    /** Read since the last call, by channel key: Live TV adds these to its guide every few seconds, not row by row. */
    fun takeFresh(): Map<String, List<Programme>> {
        val out = HashMap<String, List<Programme>>()
        for (k in fresh.keys) fresh.remove(k)?.let { out[k] = it }
        return out
    }
    private val fresh = java.util.concurrent.ConcurrentHashMap<String, List<Programme>>()

    /** Station -> the keys ([Epg.keyOf]) of the channels in [channels] that show it and have nothing, or only the next few hours, in [have]. */
    fun missing(channels: List<Channel>, have: Map<String, List<Programme>>, now: Long): Map<Station, List<String>> {
        val byName = HashMap<String, Station>()
        for (s in STATIONS) for (n in s.names) for (k in keys(n)) byName.putIfAbsent(k, s)
        val out = LinkedHashMap<Station, MutableList<String>>()
        for (ch in channels) {
            if (foreign(ch.name)) continue
            val s = keys(ch.name).firstNotNullOfOrNull { byName[it] } ?: continue
            val k = Epg.keyOf(ch)
            if (have[k]?.any { it.end > now + SOON_MS } == true) continue
            out.getOrPut(s) { ArrayList() }.let { if (k !in it) it += k }
        }
        return STATIONS.filter { it in out }.associateWith { out.getValue(it) }
    }

    private fun attr(item: String, name: String): String {
        val from = item.indexOf("data-$name=\"").takeIf { it >= 0 }?.plus(name.length + 7) ?: return ""
        val to = item.indexOf('"', from).takeIf { it >= 0 } ?: return ""
        return GuideExtra.unescape(item.substring(from, to)).trim()
    }

    private val ZONE = Regex("<option value=\"([^\"]+)\" selected")

    /** The shows on one page, sorted. Times are in the zone that the page says it is in. */
    fun parse(html: String): List<Programme> {
        val at = html.indexOf("timezone_selector")
        val zone = (if (at < 0) null else ZONE.find(html, at)?.groupValues?.get(1)) ?: "America/New_York"
        val clock = SimpleDateFormat("yyyy-MM-dd HH:mm:ss", Locale.US).apply { timeZone = TimeZone.getTimeZone(zone) }
        return html.split("id=\"itemheader").drop(1).mapNotNull { item ->
            val start = runCatching { clock.parse(attr(item, "st"))?.time }.getOrNull() ?: return@mapNotNull null
            val minutes = attr(item, "duration").toIntOrNull()?.takeIf { it in 1..1440 } ?: return@mapNotNull null
            val show = attr(item, "showName")
            val part = attr(item, "episodeTitle")
            val game = attr(item, "team1").isNotEmpty() && attr(item, "team2").isNotEmpty() && part.isNotEmpty()
            val title = when {
                show == "Movie" && part.isNotEmpty() -> part
                game -> "$show: $part"
                else -> show
            }
            if (title.isEmpty()) return@mapNotNull null
            Programme(
                title, start, start + minutes * 60_000L, attr(item, "description").take(160),
                sub = if (title == show) part else "",
                categories = attr(item, "showType").split(", ").filter { it.isNotEmpty() },
                live = attr(item, "live") == "1", rerun = attr(item, "repeat") == "1",
            )
        }.sortedBy { it.start }.distinctBy { it.start }
    }

    private class Got(val at: Long, val list: List<Programme>)
    private val got = java.util.concurrent.ConcurrentHashMap<String, Got>()

    /** A station's day starts at 6 AM Central, so before that the page to ask for is yesterday's. */
    fun dayOf(now: Long): String = SimpleDateFormat("yyyy-MM-dd", Locale.US).apply { timeZone = TimeZone.getTimeZone("America/Chicago") }.format(Date(now - 6 * 3600_000L))

    private fun station(s: Station, now: Long, fetch: (String) -> String?): List<Programme> {
        got[s.path]?.let { g -> if (now - g.at < if (g.list.isEmpty()) RETRY_MS else FRESH_MS) return g.list }
        val read = { day: String -> fetch(s.path + "/" + day)?.let(::parse).orEmpty() }
        var list = read(dayOf(now))
        if (list.isEmpty() || list.last().end < now + AHEAD_MS) list = (list + read(dayOf(now + 24 * 3600_000L))).sortedBy { it.start }.distinctBy { it.start }
        list = list.filter { it.end > now }
        got[s.path] = Got(now, list)
        return list
    }

    /** [guide] with the rows of [web] in it: these replace what little a channel had. */
    fun over(guide: Map<String, List<Programme>>, web: Map<String, List<Programme>>): Map<String, List<Programme>> = if (web.isEmpty()) guide else HashMap(guide).apply { putAll(web) }

    /** Listings for the channels of [channels] that have none in [have]. [onPart] hears what was read so far. */
    suspend fun load(
        channels: List<Channel>, have: Map<String, List<Programme>>, onPart: (Map<String, List<Programme>>) -> Unit,
        fetch: (String) -> String? = ::page, now: Long = System.currentTimeMillis(),
    ): Map<String, List<Programme>> = coroutineScope {
        val want = async(Dispatchers.Default) { missing(channels, have, now) }.await()
        val out = HashMap<String, List<Programme>>()
        if (want.isEmpty()) return@coroutineScope out
        val t0 = System.currentTimeMillis()
        var error = ""
        for (part in want.keys.chunked(PART)) {
            val lists = part.chunked(AT_ONCE).flatMap { few ->
                few.map { s ->
                    async(Dispatchers.IO) {
                        s to try { station(s, now, fetch) } catch (e: CancellationException) { throw e } catch (e: Exception) { error = GuideTry.words(e); emptyList() }
                    }
                }.awaitAll()
            }
            for ((s, list) in lists) if (list.isNotEmpty()) for (k in want.getValue(s)) out[k] = list
            if (out.isEmpty()) break // no answer for the first stations: the site is away
            onPart(HashMap(out))
        }
        GuideDiag.web(GuideTry(t0, System.currentTimeMillis() - t0, "Listings/$HOST", http = if (out.isEmpty()) 0 else 200,
            programmes = out.values.sumOf { it.size }, channels = out.size, error = if (out.isEmpty()) error.ifEmpty { "no listings came back" } else ""))
        out
    }

    /** One page. The site moves a station's address now and then and forgets the day while doing so: ask again there. */
    private fun page(path: String): String? {
        var at = path
        for (hop in 0..1) {
            val c = URL(BASE + at).openConnection() as HttpURLConnection
            try {
                c.connectTimeout = 15_000
                c.readTimeout = 30_000
                c.setRequestProperty("User-Agent", "Mozilla/5.0 (Linux; Android) Jarvis")
                if (c.responseCode !in 200..299) return null
                val moved = c.url.path.substringAfter("/stations/", "").split('/')
                val day = at.substringAfterLast('/')
                if (moved.size >= 2 && moved.last() != day) {
                    if (hop == 1) return null // another day's page is worse than none
                    at = moved.take(2).joinToString("/") + "/" + day
                    continue
                }
                return c.inputStream.bufferedReader().use { it.readText() }
            } finally {
                c.disconnect()
            }
        }
        return null
    }
}
