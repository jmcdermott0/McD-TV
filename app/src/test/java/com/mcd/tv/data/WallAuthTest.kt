package com.mcd.tv.data

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** Vectors made with Node's crypto (the same math as the web app and cloudflare/tests/wall.test.mjs). */
class WallAuthTest {
    private val houseKey = "AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8" // bytes 0..31

    @Test fun derivesTheSameKeysAsTheWebApp() {
        assertEquals("iNY_1YH9x-TT_HFg2j9viCQVPApsEPob", WallAuth.derive(houseKey, "read"))
        assertEquals("Wzu7eYuX9hqEvJovlpQ_hgDXaKT_7jxp", WallAuth.derive(houseKey, "upload"))
        assertEquals("7ba3df279497117bff2e498ec30b6696e6f4aaf5e58e972c3478cf8e9bc5d46e", WallAuth.sha256Hex("iNY_1YH9x-TT_HFg2j9viCQVPApsEPob"))
    }

    @Test fun noHouseKeyNoDerivedKey() {
        assertEquals("", WallAuth.derive("", "read"))
        assertEquals("", WallAuth.derive("AAECAwQFBgc", "read")) // 8 bytes: too short
        assertEquals("", WallAuth.derive("not base64 !", "read"))
    }

    @Test fun base64urlRoundTrip() {
        assertEquals("-_8B", WallAuth.b64uEncode(byteArrayOf(0xfb.toByte(), 0xff.toByte(), 0x01)))
        assertEquals("-w", WallAuth.b64uEncode(byteArrayOf(0xfb.toByte())))
        assertEquals("-_8", WallAuth.b64uEncode(byteArrayOf(0xfb.toByte(), 0xff.toByte())))
        assertArrayEquals(ByteArray(32) { it.toByte() }, WallAuth.b64uDecode(houseKey))
        assertArrayEquals(ByteArray(32) { it.toByte() }, WallAuth.b64uDecode("AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8="))
        assertNull(WallAuth.b64uDecode("A"))
    }

    @Test fun moveGoesNewAdoptedDone() {
        var s = WallMove.of("")
        assertEquals(WallMove.State.NEW, s)
        s = WallMove.next(s, WallMove.Event.AdoptRefused)
        assertEquals(WallMove.State.NEW, s)
        s = WallMove.next(s, WallMove.Event.Adopted)
        assertEquals(WallMove.State.ADOPTED, s)
        assertEquals(s, WallMove.of(s.pref))
        val part = WallMove.Event.Imported(copied = 8, left = 12)
        assertTrue(WallMove.keepImporting(part))
        s = WallMove.next(s, part)
        assertEquals(WallMove.State.ADOPTED, s)
        assertFalse(WallMove.keepImporting(WallMove.Event.Imported(copied = 0, left = 3)))
        s = WallMove.next(s, WallMove.Event.Imported(copied = 4, left = 0))
        assertEquals(WallMove.State.DONE, s)
        assertEquals(WallMove.State.DONE, WallMove.next(s, WallMove.Event.AdoptRefused))
    }

    @Test fun oldSiteGoneEndsTheCopy() {
        assertEquals(WallMove.State.DONE, WallMove.next(WallMove.State.ADOPTED, WallMove.Event.ImportRefused))
        assertEquals(WallMove.State.DONE, WallMove.next(WallMove.State.ADOPTED, WallMove.Event.NoOldKey))
        assertEquals(WallMove.State.NEW, WallMove.next(WallMove.State.NEW, WallMove.Event.ImportRefused))
    }
}
