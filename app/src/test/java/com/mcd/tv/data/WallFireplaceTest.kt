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

    @Test fun embedIsOfficialAutoplayWithSoundNoControls() {
        val url = WallFireplace.embedUrl()
        assertTrue(url.startsWith("https://www.youtube.com/embed/${WallFireplace.YOUTUBE_ID}?"))
        assertTrue("autoplay=1" in url)
        assertTrue("mute=0" in url) // crackle audio on by default (John, 2026-12-15)
        assertTrue("controls=0" in url)
        assertTrue("playsinline=1" in url)
        assertTrue(WallFireplace.AUDIO_ON)
    }

    @Test fun embedHtmlUnmutesPlaysAndReportsBack() {
        val html = WallFireplace.embedHtml()
        assertTrue(WallFireplace.YOUTUBE_ID in html)
        assertTrue("https://www.youtube.com/iframe_api" in html)
        assertTrue("unMute()" in html)
        assertTrue("playVideo()" in html)
        assertTrue("mute:0" in html)
        assertFalse("mute:1" in html)
        // The bridge is how a dead stream triggers the cached-clip fallback.
        assertTrue("JarvisFireplace.onPlaying()" in html)
        assertTrue("JarvisFireplace.onError" in html)
    }

    @Test fun signInUrlIsGooglesOwnPage() {
        assertTrue(WallFireplace.SIGN_IN_URL.startsWith("https://accounts.google.com/"))
        assertTrue("service=youtube" in WallFireplace.SIGN_IN_URL)
    }

    @Test fun signedInFromCookies() {
        assertTrue(WallFireplace.signedInFromCookies("SAPISID=abc; PREF=tz=UTC"))
        assertTrue(WallFireplace.signedInFromCookies("VISITOR_INFO1_LIVE=x; __Secure-3PSID=abc"))
        assertTrue(WallFireplace.signedInFromCookies("SID=abc"))
        // Anonymous visitor cookies are not a sign-in.
        assertFalse(WallFireplace.signedInFromCookies("VISITOR_INFO1_LIVE=x; PREF=tz=UTC; YSC=y"))
        assertFalse(WallFireplace.signedInFromCookies("SAPISID="))
        assertFalse(WallFireplace.signedInFromCookies(""))
        assertFalse(WallFireplace.signedInFromCookies(null))
        // A cookie whose name merely contains a login name does not count.
        assertFalse(WallFireplace.signedInFromCookies("XSAPISID=abc"))
    }

    @Test fun cacheDownloadDecision() {
        assertTrue(WallFireplace.needsDownload(0))
        assertTrue(WallFireplace.needsDownload(WallFireplace.MIN_BYTES - 1))
        assertFalse(WallFireplace.needsDownload(WallFireplace.MIN_BYTES))
        assertFalse(WallFireplace.needsDownload(44_400_091))
    }
}
