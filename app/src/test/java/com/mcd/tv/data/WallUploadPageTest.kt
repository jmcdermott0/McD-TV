package com.mcd.tv.data

import org.junit.Assert.assertEquals
import org.junit.Test

class WallUploadPageTest {
    @Test fun configuredAddressIsUsed() {
        assertEquals("https://jarvis-wall.netlify.app/", Wall.uploadPageFor("https://jarvis-wall.netlify.app"))
        assertEquals("https://jarvis-wall.netlify.app/", Wall.uploadPageFor("https://jarvis-wall.netlify.app/"))
        assertEquals("https://my-wall.example.com/", Wall.uploadPageFor("  https://my-wall.example.com///  "))
    }

    @Test fun bareHostGetsHttps() {
        assertEquals("https://jarvis-wall.netlify.app/", Wall.uploadPageFor("jarvis-wall.netlify.app"))
    }

    @Test fun blankFallsBackToDefaultSite() {
        // The Settings QR and Control button must always go somewhere useful.
        assertEquals("https://jarvis-wall.netlify.app/", Wall.uploadPageFor(""))
        assertEquals("https://jarvis-wall.netlify.app/", Wall.uploadPageFor("   "))
        assertEquals(Wall.DEFAULT_UPLOAD_PAGE, Wall.uploadPageFor(""))
    }
}
