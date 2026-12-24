package com.mcd.tv.data

/**
 * How much of a movie or episode the player may hold in memory, by the TV's RAM. Pure (VodBufferTest).
 *
 * The player's default holds up to about 140 MB (50 s of video) in the app's own memory. A stick with 1 GB of
 * RAM gives one app far less than that before it slows down or is closed, so it gets a smaller buffer, as Live
 * TV has had since October 2026 (player/LiveTuning). Every other TV keeps the player's default: a smaller
 * buffer there would hold only a few seconds of a 4K file, and nothing measured on those TVs asks for it.
 */
object VodBuffer {
    /** Times in ms; [bytes] is the cap on the whole buffer. */
    data class Plan(val minMs: Int, val maxMs: Int, val startMs: Int, val afterStallMs: Int, val bytes: Int)

    private const val MB = 1024 * 1024

    /** A 1 GB stick reports about 0.9 GB; a 1.5 GB stick about 1.4 GB. */
    const val SMALL_RAM_BYTES = 1_200L * MB

    /**
     * The buffer for a TV with [totalRamBytes] of RAM (ActivityManager.MemoryInfo.totalMem), or null for the
     * player's default (more than 1.2 GB, or RAM not known).
     */
    fun plan(totalRamBytes: Long): Plan? =
        if (totalRamBytes in 1..SMALL_RAM_BYTES) Plan(minMs = 15_000, maxMs = 30_000, startMs = 2_500, afterStallMs = 5_000, bytes = 48 * MB)
        else null

    /** "48 MB" or "default". */
    fun label(totalRamBytes: Long): String = plan(totalRamBytes)?.let { "${it.bytes / MB} MB" } ?: "default"
}
