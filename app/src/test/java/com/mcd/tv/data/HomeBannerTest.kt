package com.mcd.tv.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class HomeGameTest {
    private val now = 1_800_000_000_000L
    private fun team(nick: String, abbr: String, score: String = "") =
        TeamLine(id = abbr, name = "City $nick", short = nick, abbr = abbr, nickname = nick, location = "City", logo = null, score = score, record = "")
    private fun game(id: String, league: League, state: String, home: TeamLine, away: TeamLine, startIn: Long = 0, detail: String = "", tbd: Boolean = false) =
        Game(id = id, league = league, state = state, detail = detail, startMs = now + startIn, timeTbd = tbd, home = home, away = away, broadcasts = listOf("FOX"))
    private val eagles = FavoriteTeam(League.NFL, "Eagles")
    private val flyers = FavoriteTeam(League.NHL, "Flyers")
    private val teams = listOf(eagles, flyers)
    private fun sched(league: League, vararg g: Game) = Schedule(league, g.toList(), null, now)
    private fun hits(vararg idx: Int) = GameChannels(idx.map { ChannelHit(it, 100, "test") })

    private val live = game("1", League.NFL, "in", team("Cowboys", "DAL", "17"), team("Eagles", "PHI", "24"), detail = "Q3 8:42")
    private val soon = game("2", League.NHL, "pre", team("Flyers", "PHI"), team("Rangers", "NYR"), startIn = 12 * 60_000L)
    private val later = game("3", League.NHL, "pre", team("Flyers", "PHI"), team("Bruins", "BOS"), startIn = 3 * 3_600_000L)
    private val notMine = game("4", League.NFL, "in", team("Giants", "NYG"), team("Bears", "CHI"))
    private val done = game("5", League.NFL, "post", team("Eagles", "PHI"), team("Commanders", "WSH"), startIn = -4 * 3_600_000L)

    @Test fun liveFirstThenStartingSoonNothingElse() {
        val c = HomeBanner.candidates(listOf(sched(League.NFL, notMine, live, done), sched(League.NHL, later, soon)), teams, now)
        assertEquals(listOf("1", "2"), c.map { it.id })
    }

    @Test fun aGameWithNoStartTimeOrAlreadyPastIsNotSoon() {
        val tbd = game("6", League.NHL, "pre", team("Flyers", "PHI"), team("Devils", "NJ"), startIn = 5 * 60_000L, tbd = true)
        val late = game("7", League.NHL, "pre", team("Flyers", "PHI"), team("Devils", "NJ"), startIn = -10 * 60_000L)
        assertTrue(HomeBanner.candidates(listOf(sched(League.NHL, tbd, late)), teams, now).isEmpty())
    }

    @Test fun theFavoriteTeamComesFirstWhetherHomeOrAway() {
        val b = HomeBanner.pick(listOf(live), mapOf(live.key to hits(42, 7)), teams)!!
        assertEquals("Eagles vs Cowboys", HomeBanner.headline(b))
        assertEquals(42, b.channel)
        assertEquals("24", b.mine.score)
        assertEquals("YOUR TEAM · NFL · FOX · WZDX 54", HomeBanner.meta(b, " WZDX 54 "))
        assertEquals("Q3 8:42", HomeBanner.status(b, now))
        val h = HomeBanner.pick(listOf(soon), mapOf(soon.key to hits(3)), teams)!!
        assertEquals("Flyers vs Rangers", HomeBanner.headline(h))
        assertEquals("Starts in 12 min", HomeBanner.status(h, now))
        assertEquals("Starting now", HomeBanner.status(h, now + 12 * 60_000L))
    }

    /** A game no channel in the playlist carries gets no banner; the next one that has a channel does. */
    @Test fun noChannelNoBanner() {
        assertNull(HomeBanner.pick(listOf(live), emptyMap(), teams))
        assertNull(HomeBanner.pick(listOf(live), mapOf(live.key to hits()), teams))
        assertEquals("2", HomeBanner.pick(listOf(live, soon), mapOf(soon.key to hits(9)), teams)!!.game.id)
    }

    @Test fun noFavoriteTeamsNoCandidates() {
        assertTrue(HomeBanner.candidates(listOf(sched(League.NFL, live)), emptyList(), now).isEmpty())
    }

    /** One schedule request per league, and only for leagues that can have a game. */
    @Test fun onlyLeaguesInSeasonWithAFavoriteAndNotHidden() {
        val month = (1..12).first { League.NFL.inSeason(it) && League.NHL.inSeason(it) }
        assertEquals(listOf(League.NFL, League.NHL), HomeBanner.leagues(teams + FavoriteTeam(League.NFL, "Giants"), month))
        assertEquals(listOf(League.NHL), HomeBanner.leagues(teams, month, hidden = setOf(League.NFL)))
        val off = (1..12).firstOrNull { !League.NFL.inSeason(it) }
        if (off != null) assertTrue(League.NFL !in HomeBanner.leagues(teams, off))
    }

    @Test fun looksAgainSoonerWhileAGameIsOn() {
        assertEquals(60_000L, HomeBanner.recheckMs(showing = true))
        assertEquals(600_000L, HomeBanner.recheckMs(showing = false))
    }
}
