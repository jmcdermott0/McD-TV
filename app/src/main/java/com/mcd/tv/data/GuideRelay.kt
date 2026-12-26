package com.mcd.tv.data

import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.withContext
import org.json.JSONObject
import kotlin.io.encoding.Base64
import kotlin.io.encoding.ExperimentalEncodingApi

/**
 * The guide when the provider answers this house with a web page instead of its XMLTV file (since December 24, 2026):
 * one small request per channel through the relay, the way the phone app has always done it. The relay trims each answer
 * to what is on from now to six hours ahead. Only the channels a person sees first are asked for (LiveScreens picks them).
 */
internal object GuideRelay {
    const val MAX_CHANNELS = 180
    private const val AT_ONCE = 4
    private const val PART = 16
    private const val FRESH_MS = 2 * 3600_000L
    private const val RETRY_MS = 10 * 60_000L

    /** What one channel answered; null [list] = it failed. */
    private class Got(val at: Long, val list: List<Programme>?)

    /** By guide request (stream number and account), so opening Live TV again asks only for what is missing. */
    private val got = java.util.concurrent.ConcurrentHashMap<String, Got>()

    private val SID = Regex("/(\\d+)(?:\\.[A-Za-z0-9]+)?$")
    fun streamId(url: String): String? = SID.find(url)?.groupValues?.get(1)

    /** The provider's answer for one channel: base64 titles, times in seconds. Null when it is not a guide answer. */
    fun parse(body: String): List<Programme>? {
        val a = runCatching { JSONObject(body).optJSONArray("epg_listings") }.getOrNull() ?: return null
        val out = ArrayList<Programme>(a.length())
        for (i in 0 until a.length()) {
            val o = a.optJSONObject(i) ?: continue
            val title = text(o.optString("title"))
            val start = o.optString("start_timestamp").toLongOrNull()?.times(1000) ?: continue
            val end = o.optString("stop_timestamp").toLongOrNull()?.times(1000) ?: continue
            if (title.isEmpty() || end <= start) continue
            out += Programme(title, start, end, text(o.optString("description")).take(160))
        }
        return out.sortedBy { it.start }.distinctBy { it.start }
    }

    @OptIn(ExperimentalEncodingApi::class)
    private fun text(b64: String): String =
        if (b64.isBlank() || b64 == "null") "" else runCatching { Base64.Mime.decode(b64).decodeToString().trim() }.getOrDefault("")

    /** The channels that may show [ch]'s listings: itself and its copies with the same guide id (not a West feed: 3 hours later). */
    fun copies(channels: List<Channel>): Map<String, List<Channel>> =
        channels.filter { !it.tvgId.isNullOrBlank() && !WEST.containsMatchIn(it.name) }.groupBy { it.tvgId!!.lowercase() }

    private val WEST = Regex("\\bwest\\b", RegexOption.IGNORE_CASE)

    /**
     * Listings for [want], in order. [onPart] hears the whole guide so far every [PART] channels. Returns what was read
     * (empty when the relay can't get any either).
     */
    suspend fun load(
        want: List<Channel>, all: List<Channel>, onPart: (Map<String, List<Programme>>) -> Unit,
        fetch: (String) -> String? = ::ask, now: () -> Long = System::currentTimeMillis,
    ): Map<String, List<Programme>> = coroutineScope {
        val x = M3u.xtreamOf(Prefs.m3uUrl) ?: return@coroutineScope emptyMap()
        val enc = { v: String -> java.net.URLEncoder.encode(v, "UTF-8") }
        val api = "${x.base}/player_api.php?username=${enc(x.user)}&password=${enc(x.pass)}&action=get_simple_data_table&stream_id="
        val twins = withContext(Dispatchers.Default) { copies(all) }
        withContext(Dispatchers.IO) { runCatching { probe(want, api) }.onFailure { android.util.Log.i("JarvisGuide", "probe failed " + it.javaClass.simpleName) } }
        val out = HashMap<String, List<Programme>>()
        val todo = want.distinctBy { it.url }.filter { streamId(it.url) != null }.take(MAX_CHANNELS)
        // One request first: it finds the relay that this provider answers, so the others do not all wait on the wrong one.
        val parts = if (todo.isEmpty()) emptyList() else listOf(todo.take(1)) + todo.drop(1).chunked(PART)
        for ((n, part) in parts.withIndex()) {
            val lists = part.chunked(AT_ONCE).flatMap { few ->
                few.map { ch ->
                    async(Dispatchers.IO) {
                        val url = api + streamId(ch.url)
                        val old = got[url]
                        val g = if (old != null && now() - old.at < (if (old.list == null) RETRY_MS else FRESH_MS)) old
                        else Got(now(), try { fetch(url)?.let(::parse) } catch (e: CancellationException) { throw e } catch (e: Exception) { null }).also { got[url] = it }
                        ch to g.list
                    }
                }.awaitAll()
            }
            for ((ch, list) in lists) if (!list.isNullOrEmpty()) {
                for (c in twins[ch.tvgId?.lowercase().orEmpty()].orEmpty()) out.putIfAbsent(c.url, list)
                out[ch.url] = list
            }
            // The first channels all failed: the relay is refused too, so the other hundred are not asked.
            if (n == 1 && out.isEmpty() && lists.all { it.second == null }) break
            if (out.isNotEmpty()) onPart(HashMap(out))
        }
        GuideDiag.provider(GuideTry(now(), 0, "relay", http = if (out.isEmpty()) lastCode else 200, programmes = out.values.sumOf { it.size }, channels = out.size,
            error = if (out.isEmpty() && todo.isNotEmpty()) "the relay got no guide from the provider either" else ""))
        out
    }

    /** Test build only: what each relay sends for a few channels. Counts and field names, never a link or a login. */
    private fun probe(want: List<Channel>, api: String) {
        val log = { m: String -> android.util.Log.i("JarvisGuide", "probe $m"); Unit }
        val ids = want.filter { !it.tvgId.isNullOrBlank() }
        log("want=${want.size} withId=${ids.size}")
        val nowS = System.currentTimeMillis() / 1000
        for (ch in (want.take(1) + ids.take(4)).distinctBy { it.url }) for ((r, base) in Endpoints.IPTV_RELAYS.withIndex())
            for (act in listOf("get_simple_data_table", "get_short_epg")) for (x in listOf("", "&window=1")) {
                if (act == "get_short_epg" && x != "") continue
                val t0 = System.currentTimeMillis()
                val head = "relay$r $act$x id=${ch.tvgId} ${ch.name.take(24)}:"
                try {
                    val url = (api + streamId(ch.url)).replace("get_simple_data_table", act)
                    val a = M3u.openApiAt(base + "?u=" + java.net.URLEncoder.encode(url, "UTF-8") + x, M3u.Route.RELAY, M3u.userAgent)
                    val body = a.second?.bufferedReader()?.use { it.readText() }
                    if (body == null) { log("$head http=${a.first} ms=${System.currentTimeMillis() - t0}"); continue }
                    val j = runCatching { JSONObject(body) }.getOrNull()
                    val l = j?.optJSONArray("epg_listings")
                    val times = (0 until (l?.length() ?: 0)).mapNotNull { l!!.optJSONObject(it)?.optString("start_timestamp")?.toLongOrNull() }
                    log("$head http=${a.first} bytes=${body.length} first=${body.trim().take(1)} keys=${j?.keys()?.asSequence()?.toList()} n=${l?.length()} timed=${times.size} " +
                        "fromH=${times.minOrNull()?.let { (it - nowS) / 3600 }} toH=${times.maxOrNull()?.let { (it - nowS) / 3600 }} parsed=${parse(body)?.size} ms=${System.currentTimeMillis() - t0}")
                } catch (e: Exception) { log("$head ${e.javaClass.simpleName} ms=${System.currentTimeMillis() - t0}") }
            }
    }

    @Volatile private var lastCode = 0

    private fun ask(url: String): String? =
        M3u.openApi(url, M3u.Route.RELAY, M3u.userAgent, "&window=1").also { lastCode = it.first }.second?.bufferedReader()?.use { it.readText() }
}
