package com.mcd.tv.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class WallFireplaceTest {
    @Test fun knownModesSurvive() {
        assertEquals("", WallFireplace.cleanMode(""))
        assertEquals("photos", WallFireplace.cleanMode("photos"))
        assertEquals("fireplace", WallFireplace.cleanMode("fireplace"))
        assertEquals("fireplace", WallFireplace.cleanMode(" Fireplace "))
    }

    @Test fun unknownModesFallBackToPhotosAndCalendar() {
        // A mode from a newer app version, or junk, must never wedge an older Wall.
        assertEquals("", WallFireplace.cleanMode("aquarium"))
        assertEquals("", WallFireplace.cleanMode(null))
        assertEquals("", WallFireplace.cleanMode("  "))
    }

    @Test fun labels() {
        assertEquals("Photos and calendar", WallFireplace.label(""))
        assertEquals("Photos only", WallFireplace.label("photos"))
        assertEquals("Fireplace", WallFireplace.label("fireplace"))
        assertEquals("Photos and calendar", WallFireplace.label("junk"))
    }

    @Test fun fireplaceDetection() {
        assertTrue(WallFireplace.isFireplace("fireplace"))
        assertFalse(WallFireplace.isFireplace("photos"))
        assertFalse(WallFireplace.isFireplace(""))
        assertFalse(WallFireplace.isFireplace(null))
    }

    @Test fun cacheDownloadDecision() {
        assertTrue(WallFireplace.needsDownload(0))
        assertTrue(WallFireplace.needsDownload(WallFireplace.MIN_BYTES - 1))
        assertFalse(WallFireplace.needsDownload(WallFireplace.MIN_BYTES))
        assertFalse(WallFireplace.needsDownload(44_400_091))
    }
}
