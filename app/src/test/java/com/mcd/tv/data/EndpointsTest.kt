package com.mcd.tv.data

import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The repo moved from one GitHub account to another in October 2026, and GitHub Pages does not redirect:
 * the TV's QR code, the install guide and the update check pointed at a dead site until every copy of the
 * old name was changed. These checks fail the build if a copy is left behind after the next move.
 */
class EndpointsTest {
    private fun repoFile(rel: String): File {
        var dir: File? = File(System.getProperty("user.dir")).absoluteFile
        while (dir != null) {
            val f = File(dir, rel)
            if (f.exists()) return f
            dir = dir.parentFile
        }
        throw AssertionError("$rel not found above " + System.getProperty("user.dir"))
    }

    @Test fun everyAddressUsesTheOwner() {
        assertEquals("https://jmcdermott0.github.io/McD-TV/", Endpoints.CONTROL_PAGE)
        assertEquals("jmcdermott0.github.io/McD-TV/get", Endpoints.INSTALL_ADDRESS)
        assertEquals("https://api.github.com/repos/jmcdermott0/McD-TV/releases/latest", Endpoints.LATEST_RELEASE)
        assertEquals("https://jmcdermott0.github.io", Endpoints.WEB_ORIGIN)
    }

    /** The pages and the relay must name the same owner as the app. */
    @Test fun pagesAndRelayNameTheSameOwner() {
        val owner = Endpoints.OWNER.lowercase()
        val get = repoFile("docs/get.html").readText()
        assertTrue(get.contains("github.com/${Endpoints.OWNER}/${Endpoints.REPO}/releases/latest/download/Jarvis.apk"))
        assertTrue(repoFile("docs/install.html").readText().contains(Endpoints.INSTALL_ADDRESS))
        assertTrue(repoFile("cloudflare/relay/src/index.ts").readText().contains("\"${Endpoints.WEB_ORIGIN}\""))
        for (rel in listOf("docs/get.html", "docs/install.html", "docs/index.html", "docs/app/index.html", "README.md", "SETUP.md", "HANDOFF.md")) {
            val text = repoFile(rel).readText().lowercase()
            // Any github.io or github.com/<account>/McD-TV address in these files must be the owner's.
            Regex("""([a-z0-9-]+)\.github\.io/mcd-tv""").findAll(text).forEach { assertEquals("$rel names another Pages site", owner, it.groupValues[1]) }
            Regex("""github\.com/([a-z0-9-]+)/mcd-tv""").findAll(text).forEach { assertEquals("$rel names another repo", owner, it.groupValues[1]) }
        }
    }

    @Test fun oneRelayAndNoNetlify() {
        assertEquals(listOf("${Endpoints.RELAY}/iptv"), Endpoints.IPTV_RELAYS)
        assertFalse(Endpoints.RELAY.contains("netlify"))
        assertFalse(Endpoints.WALL.contains("netlify"))
    }
}
