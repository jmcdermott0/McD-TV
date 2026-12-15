package com.mcd.tv.data

import java.security.MessageDigest
import javax.crypto.Mac
import javax.crypto.spec.SecretKeySpec

/**
 * Jarvis Wall keys, made from the house key every TV and phone in the house already has, so nobody types or
 * keeps a Wall key (cloudflare/wall). The web app makes the same keys (docs/app/index.html, `wallKeys`).
 *  - read key   = base64url(HMAC-SHA256(houseKey, "jarvis-wall|read")), first 32 characters. Feed and photos.
 *  - upload key = same with "jarvis-wall|upload". Photo page: add or remove photos, calendar links.
 * The Worker stores only their SHA-256 hashes. Pure (no Android), so unit tests run it on the JVM.
 */
object WallAuth {
    private const val B64U = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_"

    fun b64uEncode(b: ByteArray): String {
        val out = StringBuilder((b.size * 4 + 2) / 3)
        var i = 0
        while (i + 2 < b.size) {
            val n = (b[i].toInt() and 255 shl 16) or (b[i + 1].toInt() and 255 shl 8) or (b[i + 2].toInt() and 255)
            out.append(B64U[n shr 18 and 63]).append(B64U[n shr 12 and 63]).append(B64U[n shr 6 and 63]).append(B64U[n and 63])
            i += 3
        }
        val rest = b.size - i
        if (rest == 1) {
            val n = b[i].toInt() and 255 shl 16
            out.append(B64U[n shr 18 and 63]).append(B64U[n shr 12 and 63])
        } else if (rest == 2) {
            val n = (b[i].toInt() and 255 shl 16) or (b[i + 1].toInt() and 255 shl 8)
            out.append(B64U[n shr 18 and 63]).append(B64U[n shr 12 and 63]).append(B64U[n shr 6 and 63])
        }
        return out.toString()
    }

    /** Null when [s] is not base64 or base64url (padding allowed). */
    fun b64uDecode(s: String): ByteArray? {
        val t = s.trim().trimEnd('=').replace('+', '-').replace('/', '_')
        if (t.length % 4 == 1) return null
        val out = java.io.ByteArrayOutputStream(t.length * 3 / 4)
        var acc = 0
        var bits = 0
        for (ch in t) {
            val v = B64U.indexOf(ch)
            if (v < 0) return null
            acc = acc shl 6 or v
            bits += 6
            if (bits >= 8) {
                bits -= 8
                out.write(acc shr bits and 255)
            }
        }
        return out.toByteArray()
    }

    /** "" when the house key is missing or shorter than 16 bytes (the same rule as ResumeCloud). */
    fun derive(houseKeyB64u: String, label: String): String {
        val key = b64uDecode(houseKeyB64u)?.takeIf { it.size >= 16 } ?: return ""
        val mac = Mac.getInstance("HmacSHA256").apply { init(SecretKeySpec(key, "HmacSHA256")) }
        return b64uEncode(mac.doFinal("jarvis-wall|$label".toByteArray(Charsets.UTF_8))).take(32)
    }

    fun sha256Hex(s: String): String =
        MessageDigest.getInstance("SHA-256").digest(s.toByteArray(Charsets.UTF_8)).joinToString("") { "%02x".format(it) }
}

/**
 * The one-time move of a TV onto the Cloudflare Wall (Wall.ensureReady). Stored in the pref wall_cf_state.
 *  NEW      -> register the house key hashes (POST /api/adopt, proven by the saved old Netlify Wall key)
 *  ADOPTED  -> copy the old site's photos (POST /api/import/photos, 8 per call) until none are left
 *  DONE     terminal
 * Pure: the caller does the network calls and stores the state.
 */
object WallMove {
    enum class State(val pref: String) { NEW(""), ADOPTED("adopted"), DONE("done") }

    sealed class Event {
        object Adopted : Event()                                  // 200 from /api/adopt
        object AdoptRefused : Event()                             // 4xx: no proof (old key gone); try again later
        data class Imported(val copied: Int, val left: Int) : Event()
        object ImportRefused : Event()                            // old site gone or refuses the old key
        object NoOldKey : Event()                                 // this TV never had a Wall key: nothing to copy
    }

    fun of(pref: String): State = State.values().firstOrNull { it.pref == pref } ?: State.NEW

    fun next(s: State, e: Event): State = when (s) {
        State.DONE -> State.DONE
        State.NEW -> when (e) {
            Event.Adopted -> State.ADOPTED
            else -> State.NEW
        }
        State.ADOPTED -> when (e) {
            is Event.Imported -> if (e.left <= 0) State.DONE else State.ADOPTED
            // Another TV may finish the copy; this TV stops asking once the old site can't be used.
            Event.ImportRefused, Event.NoOldKey -> State.DONE
            else -> State.ADOPTED
        }
    }

    /** Keep calling /api/import/photos in this round while it makes progress. */
    fun keepImporting(e: Event.Imported): Boolean = e.left > 0 && e.copied > 0
}
