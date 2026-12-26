package com.mcd.tv.data

import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.withLock
import org.json.JSONObject

// ======================= Live TV: M3U playlists you supply =======================

/** tvgId / tvgName come from the playlist's tvg-id and tvg-name attributes and link the channel to the program guide. */
data class Channel(
    val name: String,
    val logo: String?,
    val group: String,
    val url: String,
    val tvgId: String? = null,
    val tvgName: String? = null,
)

object M3u {
    private val attr = Regex("([a-zA-Z-]+)=\"([^\"]*)\"")

    /**
     * The channel title of an #EXTINF line: everything after the first comma outside a quoted attribute, so
     * group-title="Sports, Live" and titles with commas ("Packers @ Bears, 1:00 PM") stay whole.
     * "" when the line has no title comma (the caller then falls back to tvg-name).
     */
    private fun titleOf(line: String): String {
        var quoted = false
        for (i in line.indices) {
            val c = line[i]
            if (c == '"') quoted = !quoted else if (c == ',' && !quoted) return line.substring(i + 1)
        }
        // Unbalanced quotes: fall back to the last comma.
        return if (quoted) line.substringAfterLast(",", "") else ""
    }

    /** Parses a standard #EXTM3U playlist. */
    fun parse(text: String): List<Channel> = parseLines(text.lineSequence())

    /**
     * What a parse actually saw, so an empty result can say why (an empty file, a web page, a playlist of
     * movies only) instead of one generic line. Counts only: never the playlist link or any entry's URL.
     */
    data class ParseStats(
        val entries: Int = 0,
        val vodSkipped: Int = 0,
        val extinf: Int = 0,
        val header: Boolean = false,
        val html: Boolean = false,
        val chars: Long = 0,
    )

    /**
     * Parses line by line, so very large playlists (100k+ entries) never sit in memory as one string.
     * Movie and series entries (Xtream-style /movie/ and /series/ links) are skipped: Live TV shows channels only.
     */
    fun parseLines(lines: Sequence<String>, max: Int = 25_000, onGuideUrl: ((String) -> Unit)? = null,
                   onStats: ((ParseStats) -> Unit)? = null): List<Channel> {
        val out = ArrayList<Channel>()
        var pendingName: String? = null
        var logo: String? = null
        var group = "Other"
        var tvgId: String? = null
        var tvgName: String? = null
        var entries = 0
        var vodSkipped = 0
        var extinf = 0
        var header = false
        var html = false
        var charCount = 0L
        var sawContent = false
        for (raw in lines) {
            charCount += raw.length
            val line = raw.trim()
            if (!sawContent && line.isNotEmpty()) {
                sawContent = true
                if (line.startsWith("<")) html = true
            }
            when {
                line.startsWith("#EXTM3U", ignoreCase = true) -> {
                    header = true
                    // Header can name the XMLTV guide: url-tvg="a.xml.gz,b.xml" (or x-tvg-url). Use the first one.
                    val attrs = attr.findAll(line).associate { it.groupValues[1].lowercase() to it.groupValues[2] }
                    val guide = (attrs["url-tvg"] ?: attrs["x-tvg-url"] ?: attrs["tvg-url"] ?: "")
                        .split(",").map { it.trim() }.firstOrNull { it.isNotEmpty() }
                    if (guide != null) onGuideUrl?.invoke(guide)
                }
                line.startsWith("#EXTINF", ignoreCase = true) -> {
                    extinf++
                    val attrs = attr.findAll(line).associate { it.groupValues[1].lowercase() to it.groupValues[2] }
                    logo = attrs["tvg-logo"]?.ifBlank { null }
                    group = attrs["group-title"]?.ifBlank { null } ?: "Other"
                    tvgId = attrs["tvg-id"]?.trim()?.ifBlank { null }
                    tvgName = attrs["tvg-name"]?.trim()?.ifBlank { null }
                    pendingName = titleOf(line).trim().ifBlank { attrs["tvg-name"] ?: "Channel" }
                }
                line.isNotEmpty() && !line.startsWith("#") && pendingName != null -> {
                    entries++
                    val vod = line.contains("/movie/") || line.contains("/series/")
                    if (!vod) out += Channel(pendingName!!, logo, group, line, tvgId, tvgName) else vodSkipped++
                    pendingName = null
                    if (out.size >= max) break
                }
            }
        }
        onStats?.invoke(ParseStats(entries, vodSkipped, extinf, header, html, charCount))
        return out
    }

    /** XMLTV guide link from the last loaded playlist's #EXTM3U header ("" when it has none). */
    @Volatile var guideUrl: String = ""
        private set

    private var cacheUrl = ""
    private var cacheAt = 0L
    @Volatile private var cache: List<Channel> = emptyList()

    /** The last playlist loaded (even if older than 6 hours), or empty. Never downloads. */
    val cached: List<Channel> get() = cache

    private val lock = kotlinx.coroutines.sync.Mutex()

    /** A saved list is on screen and the provider is being asked for a new one behind it. */
    @Volatile private var refreshing = false
    private val background = kotlinx.coroutines.CoroutineScope(kotlinx.coroutines.SupervisorJob() + kotlinx.coroutines.Dispatchers.IO)

    private fun guideUrlOf(x: Xtream): String {
        val enc = { v: String -> java.net.URLEncoder.encode(v, "UTF-8") }
        return "${x.base}/xmltv.php?username=${enc(x.user)}&password=${enc(x.pass)}"
    }

    /** First load since the app started: the list saved on this TV, with a refresh behind it. False when there is none. */
    private suspend fun useSaved(url: String): Boolean {
        val x = xtreamOf(url) ?: return false
        val saved = kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.IO) { LiveListCache.read(x) } ?: return false
        cache = saved.channels; cacheUrl = url; cacheAt = System.currentTimeMillis(); guideUrl = guideUrlOf(x)
        if (saved.userAgent.isNotBlank()) userAgent = saved.userAgent
        maxConnections = saved.maxConnections
        refreshing = true
        background.launch { try { load(force = true, url = url) } catch (e: Exception) { if (e is kotlinx.coroutines.CancellationException) throw e } finally { refreshing = false } }
        return true
    }

    // Failed phase (STATE-MACHINES.md, "Playlist load"): a link that just failed is not downloaded again for
    // FAIL_WAIT_MS. Live TV, the live player and Games each called load() after a failure, one after another behind
    // the lock, so one dead link meant several 90 s downloads in a row. force (Retry) always tries again.
    private var failUrl = ""
    private var failAt = 0L
    private var failError: Exception? = null
    private const val FAIL_WAIT_MS = 30_000L

    /** User agents tried for playlist servers, most widely accepted first. */
    private val USER_AGENTS = listOf(
        "IPTVSmartersPro",
        "okhttp/4.12.0",
        "VLC/3.0.20 LibVLC/3.0.20",
        "Mozilla/5.0 (Linux; Android 11; AFTKA) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36",
    )

    /** How many screens the provider's account allows at once (Xtream "max_connections"); 0 when not known. */
    @Volatile var maxConnections: Int = 0
        private set

    /** The user agent the playlist server last accepted; Live TV streams are requested with it too. */
    @Volatile var userAgent: String = USER_AGENTS.first()
        private set

    /** Server, username and password of an Xtream Codes style link (.../get.php?username=..&password=..). */
    internal class Xtream(val base: String, val user: String, val pass: String)

    /**
     * How the channel list is asked for. DIRECT asks the provider from this TV. RELAY asks through the
     * Jarvis relay (the way the phone web app does): some providers answer the relay but return an empty
     * list to this house's own address, while the channels themselves still play direct. Only the small
     * channel list goes through the relay, never video.
     */
    internal enum class Route { DIRECT, RELAY }

    /** One provider API call: the HTTP code and the body (null body outside 2xx). */
    internal fun interface ApiGet {
        fun get(url: String, ua: String): Pair<Int, String?>
    }

    /** A remembered RELAY route is trusted for this long, then direct is tried first again. */
    private const val ROUTE_TTL_MS = 24 * 3600_000L

    /** The stored route record ("RELAY@<epoch ms>", route name and time only, never the link). */
    internal fun routeRecord(route: Route, now: Long): String = "${route.name}@$now"

    /**
     * Which route to try first. A fresh RELAY record (the provider would not answer this TV directly
     * within the last day) goes relay first; anything else, including a stale record, tries direct
     * first, so a provider that starts answering this house again is picked back up on its own.
     */
    internal fun preferredRoute(stored: String, now: Long): Route {
        val at = stored.substringAfter("@", "").toLongOrNull() ?: return Route.DIRECT
        return if (stored.startsWith("RELAY@") && now - at in 0 until ROUTE_TTL_MS) Route.RELAY else Route.DIRECT
    }

    internal fun xtreamOf(url: String): Xtream? = runCatching {
        val u = java.net.URI(url.trim())
        val path = u.path.orEmpty()
        if (!path.endsWith("get.php")) return null
        val q = (u.rawQuery ?: return null).split("&").associate {
            it.substringBefore("=").lowercase() to java.net.URLDecoder.decode(it.substringAfter("=", ""), "UTF-8")
        }
        val user = q["username"]?.takeIf { it.isNotBlank() } ?: return null
        val pass = q["password"]?.takeIf { it.isNotBlank() } ?: return null
        val port = if (u.port > 0) ":${u.port}" else ""
        Xtream("${u.scheme}://${u.host}$port${path.removeSuffix("get.php").trimEnd('/')}", user, pass)
    }.getOrNull()

    /** GET as text with a user agent; null body when the server answers outside 2xx. */
    private fun httpText(url: String, ua: String): Pair<Int, String?> {
        val c = java.net.URL(url).openConnection() as java.net.HttpURLConnection
        try {
            c.connectTimeout = 20_000
            c.readTimeout = 90_000
            c.instanceFollowRedirects = true
            c.setRequestProperty("User-Agent", ua)
            c.setRequestProperty("Accept", "*/*")
            val code = c.responseCode
            if (code !in 200..299) return code to null
            return code to c.inputStream.bufferedReader().use { it.readText() }
        } finally {
            c.disconnect()
        }
    }

    /**
     * Every relay, the one that answered last first (kept across restarts): a provider that refuses the first relay costs
     * up to 35 s per call there. None is ever left out: which one a provider answers changes.
     */
    internal fun relays(): List<String> {
        val last = runCatching { Prefs.json(RELAY_KEY) }.getOrDefault("")
        return Endpoints.IPTV_RELAYS.sortedBy { if (it == last) 0 else 1 }
    }
    private fun answered(base: String) {
        runCatching { if (Prefs.json(RELAY_KEY) != base) Prefs.putJson(RELAY_KEY, base) }
    }
    private const val RELAY_KEY = "iptv_relay_last"

    /** The user agent the relay last got an answer with (its X-Jarvis-UA header); streams use it too. */
    @Volatile internal var relayUa: String = ""
        private set

    /**
     * One provider API call by [route], as a stream the caller reads and closes (the on-demand lists
     * in IptvVod are 10+ MB and must not sit in memory as one string). Null stream outside 2xx.
     * Same headers as [httpText]/[relayText]; Live TV itself still uses those.
     */
    internal fun openApi(url: String, route: Route, ua: String, relayExtra: String = ""): Pair<Int, java.io.InputStream?> {
        if (route != Route.RELAY) return openApiAt(url, route, ua)
        // Relays in order (Endpoints.IPTV_RELAYS): the next one is tried when one can't be reached or refuses.
        var last: Pair<Int, java.io.InputStream?> = 502 to null
        for (base in relays()) {
            last = runCatching { openApiAt(base + "?u=" + java.net.URLEncoder.encode(url, "UTF-8") + relayExtra, route, ua) }.getOrElse { 502 to null }
            if (last.second != null) { answered(base); return last }
        }
        return last
    }

    internal fun openApiAt(target: String, route: Route, ua: String): Pair<Int, java.io.InputStream?> {
        val c = java.net.URL(target).openConnection() as java.net.HttpURLConnection
        c.connectTimeout = 20_000
        c.readTimeout = 90_000
        c.instanceFollowRedirects = true
        if (route == Route.RELAY) {
            c.setRequestProperty("Origin", Endpoints.WEB_ORIGIN)
            c.setRequestProperty("Accept", "application/json")
        } else {
            c.setRequestProperty("User-Agent", ua)
            c.setRequestProperty("Accept", "*/*")
        }
        val code = c.responseCode
        if (route == Route.RELAY)
            c.getHeaderField("X-Jarvis-UA")?.takeIf { it.isNotBlank() }?.let { relayUa = it }
        if (code !in 200..299) { c.disconnect(); return code to null }
        return code to c.inputStream
    }

    /**
     * The same API call through the Jarvis relay, which forwards player_api.php calls only and tries the
     * common player user agents itself, so this is one call per action and [ua] is not sent. The relay
     * only answers the web app's origin, so the request names it, the way the phone web app's does.
     */
    private fun relayText(url: String, @Suppress("UNUSED_PARAMETER") ua: String): Pair<Int, String?> {
        // Relays in order (Endpoints.IPTV_RELAYS): the next one is tried when one can't be reached or refuses.
        var last: Pair<Int, String?> = 502 to null
        for (base in relays()) {
            last = runCatching { relayTextAt(base + "?u=" + java.net.URLEncoder.encode(url, "UTF-8")) }.getOrElse { 502 to null }
            if (last.second != null) { answered(base); return last }
        }
        return last
    }

    private fun relayTextAt(wrapped: String): Pair<Int, String?> {
        val c = java.net.URL(wrapped).openConnection() as java.net.HttpURLConnection
        try {
            c.connectTimeout = 20_000
            c.readTimeout = 90_000
            c.instanceFollowRedirects = true
            c.setRequestProperty("Origin", Endpoints.WEB_ORIGIN)
            c.setRequestProperty("Accept", "application/json")
            val code = c.responseCode
            c.getHeaderField("X-Jarvis-UA")?.takeIf { it.isNotBlank() }?.let { relayUa = it }
            if (code !in 200..299) return code to null
            return code to c.inputStream.bufferedReader().use { it.readText() }
        } finally {
            c.disconnect()
        }
    }

    /** The account expiry the provider reports at sign-in ("exp_date": epoch seconds, a date text, or null). */
    private fun expiryText(info: JSONObject): String {
        val raw = info.opt("exp_date")?.toString()?.trim()?.takeIf { it.isNotBlank() && it != "null" } ?: return ""
        val epoch = raw.toLongOrNull() ?: return raw
        return runCatching {
            java.time.format.DateTimeFormatter.ISO_LOCAL_DATE.format(
                java.time.LocalDateTime.ofEpochSecond(epoch, 0, java.time.ZoneOffset.UTC))
        }.getOrDefault(raw)
    }

    /**
     * Live channels through the Xtream Codes app API (player_api.php), the way IPTV apps sign in.
     * Returns null when the server refuses every user agent (the caller then tries the M3U download).
     * [onDiag] hears why a signed-in attempt still produced no channels, so an empty answer is never silent.
     */
    private fun loadXtream(x: Xtream, get: ApiGet, uas: List<String>, rememberUa: Boolean,
                           onGuide: (String) -> Unit, onCode: (Int) -> Unit,
                           onDiag: (String) -> Unit): List<Channel>? {
        val enc = { v: String -> java.net.URLEncoder.encode(v, "UTF-8") }
        val api = "${x.base}/player_api.php?username=${enc(x.user)}&password=${enc(x.pass)}"
        for (ua in uas) {
            val (code, body) = runCatching { get.get(api, ua) }.getOrElse { 0 to null }
            if (body == null) { if (code != 0) onCode(code); continue }
            if (HomeBlock.reason(body).isNotEmpty()) { onDiag(HomeBlock.ATT); return null }
            val info = runCatching { JSONObject(body).optJSONObject("user_info") }.getOrNull() ?: continue
            if (info.optInt("auth", 1) == 0) throw Exception("The provider rejected the username or password in your playlist link.")
            val status = info.optString("status")
            if (status.isNotBlank() && !status.equals("Active", ignoreCase = true)) {
                throw Exception("Your IPTV account is not active (status: $status). Check with your provider.")
            }
            // Sign-in worked from here on: if the channel list still comes back empty or unreadable, that
            // exact fact (plus the account expiry the provider reports) is worth more than a generic line.
            val expiry = expiryText(info).let { if (it.isBlank()) "" else " (account expiry: $it)" }
            maxConnections = info.optString("max_connections").trim().toIntOrNull() ?: 0
            val formats = info.optJSONArray("allowed_output_formats")
            val allowed = if (formats == null) emptyList() else List(formats.length()) { formats.optString(it) }
            val ext = if (allowed.isEmpty() || "m3u8" in allowed) "m3u8" else allowed.first()
            val cats = HashMap<String, String>()
            runCatching { org.json.JSONArray(get.get("$api&action=get_live_categories", ua).second ?: "[]") }.getOrNull()?.let { a ->
                for (i in 0 until a.length()) a.optJSONObject(i)?.let { cats[it.optString("category_id")] = it.optString("category_name") }
            }
            val streams = runCatching { org.json.JSONArray(get.get("$api&action=get_live_streams", ua).second ?: "[]") }.getOrNull()
            if (streams == null) { onDiag("the provider API did not return a channel list$expiry"); continue }
            if (streams.length() == 0) { onDiag("the provider API returned an empty live channel list$expiry"); continue }
            val out = ArrayList<Channel>(streams.length())
            for (i in 0 until streams.length()) {
                val o = streams.optJSONObject(i) ?: continue
                val id = o.opt("stream_id")?.toString()?.takeIf { it.isNotBlank() && it != "null" } ?: continue
                val name = o.optString("name").trim().ifBlank { "Channel $id" }
                val logo = o.optString("stream_icon").takeIf { it.startsWith("http") }
                val group = cats[o.optString("category_id")]?.ifBlank { null } ?: "Other"
                val epg = o.optString("epg_channel_id").trim().takeIf { it.isNotBlank() && it != "null" }
                out += Channel(name, logo, group, "${x.base}/live/${x.user}/${x.pass}/$id.$ext", epg, name)
                if (out.size >= 25_000) break
            }
            if (out.isEmpty()) { onDiag("the provider API returned a channel list with no usable channels$expiry"); continue }
            // Through the relay the user agent that worked is the relay's own (X-Jarvis-UA), not [ua].
            if (rememberUa) userAgent = ua
            onGuide(guideUrlOf(x))
            return out
        }
        return null
    }

    /**
     * The Xtream channel list by the preferred route, then by the other route when the first gave no
     * channels. Sequential, never both at once (the account may allow one screen). A rejected sign-in
     * or an inactive account throws out of [loadXtream], so the other route is not tried: the relay
     * cannot fix wrong credentials. [onRoute] hears which route served the list, so it can be
     * remembered. When both routes fail, [onDiag] hears the direct attempt's reason first: that is
     * the one that describes what this TV itself was told.
     */
    internal fun loadXtreamRoutes(x: Xtream, direct: ApiGet, relay: ApiGet, preferred: Route,
                                  onGuide: (String) -> Unit, onCode: (Int) -> Unit,
                                  onDiag: (String) -> Unit, onRoute: (Route) -> Unit): List<Channel>? {
        var directDiag = ""
        var relayDiag = ""
        for (route in listOf(preferred, if (preferred == Route.DIRECT) Route.RELAY else Route.DIRECT)) {
            val r = when (route) {
                // Direct: every common player user agent in turn, remembering the one that works.
                Route.DIRECT -> loadXtream(x, direct, (listOf(userAgent) + USER_AGENTS).distinct(), true,
                    onGuide, onCode) { d -> directDiag = d }
                // Relay: one call per action, the relay loops its own user agents server-side.
                Route.RELAY -> loadXtream(x, relay, listOf(userAgent), false,
                    onGuide, onCode) { d -> relayDiag = d }
            }
            if (r != null) {
                if (route == Route.RELAY && relayUa.isNotBlank()) userAgent = relayUa
                onRoute(route)
                return r
            }
        }
        val diag = directDiag.ifBlank { relayDiag }
        if (diag.isNotBlank()) onDiag(diag)
        return null
    }

    /** Downloads and parses off the main thread; shared by Live TV, Multiview and Games, refreshed every 6 hours. */
    suspend fun load(force: Boolean = false, url: String = Prefs.m3uUrl): List<Channel> {
        if (url.isBlank()) return emptyList()
        // The refresh can hold the lock for a minute or more: nobody waits for it while there is a list to show.
        if (!force && refreshing && url == cacheUrl && cache.isNotEmpty()) return cache
        return lock.withLock {
            val fresh = url == cacheUrl && System.currentTimeMillis() - cacheAt < 6 * 3600_000L
            if (fresh && !force && cache.isNotEmpty()) return@withLock cache
            if (!force && (url != cacheUrl || cache.isEmpty()) && useSaved(url)) return@withLock cache
            val err = failError
            if (!force && err != null && url == failUrl && System.currentTimeMillis() - failAt < FAIL_WAIT_MS) {
                if (url == cacheUrl && cache.isNotEmpty()) return@withLock cache
                throw err
            }
            // Another link (another account): its connection limit is learned again, never carried over.
            if (url != cacheUrl) maxConnections = 0
            try {
            var guide = ""
            var xtreamDiag = ""
            var lastStats: ParseStats? = null
            val list = kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.IO) {
                var lastCode = 0
                // Xtream Codes providers (links like .../get.php?username=..&password=..) often switch off the
                // M3U download but keep their app API on, which is what IPTV Smarters uses. Try the API first.
                val x = xtreamOf(url)
                if (x != null) {
                    // A provider can refuse this house's own address yet answer the Jarvis relay (the
                    // phone web app's path), while channels still play direct. Try the remembered
                    // route first, then the other; only the channel list ever goes through the relay.
                    val preferred = preferredRoute(runCatching { Prefs.liveRoute }.getOrDefault(""),
                        System.currentTimeMillis())
                    val r = loadXtreamRoutes(x, ApiGet { u, ua -> httpText(u, ua) },
                        ApiGet { u, ua -> relayText(u, ua) }, preferred,
                        { g -> guide = g }, { code -> lastCode = code }, { d -> xtreamDiag = d }) { route ->
                        runCatching { Prefs.liveRoute = routeRecord(route, System.currentTimeMillis()) }
                        if (route == Route.RELAY) RecentErrors.note(
                            "Live TV channel list came through the Jarvis relay" +
                                (if (relayUa.isBlank()) "" else " (user agent $relayUa)") +
                                ". The provider did not answer this TV directly; channels still play direct.")
                    }
                    if (r != null) {
                        LiveListCache.write(x, r, userAgent, maxConnections)
                        return@withContext r
                    }
                }
                // Plain M3U download. Some servers only answer the user agents of common IPTV players,
                // so try a few in turn and remember the one that works (the live player uses it too).
                // Only a body that parses to channels counts as an answer: a 2xx body with no live channels
                // in it may be an empty or block page served to this one user agent, so keep trying.
                var result: List<Channel>? = null
                var sawOk = false
                for (ua in (listOf(userAgent) + USER_AGENTS).distinct()) {
                    val c = java.net.URL(url).openConnection() as java.net.HttpURLConnection
                    try {
                        c.connectTimeout = 20_000
                        c.readTimeout = 90_000
                        c.instanceFollowRedirects = true
                        c.setRequestProperty("User-Agent", ua)
                        c.setRequestProperty("Accept", "*/*")
                        val code = c.responseCode
                        if (code !in 200..299) { lastCode = code; continue }
                        sawOk = true
                        var stats: ParseStats? = null
                        val parsed = c.inputStream.bufferedReader().useLines {
                            parseLines(it, onGuideUrl = { g -> guide = g }, onStats = { s -> stats = s })
                        }
                        lastStats = stats
                        if (parsed.isNotEmpty()) { result = parsed; userAgent = ua; break }
                    } finally { c.disconnect() }
                }
                if (result == null && !sawOk) throw Exception(
                    "The playlist server refused the link (code $lastCode). Check that the link is the full M3U link from your provider, " +
                        "that the account is active, and that it is not playing on another screen. Some providers also need you to ask them to allow a new device."
                )
                result ?: emptyList()
            }
            if (list.isEmpty()) {
                // Name the exact reason, from the parse counts or the provider API check (never the link
                // itself), and keep a copy in Settings > About so it survives the error screen.
                val s = lastStats
                val why = when {
                    s != null && s.entries > 0 && s.vodSkipped == s.entries ->
                        "All ${s.entries} entries in it were movies or series, which Live TV does not show. " +
                            "The link may now point at a video-on-demand playlist instead of the live one."
                    xtreamDiag == HomeBlock.ATT -> xtreamDiag
                    xtreamDiag.isNotBlank() -> "Provider check: $xtreamDiag."
                    s != null && s.html ->
                        "It returned a web page instead of a playlist. The provider may be blocking this app or the link may have changed."
                    s != null && s.chars == 0L -> "It downloaded an empty file."
                    s != null && !s.header && s.extinf == 0 ->
                        "It does not look like a playlist: no playlist header and no channel entries in ${s.chars} bytes."
                    s != null && s.entries == 0 -> "It contained no channel entries at all."
                    s != null -> "None of its ${s.entries} entries could be used as live channels."
                    else -> "It contained no channel entries at all."
                }
                val counts = if (s != null) " (bytes ${s.chars}, entries ${s.entries}, movies/series skipped ${s.vodSkipped})" else ""
                RecentErrors.note("Live TV found no live channels. $why$counts")
                throw Exception("The playlist loaded but had no live channels in it. $why")
            }
            cache = list; cacheUrl = url; cacheAt = System.currentTimeMillis(); guideUrl = guide
            failError = null
            list
            } catch (e: kotlinx.coroutines.CancellationException) {
                throw e
            } catch (e: Exception) {
                failUrl = url; failAt = System.currentTimeMillis(); failError = e
                // A provider glitch (refused, unreachable or empty) must not take Live TV down in a session that
                // already has good channels: keep the last good list for this same link, and ask again later.
                if (url == cacheUrl && cache.isNotEmpty()) {
                    RecentErrors.note("Live TV could not refresh the channel list. The last good list is still in use.")
                    return@withLock cache
                }
                throw e
            }
        }
    }
}
