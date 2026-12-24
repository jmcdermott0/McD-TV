package com.mcd.tv.data

import java.util.Base64
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** Topic and key vectors made with Node's crypto, the same math as addTv in docs/app/index.html. */
class HouseJoinRulesTest {
    @Test fun topicAndKeyMatchThePhone() {
        assertEquals("mcdtv-join-0f108e8f6e419439b8ce5e55", HouseJoinRules.topic("12345678"))
        assertEquals(
            "dm4HqhKA-lLQ8W_0psTu_t_iJ7AO5ZebxGCoV8goFoE",
            Base64.getUrlEncoder().withoutPadding().encodeToString(HouseJoinRules.keyBytes("12345678")),
        )
    }

    @Test fun anotherCodeAnotherTopic() {
        assertTrue(HouseJoinRules.topic("12345679") != HouseJoinRules.topic("12345678"))
    }

    @Test fun aCodeIsEightDigits() {
        assertTrue(HouseJoinRules.validCode("00000000"))
        assertFalse(HouseJoinRules.validCode("1234567"))
        assertFalse(HouseJoinRules.validCode("123456789"))
        assertFalse(HouseJoinRules.validCode("1234567a"))
        assertFalse(HouseJoinRules.validCode(""))
    }

    @Test fun readsAnInvite() {
        assertEquals("houseid" to "key.with.dots", HouseJoinRules.invite("house_invite", "houseid.key.with.dots"))
    }

    @Test fun anythingElseIsNotAnInvite() {
        assertNull(HouseJoinRules.invite("sync", "houseid.key"))
        assertNull(HouseJoinRules.invite("house_invite", "nodot"))
        assertNull(HouseJoinRules.invite("house_invite", ".key"))
        assertNull(HouseJoinRules.invite("house_invite", "id."))
        assertNull(HouseJoinRules.invite("house_invite", ""))
    }

    @Test fun waitsFifteenMinutes() {
        val t = 1_800_000_000_000L
        assertTrue(HouseJoinRules.waiting(t, t))
        assertTrue(HouseJoinRules.waiting(t + 14 * 60_000L, t))
        assertFalse(HouseJoinRules.waiting(t + 15 * 60_000L, t))
    }

    @Test fun offersOnceOnANewTv() {
        val now = 1_800_000_000_000L
        val day = 86_400_000L
        assertTrue(HouseJoinRules.offer(qa = false, seen = false, installedAt = now - day, now = now))
        assertFalse(HouseJoinRules.offer(qa = false, seen = true, installedAt = now - day, now = now))
        assertFalse(HouseJoinRules.offer(qa = true, seen = false, installedAt = now - day, now = now))
        assertFalse(HouseJoinRules.offer(qa = false, seen = false, installedAt = now - 4 * day, now = now))
        assertFalse(HouseJoinRules.offer(qa = false, seen = false, installedAt = 0, now = now))
    }
}
