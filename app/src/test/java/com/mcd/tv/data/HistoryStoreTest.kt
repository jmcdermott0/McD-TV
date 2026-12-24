package com.mcd.tv.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class HistoryStoreTest {
    @Test fun onlyHistoryAndEpisodeProgressAreHot() {
        assertTrue(HistoryStore.hot("lib_history@p1"))
        assertTrue(HistoryStore.hot("lib_episodes@p3"))
        assertFalse(HistoryStore.hot("lib_history")) // before profiles: migrateToProfiles renames it first
        assertFalse(HistoryStore.hot("lib_favorites@p1"))
        assertFalse(HistoryStore.hot("live_favorites@p1"))
        assertFalse(HistoryStore.hot("m3u_url"))
    }

    @Test fun firstRunCopiesEveryProfileAndClearsTheMainFile() {
        val main = mapOf(
            "lib_history@p1" to "[1]", "lib_history@p2" to "[2]", "lib_episodes@p1" to "{}",
            "lib_favorites@p1" to "[]", "m3u_url" to "http://x", "play_intro" to true,
        )
        val move = HistoryStore.plan(main, emptySet())
        assertEquals(mapOf("lib_history@p1" to "[1]", "lib_history@p2" to "[2]", "lib_episodes@p1" to "{}"), move.copy)
        assertEquals(setOf("lib_history@p1", "lib_history@p2", "lib_episodes@p1"), move.remove)
    }

    /** A move that was cut short after the copy: the copy already made stays (it may hold newer saves). */
    @Test fun aKeyAlreadyMovedIsNotOverwritten() {
        val move = HistoryStore.plan(mapOf("lib_history@p1" to "[old]", "lib_episodes@p1" to "{}"), setOf("lib_history@p1"))
        assertEquals(mapOf("lib_episodes@p1" to "{}"), move.copy)
        assertEquals(setOf("lib_history@p1", "lib_episodes@p1"), move.remove)
    }

    @Test fun nothingToDoAfterTheMove() {
        val move = HistoryStore.plan(mapOf("m3u_url" to "http://x"), setOf("lib_history@p1"))
        assertTrue(move.copy.isEmpty())
        assertTrue(move.remove.isEmpty())
    }

    @Test fun aValueThatIsNotTextIsLeftAlone() {
        val move = HistoryStore.plan(mapOf("lib_history@p1" to 7), emptySet())
        assertTrue(move.copy.isEmpty())
        assertTrue(move.remove.isEmpty())
    }
}
