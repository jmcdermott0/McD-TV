package com.mcd.tv.data

/**
 * Jarvis Wall fireplace mode (issue #63): a muted, looping fireplace video as the Wall wallpaper.
 * Pure mode/source decisions live here so they can be unit-tested; playback and the on-device
 * cache live in ui/WallScreen.kt.
 *
 * The clip is "Closeup view of a fireplace" from Mixkit (Mixkit Stock Video Free License: free for
 * commercial or personal use, no attribution required), 1920x1080 H.264, about 14 seconds, no
 * audio track. It is downloaded once and cached in filesDir, then looped from the local copy, so
 * the Wall TV needs no network after the first play and the loop never re-buffers. Muted by
 * construction: the clip has no audio and the player volume is 0, so there is no crackle toggle.
 */
object WallFireplace {
    /** The wall_mode value for the fireplace. "" = photos and calendar, "photos" = photos only. */
    const val MODE = "fireplace"

    /** Direct 1080p file, verified reachable 2026-12-11 (HTTP 200, video/mp4, 44,400,091 bytes). */
    const val URL = "https://assets.mixkit.co/videos/2709/2709-1080.mp4"

    /** Where the downloaded loop lives under filesDir. */
    const val CACHE_DIR = "wall"
    const val CACHE_FILE = "fireplace.mp4"

    /** A cached copy smaller than this is a truncated download, not the clip; fetch it again. */
    const val MIN_BYTES = 1_000_000L

    /** Every wall_mode value the app accepts; anything else cleans to "" (photos and calendar). */
    val MODES = listOf("", "photos", MODE)

    fun cleanMode(raw: String?): String = raw?.trim()?.lowercase()?.takeIf { it in MODES } ?: ""

    fun isFireplace(mode: String?): Boolean = cleanMode(mode) == MODE

    /** Settings / Control page label for a mode value. */
    fun label(mode: String?): String = when (cleanMode(mode)) {
        "photos" -> "Photos only"
        MODE -> "Fireplace"
        else -> "Photos and calendar"
    }

    /** True when the cached loop is missing or truncated and should be downloaded (again). */
    fun needsDownload(cachedBytes: Long): Boolean = cachedBytes < MIN_BYTES
}
