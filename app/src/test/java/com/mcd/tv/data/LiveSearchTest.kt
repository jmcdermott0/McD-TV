package com.mcd.tv.data

import org.junit.Assert.assertEquals
import org.junit.Test

/** Live TV search finds a channel however it is typed (the same cases as tools/webtest/live-qa.mjs, "find"). */
class LiveSearchTest {
    private val names = listOf("US| FOX NEWS HD", "US| FOX SPORTS 1 HD", "US| A&E HD", "US| NFL REDZONE", "US| AMC HD", "MX| CANAL FÚTBOL", "US| THE FOX CHANNEL")
    private val index = kotlinx.coroutines.runBlocking { LiveOrganizer.indexFor(names.mapIndexed { i, n -> Channel(n, null, "US| ENTERTAINMENT", "http://h/live/u/p/$i.m3u8", null, n) }) }
    private fun find(q: String, onNow: ((Int) -> String?)? = null) = index.search(q, 200, onNow).map { index.channels[it].name }

    @Test fun wordsInAnyOrder() = assertEquals(listOf("US| FOX NEWS HD"), find("news fox"))
    @Test fun signsAndAccentsDoNotMatter() {
        assertEquals(listOf("US| A&E HD"), find("a and e"))
        assertEquals(listOf("US| A&E HD"), find("A&E"))
        assertEquals(listOf("MX| CANAL FÚTBOL"), find("futbol"))
    }
    @Test fun spacesDoNotMatter() {
        assertEquals(listOf("US| FOX NEWS HD"), find("foxnews"))
        assertEquals(listOf("US| NFL REDZONE"), find("red zone"))
    }
    @Test fun aNameThatStartsWithTheSearchIsFirst() = assertEquals("US| THE FOX CHANNEL", find("fox").last())
    @Test fun aShowFindsItsChannelAfterTheNames() =
        assertEquals(listOf("US| AMC HD"), find("walking dead") { i -> if (index.channels[i].name.contains("AMC")) "The Walking Dead" else "News" })
    @Test fun nothingTypedOrNothingFound() {
        assertEquals(emptyList<String>(), find("  "))
        assertEquals(emptyList<String>(), find("zzzz") { "News" })
    }
}
