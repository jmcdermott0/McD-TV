package com.mcd.tv.data

import com.mcd.tv.data.MultiviewGrid.BIG
import com.mcd.tv.data.MultiviewGrid.Dir
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class MultiviewGridTest {
    /** Full screen, and the narrower area beside the options panel. */
    @Test fun tilesStayOnScreenAndNeverOverlap() {
        for (w in listOf(960f, 640f)) for (layout in listOf(1, 2, 4, BIG)) {
            val r = List(MultiviewGrid.tiles(layout)) { MultiviewGrid.rect(it, layout, w, 540f, 6f) }
            for (a in r) assertTrue("$layout $w", a.x >= 0 && a.y >= -0.01f && a.x + a.w <= w + 0.01f && a.y + a.h <= 540.01f && a.w > 0 && a.h > 0)
            for (i in r.indices) for (j in 0 until i) {
                val a = r[i]; val b = r[j]
                assertTrue("$layout $w $i $j", a.x + a.w <= b.x + 0.01f || b.x + b.w <= a.x + 0.01f || a.y + a.h <= b.y + 0.01f || b.y + b.h <= a.y + 0.01f)
            }
        }
    }

    @Test fun theBigTileIsAtLeastTwiceAsWide() {
        val big = MultiviewGrid.rect(0, BIG, 960f, 540f, 6f)
        assertTrue(big.w >= 2 * MultiviewGrid.rect(1, BIG, 960f, 540f, 6f).w)
    }

    @Test fun everyTileCanBeReached() {
        for (layout in listOf(1, 2, 4, BIG)) {
            val seen = hashSetOf(0)
            repeat(6) { for (s in seen.toList()) for (d in Dir.values()) seen += MultiviewGrid.move(s, layout, d) }
            assertEquals((0 until MultiviewGrid.tiles(layout)).toSet(), seen)
        }
    }

    @Test fun aSavedLayoutFromAnotherVersionIsFour() {
        assertEquals(4, MultiviewGrid.known(9))
        assertEquals(BIG, MultiviewGrid.known(BIG))
    }

    @Test fun theGuidePreviewNeverTakesTheOnlyStreamByItself() {
        assertTrue(!GuidePreviewRule.shows("auto", 1))
        assertTrue(!GuidePreviewRule.shows("auto", 0))
        assertTrue(GuidePreviewRule.shows("auto", 2))
        assertTrue(GuidePreviewRule.shows("on", 1))
        assertTrue(!GuidePreviewRule.shows("off", 4))
        assertEquals(listOf("on", "off", "auto"), listOf("auto", "on", "off").map(GuidePreviewRule::next))
    }

    @Test fun onlyAsManyStreamsAsTheAccountAllows() {
        val four = listOf("a", "b", "c", "d")
        assertEquals(setOf("c"), MultiviewGrid.streaming(four, listOf("c", "a"), 1))
        assertEquals(setOf("c", "a"), MultiviewGrid.streaming(four, listOf("c", "a"), 2))
        assertEquals(setOf("a", "b"), MultiviewGrid.streaming(four, emptyList(), 2))
        assertEquals(setOf("b"), MultiviewGrid.streaming(four, listOf("gone", "b"), 1))
        assertEquals(four.toSet(), MultiviewGrid.streaming(four, listOf("c"), 0))
        assertEquals(four.toSet(), MultiviewGrid.streaming(four, listOf("c"), 4))
    }
}
