package com.mcd.tv.data

import java.io.File

/**
 * The last good channel list, on this TV's disk: Live TV opens at once, and still opens when the provider is down.
 * Only lists from the provider's app API are kept (Xtream links). Their stream addresses are rebuilt from the playlist
 * link in Settings, so the file holds stream numbers and names, never the login. One list, for one playlist link.
 */
internal object LiveListCache {
    private const val HEAD = "jarvis-live-1"

    class Saved(val channels: List<Channel>, val userAgent: String, val maxConnections: Int)

    /** Set once at start (MainActivity). Null in tests and before that: nothing is saved or read. */
    @Volatile var file: File? = null

    private fun keyOf(x: M3u.Xtream) = WallAuth.sha256Hex("live|${x.base}|${x.user}|${x.pass}")
    private fun prefix(x: M3u.Xtream) = "${x.base}/live/${x.user}/${x.pass}/"
    private fun flat(s: String?) = s.orEmpty().replace('\t', ' ').replace('\n', ' ').replace('\r', ' ')

    /** The file's text, or null when [channels] did not come from this account's app API or a field carries the password. */
    fun pack(x: M3u.Xtream, channels: List<Channel>, userAgent: String, maxConnections: Int): String? {
        if (channels.isEmpty()) return null
        val pre = prefix(x)
        val sb = StringBuilder(channels.size * 90)
        sb.append(HEAD).append('\t').append(keyOf(x)).append('\t').append(maxConnections).append('\t').append(flat(userAgent)).append('\n')
        for (c in channels) {
            if (!c.url.startsWith(pre)) return null
            // The logo is the one field that is an address: leave out one that has the login in it.
            val logo = c.logo?.takeIf { x.pass.length < 4 || x.pass !in it }
            sb.append(c.url, pre.length, c.url.length).append('\t').append(flat(c.name)).append('\t').append(flat(c.group)).append('\t')
                .append(flat(logo)).append('\t').append(flat(c.tvgId)).append('\n')
        }
        return sb.toString()
    }

    /** Null for another account's list, another version, or a file cut short by a power loss. */
    fun unpack(x: M3u.Xtream, lines: Sequence<String>): Saved? {
        val pre = prefix(x)
        var head: List<String>? = null
        val out = ArrayList<Channel>()
        for (line in lines) {
            val f = line.split('\t')
            if (head == null) {
                if (f.size != 4 || f[0] != HEAD || f[1] != keyOf(x)) return null
                head = f
                continue
            }
            if (f.size != 5 || f[0].isEmpty()) return null
            out += Channel(f[1], f[3].ifEmpty { null }, f[2], pre + f[0], f[4].ifEmpty { null }, f[1])
        }
        val h = head ?: return null
        return if (out.isEmpty()) null else Saved(out, h[3], h[2].toIntOrNull() ?: 0)
    }

    fun read(x: M3u.Xtream): Saved? {
        val f = file ?: return null
        return runCatching { if (f.isFile) f.bufferedReader().useLines { unpack(x, it) } else null }.getOrNull()
    }

    /** Written beside the old file and then swapped in, so a power cut never leaves half a list. */
    fun write(x: M3u.Xtream, channels: List<Channel>, userAgent: String, maxConnections: Int) {
        val f = file ?: return
        val text = pack(x, channels, userAgent, maxConnections) ?: return
        runCatching {
            val tmp = File(f.path + ".new")
            tmp.writeText(text)
            if (!tmp.renameTo(f)) tmp.delete()
        }
    }
}
