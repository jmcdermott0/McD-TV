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

    @Test fun launchTargetsAreExplicitYouTubeAppsOnly() {
        val targets = WallFireplace.launchTargets()
        // Fire TV YouTube (watch URL, then vnd.youtube), then Android/Google TV YouTube.
        // No generic target: with no YouTube app installed that opened Amazon Silk on the
        // Wall TV (2026-12-15); the fireplace must never open in a browser.
        assertEquals(
            listOf(
                "com.amazon.firetv.youtube" to "https://www.youtube.com/watch?v=${WallFireplace.YOUTUBE_ID}",
                "com.amazon.firetv.youtube" to "vnd.youtube:${WallFireplace.YOUTUBE_ID}",
                "com.google.android.youtube.tv" to "https://www.youtube.com/watch?v=${WallFireplace.YOUTUBE_ID}",
                "com.google.android.youtube.tv" to "vnd.youtube:${WallFireplace.YOUTUBE_ID}",
            ),
            targets.map { it.packageName to it.uri },
        )
        assertTrue(targets.all { it.packageName in WallFireplace.YOUTUBE_PACKAGES })
    }

    @Test fun storeTargetsStayInTheAppstore() {
        // OK on the install prompt: Fire TV YouTube's Appstore listing, Appstore package only.
        assertEquals(
            listOf(
                "com.amazon.venezia" to "amzn://apps/android?p=com.amazon.firetv.youtube",
                "com.amazon.venezia" to "market://details?id=com.amazon.firetv.youtube",
            ),
            WallFireplace.storeTargets().map { it.packageName to it.uri },
        )
    }

    @Test fun launchOnceStateLogic() {
        // App opened: calm returned state, never an automatic relaunch.
        assertEquals(WallFireplace.Panel.RETURNED, WallFireplace.afterLaunch(opened = true))
        // No YouTube app could open it: in-app embed fallback.
        assertEquals(WallFireplace.Panel.EMBED, WallFireplace.afterLaunch(opened = false))
        // Embed failed: cached clip.
        assertEquals(WallFireplace.Panel.CLIP, WallFireplace.afterEmbedFailure())
    }

    @Test fun cacheDownloadDecision() {
        assertTrue(WallFireplace.needsDownload(0))
        assertTrue(WallFireplace.needsDownload(WallFireplace.MIN_BYTES - 1))
        assertFalse(WallFireplace.needsDownload(WallFireplace.MIN_BYTES))
        assertFalse(WallFireplace.needsDownload(44_400_091))
    }
}
