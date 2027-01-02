package com.mcd.tv.data

// ======================= Live TV: All Channels =======================
//
// J, Jan 2, 2027: "trying to be able to see all the other channels is very sloppy". The A to Z list mixed the 260 or
// so networks with 100 folders ("Albania channels", "ESPN+ event channels"), one big card each, most with no listings.
// Now All Channels is the same guide grid as My Guide, by category:
//  - a category's networks with TV listings (in hand, or a page to read them from: [GuideWeb.stationOf]) are guide rows,
//    one per network, A to Z;
//  - its networks without listings are small tiles below, so the grid has no empty rows;
//  - folders that belong to a category (the extra HBO channels, regional sports) are tiles there too;
//  - events, free streaming services, 24/7 channels and other countries sit behind one last category, More.
// Built from [LiveHome.groups]. Pure Kotlin, tested on the JVM (LiveDirectoryTest).

/** A network or a folder in All Channels. [feeds] index the channel list, the one to play first at the front. */
class DirEntry(
    val id: String,
    val label: String,
    val folder: Boolean,
    val feeds: IntArray,
    /** The feed whose listings the guide row shows; -1 = none of them has any. */
    val listing: Int = -1,
)

/** Tiles under a heading. */
class DirTiles(val title: String, val items: List<DirEntry>)

/** One category: guide rows, then tiles. */
class DirPage(val rows: List<DirEntry>, val tiles: List<DirTiles>) {
    val count: Int get() = rows.size + tiles.sumOf { it.items.size }
}

object LiveDirectory {
    const val ALL = "all"
    const val MORE = "more"

    /** Chips, in order. The names come from [LiveHome.KINDS]. */
    private val CATEGORIES = listOf("local", "sports", "news", "ent", "docs", "movies", "kids", "music")
    private val MORE_KINDS = listOf("events" to "Events and pay-per-view", "free" to "Free streaming channels", "247" to "24/7 channels", "intl" to "Other countries", "other" to "Everything else")

    const val NO_LISTINGS = "No TV listings"
    const val FOLDERS = "More channels"

    private val FOLDER_TAIL = Regex(" (?:\\(free channels\\)|event channels|channels)$")

    fun labelOf(category: String): String = when (category) {
        ALL -> "All"
        MORE -> "More"
        else -> LiveHome.KINDS.firstOrNull { it.first == category }?.second ?: category
    }

    /** "Pluto TV (free channels)" -> "Pluto TV" and "ESPN+ event channels" -> "ESPN+": the heading already says the rest. */
    fun shortLabel(label: String): String = FOLDER_TAIL.replace(label, "").ifBlank { label }

    /** The categories this playlist has, [ALL] first and [MORE] last. */
    fun categories(groups: LiveGroups): List<String> {
        val kinds = groups.list.mapTo(HashSet()) { it.kind }
        val out = ArrayList<String>()
        if (groups.list.any { !it.family && it.kind in CATEGORIES }) out += ALL
        CATEGORIES.filterTo(out) { it in kinds }
        if (MORE_KINDS.any { it.first in kinds }) out += MORE
        return out
    }

    /**
     * The feed whose listings stand for the network: the one that plays first, else another from the same place. A
     * West feed runs three hours behind and another city's station shows other programmes, so neither is used.
     */
    private fun listingFeed(g: LiveGroup, groups: LiveGroups, chs: List<Channel>, has: (Int) -> Boolean, could: (Int) -> Boolean): Int {
        val first = g.feeds[0]
        if (has(first)) return first
        val region = groups.ident[first].region
        val same = { i: Int -> groups.ident[i].region == region && region != "market" && !LiveHome.isWest(chs[i].name) }
        return g.feeds.firstOrNull { same(it) && has(it) } ?: if (could(first)) first else g.feeds.firstOrNull { same(it) && could(it) } ?: -1
    }

    /** One category's page. [has]: the channel has something on now or later. [could]: its listings can be looked up. */
    fun page(groups: LiveGroups, chs: List<Channel>, category: String, has: (Int) -> Boolean, could: (Int) -> Boolean = { false }): DirPage {
        if (category == MORE) {
            return DirPage(emptyList(), MORE_KINDS.mapNotNull { (kind, title) ->
                val items = groups.list.filter { it.kind == kind }.map { g -> DirEntry(g.id, shortLabel(g.label), g.family, g.feeds.toIntArray()) }
                if (items.isEmpty()) null else DirTiles(title, items)
            })
        }
        val mine = groups.list.filter { if (category == ALL) it.kind in CATEGORIES else it.kind == category }
        val rows = ArrayList<DirEntry>()
        val bare = ArrayList<DirEntry>()
        val folders = ArrayList<DirEntry>()
        for (g in mine) {
            if (g.family) {
                if (category != ALL) folders += DirEntry(g.id, shortLabel(g.label), true, g.feeds.toIntArray())
                continue
            }
            // ABC is the home station; the other cities' ABC stations are a folder of their own.
            val away = if (g.net?.kind == "local") g.feeds.filter { groups.ident[it].region == "market" } else emptyList()
            val own = if (away.isEmpty() || away.size == g.feeds.size) g.feeds else away.toHashSet().let { a -> g.feeds.filter { it !in a } }
            val listing = listingFeed(g, groups, chs, has, could)
            val e = DirEntry(g.id, g.label, false, own.toIntArray(), listing)
            if (listing >= 0) rows += e else bare += e
            if (category != ALL && away.size > 1 && own.size != g.feeds.size) folders += DirEntry(g.id + ":cities", "${g.label} in other cities", true, away.toIntArray())
        }
        return DirPage(rows, listOfNotNull(
            if (bare.isEmpty()) null else DirTiles(NO_LISTINGS, bare),
            if (folders.isEmpty()) null else DirTiles(FOLDERS, folders),
        ))
    }

    /**
     * A folder's channels: one entry per channel, its copies (HD, backup) behind it, best first. Those with listings are
     * guide rows; the rest are tiles, the ones with something on now ([onNow]: a game in an event channel's name) first.
     */
    fun inside(folder: DirEntry, groups: LiveGroups, chs: List<Channel>, has: (Int) -> Boolean, onNow: (Int) -> Boolean = { false }): DirPage {
        val by = LinkedHashMap<String, MutableList<Int>>()
        for (i in folder.feeds) by.getOrPut(LiveHome.netKey(LiveOrganizer.cleanName(chs[i].name))) { ArrayList() }.add(i)
        val rows = ArrayList<DirEntry>()
        val now = ArrayList<DirEntry>()
        val rest = ArrayList<DirEntry>()
        for ((k, feeds) in by) {
            feeds.sortWith(compareByDescending<Int> { groups.score[it] }.thenBy { it })
            val listing = feeds.firstOrNull(has) ?: -1
            val e = DirEntry("${folder.id}/$k", LiveOrganizer.cleanName(chs[feeds[0]].name), false, feeds.toIntArray(), listing)
            (if (listing >= 0) rows else if (onNow(feeds[0])) now else rest) += e
        }
        val tiles = now + rest
        return DirPage(rows, if (tiles.isEmpty()) emptyList() else listOf(DirTiles(if (rows.isEmpty()) "" else NO_LISTINGS, tiles)))
    }
}
