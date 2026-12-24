package com.mcd.tv.data

/**
 * A source's quality as one letter, shown at the left of each row on the Sources screen (design board
 * "Title and Sources", November 2026). It replaces the row of five stars and comes from the same facts
 * ([StreamInfo.stars], resolution, HDR), so the order of the list does not change. Pure (SourceTierTest).
 *
 *   S  4K with HDR, a 4K disc copy, or a REMUX
 *   A  1080p or 4K from a disc or WEB-DL
 *   B  WEBRip or HDTV, or good quality with no named origin
 *   C  720p and below, DVD, CAM
 */
enum class SourceTier(val letter: String, val legend: String) {
    S("S", "4K HDR, REMUX"),
    A("A", "1080p disc, WEB-DL"),
    B("B", "WEBRip, HDTV"),
    C("C", "720p and below");

    companion object {
        fun of(info: StreamInfo): SourceTier = of(info.stars, info.resolution, info.hdr.isNotEmpty())

        /** [stars] 1..5 as [StreamInfo.stars] defines them. */
        fun of(stars: Int, resolution: String, hdr: Boolean): SourceTier = when {
            stars >= 5 -> S
            stars == 4 && resolution == "4K" && hdr -> S
            stars == 4 -> A
            stars == 3 -> B
            else -> C
        }
    }
}

/**
 * How many of the provider's streams a Multiview setup needs (design board "Multiview", November 2026).
 * Most IPTV accounts play one stream at a time; the playlist says how many ([M3u.maxConnections], 0 = not told).
 * Pure (StreamSlotsTest).
 */
object StreamSlots {
    /** Tiles the account can play at once. With an unknown limit every tile counts as covered. */
    fun covered(tiles: Int, max: Int): Int = if (max <= 0) tiles.coerceAtLeast(0) else minOf(tiles.coerceAtLeast(0), max)

    /** Tiles beyond the account's limit: these may not play. */
    fun over(tiles: Int, max: Int): Int = (tiles.coerceAtLeast(0) - covered(tiles, max)).coerceAtLeast(0)

    /** "4 TILES · 1 PROVIDER STREAM", or just the tiles when the limit is not known. */
    fun label(tiles: Int, max: Int): String {
        val t = "$tiles ${if (tiles == 1) "TILE" else "TILES"}"
        return if (max <= 0) t else "$t · $max PROVIDER ${if (max == 1) "STREAM" else "STREAMS"}"
    }

    /**
     * What a tile that can't play says. When the account is known to play fewer streams than there are tiles, that
     * is the likely cause, and the fix is in the tile's options (hold OK: change the channel, or pick a smaller layout).
     */
    fun failNote(tiles: Int, max: Int): String =
        if (max in 1 until tiles) "Your provider plays $max ${if (max == 1) "stream" else "streams"} at a time, and this tile did not get one. Hold OK to change it."
        else "Couldn't play this channel. Your provider may limit how many streams play at once."

    /** One plain sentence under the meter. */
    fun note(tiles: Int, max: Int): String = when {
        max <= 0 -> "Many IPTV providers only allow one or two streams at the same time. If a tile can't play, try fewer channels."
        over(tiles, max) == 0 -> "Your provider plays $max ${if (max == 1) "stream" else "streams"} at a time. These channels fit."
        max == 1 -> "Your provider plays 1 stream at a time. Only one of these channels can play; the others show Can't play."
        else -> "Your provider plays $max streams at a time. ${over(tiles, max)} of these channels may not play."
    }
}
