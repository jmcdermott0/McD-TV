package com.mcd.tv.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class TvLinkTest {
    private val device = "vat3xhk8pq2mzr7wd4nb9c"
    private val relayId = "k7mq2wzr9xdp4nbvh3ct8e"
    private val relayKey = "Qm9vX2hhc2hfa2V5X2Zvcl90ZXN0c19vbmx5XzEyMzQ" // 43 chars, base64url
    private val ts = 1_792_180_800_000L // Oct 16 2026

    @Test
    fun carriesTheLink() {
        val m = TvLink.message(device, "Fire TV", relayId, relayKey, ts)
        assertEquals("tv_link", m.getString("type"))
        assertEquals("$relayId.$relayKey", m.getString("link"))
        assertEquals(device, m.getString("from"))
        assertEquals("Fire TV", m.getString("name"))
        assertEquals(ts, m.getLong("ts"))
    }

    @Test
    fun carriesWhoTheTvIs() {
        val who = TvLink.Who(label = " Office TV ", platform = "Fire TV", maker = "Amazon", model = "AFTHY7ABBA", version = "0.2.192")
        val m = TvLink.message(device, "Office TV", relayId, relayKey, ts, who)
        assertEquals("Office TV", m.getString("label"))
        assertEquals("AFTHY7ABBA", m.getString("model"))
        assertEquals("0.2.192", m.getString("version"))
        assertEquals("Fire TV", m.getString("platform"))
        assertEquals("Amazon", m.getString("maker"))
    }

    @Test
    fun newLabelChangesSignature() {
        val plain = TvLink.signature(relayId)
        assertEquals(plain, TvLink.signature(relayId, ""))
        assertEquals(plain, TvLink.signature(relayId, "   "))
        assertNotEquals(plain, TvLink.signature(relayId, "The Wall"))
        assertEquals(TvLink.signature(relayId, "The Wall"), TvLink.signature(relayId, " The  Wall "))
    }

    @Test
    fun trimsLongName() {
        val long = "  Living Room Fire TV Stick 4K Max (2nd gen) upstairs  "
        assertEquals("Living Room Fire TV Stick 4K Max (2nd ge", TvLink.message(device, long, relayId, relayKey, ts).getString("name"))
    }

    @Test
    fun replyTimer() {
        assertTrue(TvLink.replyDue(ts, 0L))
        assertFalse(TvLink.replyDue(ts + 5_000L, ts))
        assertFalse(TvLink.replyDue(ts + 19_999L, ts))
        assertTrue(TvLink.replyDue(ts + 20_000L, ts))
    }

    @Test
    fun announceTimer() {
        val sig = TvLink.signature(relayId)
        val hour = 60 * 60_000L
        assertTrue(TvLink.announceDue(sig, "", ts, 0L)) // never announced
        assertFalse(TvLink.announceDue(sig, sig, ts + 2 * hour, ts))
        assertFalse(TvLink.announceDue(sig, sig, ts + 11 * hour, ts))
        assertTrue(TvLink.announceDue(sig, sig, ts + 11 * hour + 1, ts))
        assertTrue(TvLink.announceDue(TvLink.signature("m3pq8wzr2xdk4nbvh7ct9f"), sig, ts + 60_000L, ts)) // new link
    }

    @Test
    fun signatureIsShortAndStable() {
        val sig = TvLink.signature(relayId)
        assertEquals(12, sig.length)
        assertTrue(sig.matches(Regex("[0-9a-f]{12}")))
        assertEquals(sig, TvLink.signature(relayId))
        assertNotEquals(sig, TvLink.signature("m3pq8wzr2xdk4nbvh7ct9f"))
        assertFalse(sig.contains(relayId))
    }
}
