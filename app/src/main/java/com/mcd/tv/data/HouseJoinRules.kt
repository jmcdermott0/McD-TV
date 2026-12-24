package com.mcd.tv.data

import java.security.MessageDigest

/**
 * The parts of "Join my other TVs" that need no Android or network (HouseJoinRulesTest): where the invite for a
 * code arrives, the key that seals it, what a valid invite holds, how long the TV waits, and when the offer shows.
 * The phone's side is addTv in docs/app/index.html; both must make the same topic and key from a code.
 *
 * Phases (STATE-MACHINES.md): Offered -> Waiting(code, since) -> Joined | TimedOut.
 */
object HouseJoinRules {
    /** The code is good while the TV waits: 15 minutes. */
    const val WAIT_MS = 15 * 60_000L

    /** A new TV is one installed in the last 3 days. */
    const val NEW_TV_MS = 3 * 86_400_000L

    private fun sha(s: String): ByteArray = MessageDigest.getInstance("SHA-256").digest(s.toByteArray(Charsets.UTF_8))

    /** The ntfy topic the phone posts the invite on. */
    fun topic(code: String): String =
        "mcdtv-join-" + sha("jarvis-join|$code").joinToString("") { "%02x".format(it) }.take(24)

    /** The 32-byte key that seals the invite. */
    fun keyBytes(code: String): ByteArray = sha("jarvis-join-key|$code")

    /** A code is exactly 8 digits. */
    fun validCode(code: String): Boolean = code.length == 8 && code.all { it in '0'..'9' }

    /** The house id and key from an invite ([type] "house_invite", [house] "<id>.<key>"), or null when it is not one. */
    fun invite(type: String, house: String): Pair<String, String>? {
        if (type != "house_invite") return null
        val dot = house.indexOf('.')
        if (dot <= 0 || dot == house.length - 1) return null
        return house.substring(0, dot) to house.substring(dot + 1)
    }

    /** Still waiting for the phone? */
    fun waiting(now: Long, startedAt: Long): Boolean = now - startedAt < WAIT_MS

    /** Offer the join screen once, on a new TV, never in the QA run. [installedAt] 0 = not known. */
    fun offer(qa: Boolean, seen: Boolean, installedAt: Long, now: Long): Boolean =
        !qa && !seen && installedAt > 0 && now - installedAt < NEW_TV_MS
}
