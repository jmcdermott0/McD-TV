package com.mcd.tv.data

import kotlinx.coroutines.sync.withLock
import org.json.JSONObject
import java.util.Calendar

/**
 * Jarvis Wall: the calendar and photo frame mode for a wall TV.
 * Data comes from the Jarvis Wall server (cloudflare/wall in the repo). The server holds the calendar links.
 * The TV reads it with a key made from the house key ([WallAuth]); the old Control-page key is only a fallback.
 */
object Wall {
    data class Source(val name: String, val tag: String, val color: Long, val kind: String, val error: String?)

    /**
     * A calendar day as yyyymmdd (20261010). Plain Ints compare in date order, and java.time is not
     * available on the oldest Fire TV sticks (API 24/25).
     */
    object Day {
        fun of(y: Int, m: Int, d: Int): Int = y * 10000 + m * 100 + d
        fun year(day: Int) = day / 10000
        fun month(day: Int) = day / 100 % 100
        fun dom(day: Int) = day % 100

        /** The device-local day of an instant. */
        fun ofMillis(ms: Long): Int = Calendar.getInstance().apply { timeInMillis = ms }.let {
            of(it.get(Calendar.YEAR), it.get(Calendar.MONTH) + 1, it.get(Calendar.DAY_OF_MONTH))
        }

        fun today(): Int = ofMillis(System.currentTimeMillis())

        /** "2026-10-10" to 20261010 (null when unreadable). */
        fun parse(s: String): Int? {
            if (s.length < 10 || s[4] != '-' || s[7] != '-') return null
            val y = s.substring(0, 4).toIntOrNull() ?: return null
            val m = s.substring(5, 7).toIntOrNull() ?: return null
            val d = s.substring(8, 10).toIntOrNull() ?: return null
            return of(y, m, d)
        }

        /** A local Calendar at noon on [day] (noon keeps day steps safe across clock changes). */
        fun calendar(day: Int): Calendar = Calendar.getInstance().apply {
            clear()
            set(year(day), month(day) - 1, dom(day), 12, 0, 0)
        }

        fun plus(day: Int, days: Int): Int = calendar(day).apply { add(Calendar.DAY_OF_MONTH, days) }.let {
            of(it.get(Calendar.YEAR), it.get(Calendar.MONTH) + 1, it.get(Calendar.DAY_OF_MONTH))
        }

        /** Calendar.SUNDAY (1) .. Calendar.SATURDAY (7). */
        fun weekday(day: Int): Int = calendar(day).get(Calendar.DAY_OF_WEEK)
    }

    /**
     * [start]/[end] are set for timed events; [day]/[endDay] for all-day events (endDay is the last day).
     * [repeats]: the event is one date of a repeating series (feed v2 and later, see WallSpotlight).
     */
    data class Event(
        val source: Int,
        val title: String,
        val start: Long? = null,
        val end: Long? = null,
        val day: Int? = null,
        val endDay: Int? = null,
        val location: String? = null,
        val repeats: Boolean = false,
    ) {
        val allDay: Boolean get() = day != null

        val firstDay: Int get() = day ?: Day.ofMillis(start ?: 0)

        /** An event ending exactly at midnight belongs to the day before. */
        val lastDay: Int get() = if (day != null) endDay ?: day else Day.ofMillis(maxOf((end ?: start ?: 0) - 1, start ?: 0))

        fun isOn(d: Int): Boolean = d in firstDay..lastDay
    }

    data class WeatherDay(val day: Int, val hi: Int, val lo: Int, val code: Int, val rain: Int?)
    data class Weather(val now: Int, val code: Int, val days: List<WeatherDay>)

    /** [repeatsKnown]: the feed marks repeating events (v2 and later). Older feeds say nothing about repeats. */
    data class Feed(
        val generated: Long,
        val sources: List<Source>,
        val events: List<Event>,
        val weather: Weather?,
        val repeatsKnown: Boolean = false,
    )

    /** Read key: made from the house key, so every TV in the house has the same one. Old saved key as a fallback. */
    fun readKey(): String = WallAuth.derive(Prefs.houseKey, "read").ifBlank { Prefs.wallKey }

    /** Upload key for the photo page ("" without a house key). */
    fun uploadKey(): String = WallAuth.derive(Prefs.houseKey, "upload")

    /**
     * Set up = this house has a Wall: an old Wall key saved (shared by HouseSync), or this TV already moved onto
     * the Cloudflare Wall. A house key alone is not enough: a house that never set up a Wall shows "Not set up yet".
     */
    val configured: Boolean get() = Prefs.wallUrl.isNotBlank() && readKey().isNotBlank() &&
        (Prefs.wallKey.isNotBlank() || WallMove.of(Prefs.wallCfState) != WallMove.State.NEW)

    /** "" = photos and calendar, "photos" = photos only, "fireplace" = YouTube live fireplace with crackle audio. Live, so a change from the phone shows at once. */
    val mode = kotlinx.coroutines.flow.MutableStateFlow(Prefs.wallMode)

    fun setMode(m: String) {
        Prefs.wallMode = m
        mode.value = Prefs.wallMode
    }

    /** When the month calendar shows (see WallCycle). Live, like the mode. */
    val cycle = kotlinx.coroutines.flow.MutableStateFlow(Prefs.wallCycle)

    fun setCycle(c: String) {
        Prefs.wallCycle = c
        cycle.value = Prefs.wallCycle
    }

    private fun base(): String = Prefs.wallUrl.trim().trimEnd('/').let { if (it.startsWith("http")) it else "https://$it" }

    private val ready = kotlinx.coroutines.sync.Mutex()

    /**
     * One time per TV, on the Cloudflare Wall: register the house key hashes (proof: the old Netlify Wall key this
     * TV saved), then copy the old site's photos. States and rules in [WallMove]. Network errors leave the state
     * as it is; the next feed or photo load tries again. Never throws.
     */
    suspend fun ensureReady() = ready.withLock {
        var s = WallMove.of(Prefs.wallCfState)
        if (s == WallMove.State.DONE || !base().equals(Endpoints.WALL, ignoreCase = true)) return@withLock
        val old = Prefs.wallKey
        val rk = readKey()
        val uk = uploadKey()
        fun step(e: WallMove.Event) { s = WallMove.next(s, e); Prefs.wallCfState = s.pref }
        if (s == WallMove.State.NEW) {
            val body = JSONObject().put("old", old).put("read", WallAuth.sha256Hex(rk)).put("upload", if (uk.isBlank()) "" else WallAuth.sha256Hex(uk))
            val e = runCatching { Http.postJson("${base()}/api/adopt", body.toString(), timeoutMs = 40_000); WallMove.Event.Adopted }
                .getOrElse { if (it is HttpException && it.code in 400..499) WallMove.Event.AdoptRefused else return@withLock }
            step(e)
            if (s != WallMove.State.ADOPTED) return@withLock
        }
        if (old.isBlank()) { step(WallMove.Event.NoOldKey); return@withLock }
        repeat(150) {
            val e = runCatching {
                val j = JSONObject(Http.postJson("${base()}/api/import/photos", "{}", mapOf("X-Wall-Key" to rk, "X-Old-Key" to old), timeoutMs = 60_000))
                WallMove.Event.Imported(j.optInt("copied"), j.optInt("left"))
            }.getOrElse { if (it is HttpException && it.code == 502) WallMove.Event.ImportRefused else return@withLock }
            step(e)
            if (e !is WallMove.Event.Imported || !WallMove.keepImporting(e)) return@withLock
        }
    }

    /** Downloads the merged calendar. Saves a copy so the wall shows something at once after a restart or outage. */
    suspend fun loadFeed(): Feed {
        ensureReady()
        val body = Http.get("${base()}/api/feed?key=${Http.enc(readKey())}", timeoutMs = 40_000)
        val feed = parseFeed(body)
        Prefs.wallCache = body
        return feed
    }

    fun cachedFeed(): Feed? = Prefs.wallCache.takeIf { it.isNotBlank() }?.let { runCatching { parseFeed(it) }.getOrNull() }

    suspend fun loadPhotos(): List<String> {
        ensureReady()
        val j = JSONObject(Http.get("${base()}/api/photos?key=${Http.enc(readKey())}"))
        val a = j.optJSONArray("photos") ?: return emptyList()
        return List(a.length()) { a.getString(it) }
    }

    fun photoUrl(id: String): String = "${base()}/api/photos/$id?key=${Http.enc(readKey())}"

    /** Where Wall photos are managed when no wall address is configured yet (the Cloudflare Wall). */
    const val DEFAULT_UPLOAD_PAGE = "https://jarvis-wall.jmcdermott0.workers.dev/"

    /**
     * The phone page for adding/removing Wall photos, derived from a wall address.
     * Blank address falls back to the Cloudflare Wall so the link always goes somewhere useful.
     * Pure, so the derivation is unit-tested.
     */
    fun uploadPageFor(wallUrl: String): String {
        val raw = wallUrl.trim().trimEnd('/')
        if (raw.isBlank()) return DEFAULT_UPLOAD_PAGE
        return (if (raw.startsWith("http")) raw else "https://$raw") + "/"
    }

    /** The phone upload page for this TV's wall (QR in Settings > Wall > Wall photos, and when the wall has no photos yet), signed in with the upload key. */
    fun uploadPage(): String = uploadPageFor(Prefs.wallUrl) + uploadKey().let { if (it.isBlank()) "" else "#k=$it" }

    fun parseFeed(body: String): Feed = WallFeed.parse(body)

    /** Short words for Open-Meteo weather codes (WMO). */
    fun weatherLabel(code: Int): String = when (code) {
        0 -> "Clear"
        1 -> "Mostly clear"
        2 -> "Partly cloudy"
        3 -> "Cloudy"
        45, 48 -> "Fog"
        51, 53, 55, 56, 57 -> "Drizzle"
        61, 63, 66 -> "Rain"
        65, 67 -> "Heavy rain"
        71, 73, 75, 77 -> "Snow"
        80, 81 -> "Showers"
        82 -> "Heavy showers"
        85, 86 -> "Snow showers"
        95, 96, 99 -> "Storms"
        else -> ""
    }
}
