package com.mcd.tv.data

import kotlin.coroutines.AbstractCoroutineContextElement
import kotlin.coroutines.CoroutineContext

/**
 * What the Kids profile may see (J, December 25, 2026): movies with a US rating of G or PG, shows in TMDB's Kids
 * genre, nothing without a rating. Pure, tested by KidsRuleTest; the phone app has the same rule (KIDS in core.js).
 *
 * [Tmdb] applies it to every list and to the title page itself, so a new screen is covered without its own check.
 */
object KidsRule {
    const val KIDS_GENRE = 10762
    /** Movie genres offered on the Kids profile. */
    val GENRES = setOf(16, 10751, 12, 35, 14)
    const val BLOCKED = "This title is not on the Kids profile."
    private val RATINGS = setOf("G", "PG")

    /**
     * [certifications] = every US rating TMDB lists for the movie (one per release). Blank and NR entries say
     * nothing. At least one real rating is needed, and all of them must be G or PG.
     */
    fun movieOk(certifications: List<String>): Boolean {
        val real = certifications.map { it.trim().uppercase() }.filter { it.isNotEmpty() && it != "NR" }
        return real.isNotEmpty() && real.all { it in RATINGS }
    }

    fun showOk(genreIds: Collection<Int>): Boolean = KIDS_GENRE in genreIds

    /** A TMDB discover request limited to what Kids may see. "G|PG" leaves unrated movies out; "lte PG" does not. */
    fun discoverParams(type: String, params: Map<String, String>): Map<String, String> {
        val p = params.toMutableMap()
        if (type == "movie") {
            p.remove("certification.lte")
            p["certification_country"] = "US"
            p["certification"] = "G|PG"
        } else {
            // A comma means "and". An "or" list (a|b) cannot be mixed with it, so Kids alone stays.
            val g = p["with_genres"].orEmpty()
            p["with_genres"] = when {
                g.isBlank() || '|' in g -> "$KIDS_GENRE"
                g.split(',').any { it.trim() == "$KIDS_GENRE" } -> g
                else -> "$g,$KIDS_GENRE"
            }
        }
        return p
    }
}

/**
 * Put in a coroutine's context by code that builds a catalog every profile shares (the Holiday shelf, starter
 * favorites), so a build that happens to run on the Kids profile does not store a cut-down list for everyone.
 * Such a catalog is filtered when the Kids profile reads it ([Tmdb.forKids]).
 */
object SharedCatalog : AbstractCoroutineContextElement(Key) {
    object Key : CoroutineContext.Key<SharedCatalog>
}
