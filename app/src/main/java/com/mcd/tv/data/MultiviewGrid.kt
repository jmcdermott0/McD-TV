package com.mcd.tv.data

/**
 * Multiview's layouts: how many tiles, where each goes, which one an arrow press reaches, and which tiles hold a
 * stream when the provider allows fewer streams than there are tiles. Pure (MultiviewGridTest).
 */
object MultiviewGrid {
    /** One big tile on the left with three small ones beside it. The other layouts are their tile count: 1, 2, 4. */
    const val BIG = 5
    const val MAX_TILES = 4

    enum class Dir { LEFT, RIGHT, UP, DOWN }

    class Rect(val x: Float, val y: Float, val w: Float, val h: Float)

    fun tiles(layout: Int): Int = if (layout == BIG) 4 else layout

    /** A saved layout, or 4 for a value this version does not know. */
    fun known(layout: Int): Int = if (layout == 1 || layout == 2 || layout == BIG) layout else 4

    fun rect(i: Int, layout: Int, w: Float, h: Float, gap: Float): Rect = when (layout) {
        1 -> Rect(0f, 0f, w, h)
        2 -> {
            val tw = (w - gap) / 2
            val th = (tw * 9f / 16f).coerceAtMost(h)
            Rect(if (i == 0) 0f else tw + gap, (h - th) / 2, tw, th)
        }
        BIG -> {
            // The small tiles take a third of the height each, but never more than a third of the width.
            val sw = ((h - 2 * gap) / 3 * 16f / 9f).coerceAtMost((w - gap) / 3)
            val sh = sw * 9f / 16f
            val bw = w - gap - sw
            val bh = (bw * 9f / 16f).coerceAtMost(h)
            val top = (h - 3 * sh - 2 * gap) / 2
            if (i == 0) Rect(0f, (h - bh) / 2, bw, bh) else Rect(bw + gap, top + (i - 1) * (sh + gap), sw, sh)
        }
        else -> {
            val tw = (w - gap) / 2
            val th = (h - gap) / 2
            Rect(if (i % 2 == 0) 0f else tw + gap, if (i / 2 == 0) 0f else th + gap, tw, th)
        }
    }

    /** The tile an arrow press goes to from [sel] (the same tile when there is none that way). */
    fun move(sel: Int, layout: Int, d: Dir): Int = when (layout) {
        2 -> when (d) { Dir.LEFT -> 0; Dir.RIGHT -> 1; else -> sel }
        BIG -> when (d) {
            Dir.LEFT -> 0
            Dir.RIGHT -> if (sel == 0) 2 else sel
            Dir.UP -> if (sel > 1) sel - 1 else sel
            Dir.DOWN -> if (sel in 1..2) sel + 1 else sel
        }
        4 -> when (d) {
            Dir.LEFT -> sel / 2 * 2
            Dir.RIGHT -> sel / 2 * 2 + 1
            Dir.UP -> sel % 2
            Dir.DOWN -> 2 + sel % 2
        }
        else -> 0
    }

    /**
     * The channels that play now; the rest wait, paused, with no connection open. [shown]: the tiles' channels in tile
     * order. [recent]: channels in the order they were last asked for, newest first (the one with the sound leads).
     * [max]: how many streams the account allows (0 = not told: all play).
     */
    fun streaming(shown: List<String>, recent: List<String>, max: Int): Set<String> =
        if (max <= 0 || shown.size <= max) shown.toSet()
        else (recent.filter { it in shown } + shown).distinct().take(max).toSet()
}
