package com.mcd.tv.data

import java.io.BufferedWriter
import java.io.File
import java.util.IdentityHashMap
import java.util.zip.GZIPInputStream
import java.util.zip.GZIPOutputStream

/**
 * The last program guide, on this TV's disk: a 1 GB stick needs minutes to download and read a big guide, so after a
 * restart Live TV shows the saved one at once. Like [LiveListCache] it is kept only for Xtream links, holds stream
 * numbers and not addresses, and belongs to one playlist link (GuideCacheTest).
 *
 * Text, gzipped. First line: head, link hash, time, three counts. Then "P" lines (one per programme) and "C" lines
 * (a channel and the numbers of its programmes): copies of a channel share their programmes, on disk and in memory.
 */
internal object GuideCache {
    private const val HEAD = "jarvis-guide-1"

    class Saved(val guide: Map<String, List<Programme>>, val at: Long, val channels: Int, val withId: Int, val listed: Int)

    /** Set once at start (MainActivity). Null in tests and before that: nothing is saved or read. */
    @Volatile var file: File? = null

    private fun keyOf(url: String, channels: Int) = WallAuth.sha256Hex("guide|$url|$channels")
    private fun prefix(x: M3u.Xtream) = "${x.base}/live/${x.user}/${x.pass}/"
    private fun flat(s: String) = s.replace('\t', ' ').replace('\n', ' ').replace('\r', ' ')

    fun pack(x: M3u.Xtream, url: String, s: Saved, out: Appendable) {
        val pre = prefix(x)
        out.append(HEAD).append('\t').append(keyOf(url, s.channels)).append("\t${s.at}\t${s.channels}\t${s.withId}\t${s.listed}\n")
        val seen = IdentityHashMap<Programme, Int>()
        for ((k, list) in s.guide) {
            if (!k.startsWith(pre)) continue
            for (p in list) if (p !in seen) {
                seen[p] = seen.size
                val flags = (if (p.untimed) 1 else 0) + (if (p.live) 2 else 0) + (if (p.rerun) 4 else 0)
                out.append("P\t${p.start}\t${p.end}\t$flags\t").append(flat(p.title)).append('\t').append(flat(p.sub)).append('\t')
                    .append(p.categories.joinToString("|") { flat(it).replace('|', '/') }).append('\t').append(flat(p.desc)).append('\n')
            }
            out.append("C\t").append(k, pre.length, k.length).append('\t').append(list.joinToString(",") { seen.getValue(it).toString() }).append('\n')
        }
        out.append("END\n")
    }

    /** Null for another link's guide, another version, or a file cut short by a power loss. */
    fun unpack(x: M3u.Xtream, url: String, channels: Int, lines: Sequence<String>): Saved? {
        val pre = prefix(x)
        var head: List<String>? = null
        var whole = false
        val all = ArrayList<Programme>()
        val guide = HashMap<String, List<Programme>>()
        for (line in lines) {
            val f = line.split('\t')
            if (head == null) {
                if (f.size != 6 || f[0] != HEAD || f[1] != keyOf(url, channels)) return null
                head = f
            } else when (f[0]) {
                "P" -> {
                    if (f.size != 8) return null
                    val flags = f[3].toIntOrNull() ?: return null
                    all += Programme(
                        f[4], f[1].toLongOrNull() ?: return null, f[2].toLongOrNull() ?: return null, f[7],
                        untimed = flags and 1 != 0, sub = f[5], categories = if (f[6].isEmpty()) emptyList() else f[6].split('|'),
                        live = flags and 2 != 0, rerun = flags and 4 != 0,
                    )
                }
                "C" -> {
                    if (f.size != 3) return null
                    guide[pre + f[1]] = f[2].split(',').map { all.getOrNull(it.toIntOrNull() ?: -1) ?: return null }
                }
                "END" -> whole = true
                else -> return null
            }
        }
        val h = head ?: return null
        if (!whole || guide.isEmpty()) return null
        return Saved(guide, h[2].toLongOrNull() ?: return null, channels, h[4].toIntOrNull() ?: 0, h[5].toIntOrNull() ?: 0)
    }

    fun read(x: M3u.Xtream, url: String, channels: Int): Saved? {
        val f = file ?: return null
        return runCatching {
            if (!f.isFile) null else GZIPInputStream(f.inputStream(), 32 * 1024).bufferedReader().useLines { unpack(x, url, channels, it) }
        }.getOrNull()
    }

    /** Written beside the old file and then swapped in, so a power cut never leaves half a guide. */
    fun write(x: M3u.Xtream, url: String, s: Saved) {
        val f = file ?: return
        val tmp = File(f.path + ".new")
        runCatching {
            BufferedWriter(GZIPOutputStream(tmp.outputStream(), 32 * 1024).writer(), 32 * 1024).use { pack(x, url, s, it) }
            if (!tmp.renameTo(f)) tmp.delete()
        }.onFailure { tmp.delete() }
    }
}
