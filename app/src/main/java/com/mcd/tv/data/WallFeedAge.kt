package com.mcd.tv.data

/**
 * Tells the Wall when its calendar and weather are old. Pure (WallFeedAgeTest).
 *
 * The feed is built every 10 minutes. From December 15 to 23, 2026 GitHub ran the builder only every 3 to 10
 * hours and nothing on the Wall said so: a meeting added at noon could be missing until evening. After
 * [OLD_MS] without a new feed the Wall now says how old it is.
 */
object WallFeedAge {
    /** Four missed builds and some slack. */
    const val OLD_MS = 45 * 60_000L

    /** The note to show, or null while the feed is fresh. [generated]: when the feed was built (ms), 0 = not known. */
    fun note(generated: Long, now: Long): String? {
        if (generated <= 0L) return null
        val age = now - generated
        if (age < OLD_MS) return null
        val hours = age / 3_600_000L
        return when {
            hours < 1 -> "Calendar last updated ${age / 60_000L} minutes ago"
            hours < 2 -> "Calendar last updated an hour ago"
            hours < 48 -> "Calendar last updated $hours hours ago"
            else -> "Calendar last updated ${hours / 24} days ago"
        }
    }
}
