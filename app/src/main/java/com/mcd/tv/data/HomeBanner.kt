package com.mcd.tv.data

/**
 * The game banner at the top of Home (design board "Main", November 2026): a favorite team's game that is live,
 * or starts within half an hour, and that a channel in the playlist carries. Pure (HomeGameTest); the banner in
 * ui/HomeScreen.kt draws it and opens the channel.
 */
object HomeBanner {
    /** A game shows on Home this long before it starts. */
    const val SOON_MS = 30 * 60_000L

    /** [mine]: the favorite team's side; [other]: its opponent. [channel]: index into the playlist's LiveIndex. */
    data class Pick(val game: Game, val mine: TeamLine, val other: TeamLine, val channel: Int)

    /** Leagues worth one schedule request each: in season this month, with a favorite team, not hidden by the profile. */
    fun leagues(teams: List<FavoriteTeam>, month: Int, hidden: Set<League> = emptySet()): List<League> =
        teams.map { it.league }.distinct().filter { it.inSeason(month) && it !in hidden }

    /** Favorite-team games that are live or start within [SOON_MS], live first, then by start time. */
    fun candidates(schedules: Collection<Schedule>, teams: List<FavoriteTeam>, now: Long): List<Game> =
        MyTeams.collect(schedules, teams).filter { it.live || (it.state == "pre" && !it.timeTbd && it.startMs - now in 0..SOON_MS) }

    /**
     * The first candidate that has a channel. [channels]: GameMatcher.match on [candidates], by game key.
     * A game no channel carries gets no banner: a banner that opens nothing is worse than none.
     */
    fun pick(candidates: List<Game>, channels: Map<String, GameChannels>, teams: List<FavoriteTeam>): Pick? {
        for (g in candidates) {
            val ch = channels[g.key]?.items?.firstOrNull() ?: continue
            val homeIsMine = teams.any { it.league == g.league && it.matches(g.home) }
            return Pick(g, if (homeIsMine) g.home else g.away, if (homeIsMine) g.away else g.home, ch)
        }
        return null
    }

    /** "Eagles vs Cowboys": the favorite team first. */
    fun headline(b: Pick): String = "${short(b.mine)} vs ${short(b.other)}"

    private fun short(t: TeamLine): String = t.nickname.ifBlank { t.short }.ifBlank { t.name }

    /** "YOUR TEAM · NFL · FOX · <channel name>". */
    fun meta(b: Pick, channelName: String): String =
        listOf("YOUR TEAM", b.game.league.name, b.game.broadcasts.firstOrNull().orEmpty(), channelName.trim())
            .filter { it.isNotBlank() }.joinToString(" · ")

    /** Live: ESPN's short status ("Q3 5:12"). Before the start: "Starts in 12 min" or "Starting now". */
    fun status(b: Pick, now: Long): String {
        if (b.game.live) return b.game.detail.ifBlank { "Live" }
        val min = ((b.game.startMs - now) / 60_000L).toInt()
        return if (min <= 0) "Starting now" else "Starts in $min min"
    }

    /** How long until Home looks again: a minute while a game is on or near, else ten. */
    fun recheckMs(showing: Boolean): Long = if (showing) 60_000L else 600_000L
}
