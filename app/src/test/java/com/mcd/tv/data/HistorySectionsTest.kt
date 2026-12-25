package com.mcd.tv.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * The History hub's sections on a fixed catalog (HistoryFixtureCatalog). Proves: crime titles such as The
 * Irishman are on no shelf, Ken Burns' documentaries are on Documentaries and Ken Burns, and the hub is
 * built from catalog metadata only, so a profile that has watched nothing sees the same shelves.
 */
class HistorySectionsTest {
    private val cat = HistoryFixtureCatalog
    private val shelves = shelvesOf(cat.ALL, cat.KEN_BURNS_CREDITS)
    private val names = cat.ALL.associate { it.key to it.name }

    /** Shelf id to its keys, in hub order. */
    private fun shelvesOf(pool: List<CatalogTitle>, credits: List<Credit>): Map<String, List<String>> = linkedMapOf(
        HubSection.DOCUMENTARIES.id to HistoryEras.documentaries(pool), HubSection.HISTORY.id to HistoryEras.historyPrograms(pool),
        HubSection.MOVIES.id to HistoryEras.historyMovies(pool), HubSection.KEN_BURNS.id to HistoryEras.kenBurnsOrder(credits, cat.TODAY),
    ) + Era.entries.associate { "era:${it.id}" to HistoryEras.eraShelf(it, pool) }

    private fun onShelves(key: String) = shelves.filterValues { key in it }.keys

    @Test fun crimeTitlesAreOnNoShelf() {
        cat.CRIME.forEach { t ->
            assertEquals("${t.name} is on no shelf", emptySet<String>(), onShelves(t.key))
            assertEquals("${t.name} is left out as crime", "crime", HistoryEras.exclusion(t))
        }
    }

    @Test fun theIrishmanWouldHaveLandedWithoutTheCrimeRule() {
        // Why the rule is needed: History genre, and "john f. kennedy" places it in the Cold War era.
        val irishman = cat.CRIME.first { it.key == "movie:irishman" }
        val r = HistoryEras.classify(irishman)
        assertEquals(listOf(Era.COLD_WAR), r.eras)
        assertTrue(r.presidential)
        assertTrue(HistoryEras.isHistoryProgram(irishman, r))
        assertTrue(HistoryEras.isHistoryMovie(irishman, r))
    }

    @Test fun biopicsAndNonHistoryAreOnNoShelf() {
        cat.NOT_HISTORY.forEach { t -> assertEquals("${t.name} is on no shelf", emptySet<String>(), onShelves(t.key)) }
        listOf("movie:bohemian", "movie:elvis", "movie:fordferrari", "movie:socialnetwork", "movie:amy", "tv:crown").forEach { k ->
            assertEquals(names[k], "biopic", HistoryEras.exclusion(cat.NOT_HISTORY.first { it.key == k }))
        }
    }

    @Test fun exactSectionContents() {
        val expected = linkedMapOf(
            "docs" to EXPECTED_DOCS, "history" to EXPECTED_HISTORY, "movies" to EXPECTED_MOVIES, "kenburns" to EXPECTED_KEN_BURNS,
            "era:founding" to EXPECTED_FOUNDING, "era:civilwar" to EXPECTED_CIVIL_WAR, "era:worldwars" to EXPECTED_WORLD_WARS,
            "era:coldwar" to EXPECTED_COLD_WAR, "era:west" to EXPECTED_WEST,
        )
        assertEquals(expected, shelves.mapValues { (_, keys) -> keys.map { names.getValue(it) } })
    }

    @Test fun aProfileThatWatchedNothingSeesTheSameShelves() {
        // The section rules take only catalog metadata. Feeding the catalog in another order, as a profile
        // with a different TMDB cache would, gives the same shelves.
        assertEquals(shelves, shelvesOf(cat.ALL.reversed(), cat.KEN_BURNS_CREDITS.reversed()))
    }

    @Test fun theHubReadsNoViewingHistory() {
        // Nothing in the hub, its screen or Home's History row may read what a profile watched, liked or favorited.
        val root = File(System.getProperty("jarvis.mainSrc") ?: listOf("src/main/java", "app/src/main/java").first { File(it).isDirectory })
        val files = listOf("com/mcd/tv/data/HistoryHub.kt", "com/mcd/tv/data/HistoryEras.kt", "com/mcd/tv/ui/HistoryScreen.kt").map { File(root, it) }
        val forbidden = listOf(
            "Library.history", "Library.likes", "Library.favorites", "Library.isWatched", "Recommender.moreLikeThis",
            "Recommender.features", "Recommender.forYou", "becauseYouWatched", "moreLike", "eraOrder",
        )
        files.forEach { f ->
            assertTrue("$f exists", f.isFile)
            val code = f.readText()
            forbidden.forEach { w -> assertTrue("${f.name} must not use $w", !code.contains(w)) }
        }
        val home = File(root, "com/mcd/tv/ui/HomeScreen.kt").readText()
        val row = Regex("val historyRow by rememberLoad[^}]*\\}").find(home)?.value ?: ""
        assertTrue("Home's History row found", row.contains("HistoryHub.homeRow()"))
        assertTrue("Home's History row reads no history", listOf("Library", "Recommender").none { row.contains(it) })
    }

    companion object {
        val EXPECTED_DOCS = listOf(
            "The Vietnam War",
            "The Civil War",
            "The War",
            "The Roosevelts: An Intimate History",
            "The West",
            "The American Revolution",
            "Apollo 11",
            "They Shall Not Grow Old",
            "The Central Park Five",
            "Baseball",
            "Country Music",
            "Jazz",
            "World War II in Colour",
        )
        val EXPECTED_HISTORY = listOf(
            "Saving Private Ryan",
            "Oppenheimer",
            "Hidden Figures",
            "Band of Brothers",
            "Lincoln",
            "The Patriot",
            "Glory",
            "Butch Cassidy and the Sundance Kid",
            "The Vietnam War",
            "The Civil War",
            "The Imitation Game",
            "John Adams",
            "Apollo 11",
            "The War",
            "They Shall Not Grow Old",
            "The Roosevelts: An Intimate History",
            "The West",
            "Braveheart",
            "The American Revolution",
            "Vikings",
            "Young Washington",
            "World War II in Colour",
            "Baseball",
        )
        val EXPECTED_MOVIES = listOf(
            "Young Washington",
            "The Patriot",
            "Lincoln",
            "Glory",
            "Saving Private Ryan",
            "Oppenheimer",
            "Hidden Figures",
            "Dunkirk",
            "Butch Cassidy and the Sundance Kid",
            "The Imitation Game",
            "Gladiator",
            "Braveheart",
        )
        val EXPECTED_KEN_BURNS = listOf(
            "The American Revolution",
            "The Vietnam War",
            "The Civil War",
            "The Central Park Five",
            "The War",
            "Baseball",
            "The Roosevelts: An Intimate History",
            "Country Music",
            "Jazz",
            "The West",
        )
        val EXPECTED_FOUNDING = listOf(
            "Young Washington",
            "The American Revolution",
            "John Adams",
            "The Patriot",
        )
        val EXPECTED_CIVIL_WAR = listOf(
            "The Civil War",
            "Lincoln",
            "Glory",
        )
        val EXPECTED_WORLD_WARS = listOf(
            "The War",
            "Band of Brothers",
            "Saving Private Ryan",
            "Oppenheimer",
            "The Roosevelts: An Intimate History",
            "Dunkirk",
            "The Imitation Game",
            "They Shall Not Grow Old",
            "World War II in Colour",
        )
        val EXPECTED_COLD_WAR = listOf(
            "Oppenheimer",
            "The Vietnam War",
            "Hidden Figures",
            "Apollo 11",
        )
        val EXPECTED_WEST = listOf(
            "The West",
            "Unforgiven",
            "Butch Cassidy and the Sundance Kid",
            "3:10 to Yuma",
        )
    }
}
