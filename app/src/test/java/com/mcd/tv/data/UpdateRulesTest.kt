package com.mcd.tv.data

import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** The fixture is GitHub's real answer for release v0.2.268 (December 18, 2026), cut to the fields Jarvis reads. */
class UpdateRulesTest {
    private fun fixture(): String =
        listOf(File("src/test/resources/release-latest-fixture.json"), File("app/src/test/resources/release-latest-fixture.json"))
            .first { it.exists() }.readText()

    @Test fun readsTheRealRelease() {
        val f = UpdateRules.parse(fixture())!!
        assertEquals(268L, f.code)
        assertEquals("0.2.268", f.name)
        assertEquals("https://github.com/jmcdermott0/McD-TV/releases/download/v0.2.268/Jarvis.apk", f.apkUrl)
        assertEquals(8_102_070L, f.bytes)
        assertEquals("af30a7662769d042dc5296a48aa3ae71d70a43acce87f8dc0d0858cc655008eb", f.sha256)
    }

    @Test fun newerOnlyWhenTheCodeIsHigher() {
        val f = UpdateRules.parse(fixture())!!
        assertTrue(UpdateRules.newer(f, 267))
        assertFalse(UpdateRules.newer(f, 268))
        assertFalse(UpdateRules.newer(f, 300))
    }

    @Test fun noVersionTagNoRelease() {
        assertNull(UpdateRules.parse(fixture().replace("\"v0.2.268\"", "\"nightly\"")))
        assertNull(UpdateRules.parse(fixture().replace("\"v0.2.268\"", "\"v0.2.x\"")))
        assertNull(UpdateRules.parse("{}"))
        assertNull(UpdateRules.parse("not json"))
        assertNull(UpdateRules.parse(""))
    }

    @Test fun noJarvisApkNoRelease() {
        assertNull(UpdateRules.parse(fixture().replace("\"Jarvis.apk\"", "\"Other.apk\"")))
        assertNull(UpdateRules.parse("""{"tag_name":"v0.2.300","assets":[]}"""))
        assertNull(UpdateRules.parse("""{"tag_name":"v0.2.300"}"""))
    }

    /** Jarvis installs only its own repo's release files, over https. */
    @Test fun aDownloadFromAnywhereElseIsRefused() {
        val real = "https://github.com/jmcdermott0/McD-TV/releases/download/v0.2.268/Jarvis.apk"
        for (bad in listOf(
            "https://github.com/someone-else/McD-TV/releases/download/v0.2.268/Jarvis.apk",
            "http://github.com/jmcdermott0/McD-TV/releases/download/v0.2.268/Jarvis.apk",
            "https://github.com.evil.example/jmcdermott0/McD-TV/releases/download/v0.2.268/Jarvis.apk",
            "https://example.com/Jarvis.apk",
            "",
        )) assertNull(bad, UpdateRules.parse(fixture().replace(real, bad)))
        // GitHub may answer with the account name in another letter case after a rename.
        assertNotNull(UpdateRules.parse(fixture().replace(real, real.replace("jmcdermott0", "JMcDermott0"))))
    }

    @Test fun aReleaseWithoutADigestStillParses() {
        val f = UpdateRules.parse(fixture().replace("sha256:af30a7662769d042dc5296a48aa3ae71d70a43acce87f8dc0d0858cc655008eb", ""))!!
        assertEquals("", f.sha256)
    }

    @Test fun automaticChecksWaitSixHoursAndForARunningCheck() {
        val t = 1_800_000_000_000L
        assertFalse(UpdateRules.checkDue(t, lastCheck = t - 60_000, running = 0, force = false))
        assertTrue(UpdateRules.checkDue(t, lastCheck = t - UpdateRules.CHECK_EVERY_MS, running = 0, force = false))
        assertFalse(UpdateRules.checkDue(t, lastCheck = 0, running = 1, force = false))
        assertTrue(UpdateRules.checkDue(t, lastCheck = t - 1, running = 1, force = true))
        assertTrue(UpdateRules.checkDue(t, lastCheck = 0, running = 0, force = false)) // first check of this run
    }

    @Test fun aCutDownloadIsNotInstalled() {
        assertTrue(UpdateRules.downloadWhole(expected = 8_102_070, got = 8_102_070))
        assertFalse(UpdateRules.downloadWhole(expected = 8_102_070, got = 4_000_000))
        assertFalse(UpdateRules.downloadWhole(expected = 8_102_070, got = 0))
        assertTrue(UpdateRules.downloadWhole(expected = 0, got = 5))
        assertFalse(UpdateRules.downloadWhole(expected = 0, got = 0))
    }

    /** HandedOver: the button stays off until the installer answers, or for three minutes. */
    @Test fun updateNowComesBackAfterThreeQuietMinutes() {
        val t = 1_800_000_000_000L
        assertFalse(UpdateRules.installWaitOver(t, handedOverAt = 0))
        assertFalse(UpdateRules.installWaitOver(t, handedOverAt = t - 60_000))
        assertTrue(UpdateRules.installWaitOver(t, handedOverAt = t - UpdateRules.INSTALL_WAIT_MS))
    }
}
