package com.mcd.tv.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class VodBufferTest {
    private val mb = 1024L * 1024

    @Test fun oneGigStickGetsTheSmallBuffer() {
        val p = VodBuffer.plan(950 * mb)!!
        assertEquals(48 * 1024 * 1024, p.bytes)
        assertTrue(p.startMs < p.afterStallMs && p.afterStallMs < p.minMs && p.minMs < p.maxMs)
        assertEquals("48 MB", VodBuffer.label(950 * mb))
    }

    /** 1.5 GB and up keep the default: 48 MB would be about 6 s of a 60 Mbps 4K file. */
    @Test fun everyOtherTvKeepsThePlayerDefault() {
        for (ram in listOf(1_450L, 1_900L, 2_900L, 3_800L)) assertNull("$ram MB", VodBuffer.plan(ram * mb))
        assertEquals("default", VodBuffer.label(1_900 * mb))
    }

    @Test fun unknownRamKeepsThePlayerDefault() {
        assertNull(VodBuffer.plan(0))
        assertNull(VodBuffer.plan(-1))
    }
}
