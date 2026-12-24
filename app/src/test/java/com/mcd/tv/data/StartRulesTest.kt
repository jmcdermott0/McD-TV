package com.mcd.tv.data

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class StartRulesTest {
    private val now = 1_800_000_000_000L

    @Test fun reopensAfterItsOwnUpdate() {
        assertTrue(StartRules.reopenAfterUpdate(now - 90_000, now))
        assertTrue(StartRules.reopenAfterUpdate(now, now))
        assertTrue(StartRules.reopenAfterUpdate(now - StartRules.SELF_UPDATE_WINDOW_MS, now))
    }

    /** An adb install from McD-Server, or Downloader: Jarvis did not start it, so it stays closed. */
    @Test fun staysClosedAfterAnInstallFromOutside() {
        assertFalse(StartRules.reopenAfterUpdate(0, now))
        assertFalse(StartRules.reopenAfterUpdate(now - StartRules.SELF_UPDATE_WINDOW_MS - 1, now))
        assertFalse(StartRules.reopenAfterUpdate(now - 3 * 24 * 3600_000L, now))
    }

    /** A clock that went backwards (TV without network time at start) does not count as a fresh self-update. */
    @Test fun aMarkerFromTheFutureDoesNotCount() {
        assertFalse(StartRules.reopenAfterUpdate(now + 60_000, now))
    }

    @Test fun aQuietLaunchSkipsTheIntro() {
        assertTrue(StartRules.playIntro(introSetting = true, quietLaunch = false))
        assertFalse(StartRules.playIntro(introSetting = true, quietLaunch = true))
        assertFalse(StartRules.playIntro(introSetting = false, quietLaunch = false))
    }

    @Test fun onlyAWallTvOpensAtBoot() {
        assertTrue(StartRules.openAtBoot(wallStart = true))
        assertFalse(StartRules.openAtBoot(wallStart = false))
    }
}
