package com.mcd.tv.ui

import androidx.compose.foundation.focusGroup
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.runtime.withFrameNanos
import androidx.compose.ui.Alignment
import androidx.compose.ui.ExperimentalComposeUiApi
import androidx.compose.ui.Modifier
import androidx.compose.ui.composed
import androidx.compose.ui.focus.FocusDirection
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusProperties
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.input.key.KeyEventType
import androidx.compose.ui.input.key.key
import androidx.compose.ui.input.key.onPreviewKeyEvent
import androidx.compose.ui.input.key.type
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.coerceAtLeast
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.tv.material3.Text
import coil.compose.AsyncImage
import com.mcd.tv.data.Channel
import com.mcd.tv.data.DirEntry
import com.mcd.tv.data.DirPage
import com.mcd.tv.data.DirTiles
import com.mcd.tv.data.Epg
import com.mcd.tv.data.GuideWeb
import com.mcd.tv.data.LiveDirectory
import com.mcd.tv.data.LiveFill
import com.mcd.tv.data.LiveForYou
import com.mcd.tv.data.LiveGroups
import com.mcd.tv.data.LiveIndex
import com.mcd.tv.data.Programme
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

// ============================== Live TV: every channel list as one guide ==============================
//
// All Channels (by category, data/LiveDirectory.kt), Favorites and Recent use the grid of My Guide: the show under
// the focus on top, then a row per channel with the next three hours. Only rows on screen read their listings, so a
// long list costs a stick no more than a short one. Channels without listings are small tiles under the grid.

/** One guide row. [play] index the channel list, the feed to play first at the front; [listing]: whose shows it has. */
internal class GuideLine(val key: String, val name: String, val play: IntArray, val listing: Int)

private const val TILE_COLUMNS = 3
/** Rows a page key (fast forward, channel down) moves. */
private const val PAGE_ROWS = 5

/** The page last built per category, so Back from the player draws it at once. */
private object DirCache {
    var source: LiveGroups? = null
    val pages = HashMap<String, DirPage>()
    fun of(g: LiveGroups): HashMap<String, DirPage> {
        if (source !== g) { pages.clear(); source = g }
        return pages
    }
}

/**
 * Where the remote lands when it moves into a list ([at]). Only for the arrow keys: a direct request, such as Back from
 * the player asking for the row it left, goes to the row it names and not to [at].
 */
@OptIn(ExperimentalComposeUiApi::class)
internal fun Modifier.enterAt(at: () -> FocusRequester): Modifier =
    focusProperties { enter = { if (it == FocusDirection.Enter) FocusRequester.Default else at() } }

/** What Back does inside a pane before it returns to the rail: true when it did something. */
internal class PaneBack { var handle: (() -> Boolean)? = null }

@OptIn(ExperimentalComposeUiApi::class)
@Composable
internal fun AllChannelsPane(
    groups: LiveGroups,
    index: LiveIndex,
    favSet: Set<String>,
    guide: Map<String, List<Programme>>,
    now: Long,
    hint: FocusedChannel,
    lastPlayed: String?,
    restoreFocus: FocusRequester,
    initialCategory: String,
    back: PaneBack,
    onPlay: (IntArray, String?) -> Unit,
    onMenu: (Channel) -> Unit,
) {
    val categories = remember(groups) { LiveDirectory.categories(groups) }
    var picked by rememberSaveable { mutableStateOf(initialCategory) }
    val category = if (picked in categories) picked else categories.firstOrNull() ?: LiveDirectory.ALL
    // The open folder's id ("Pluto TV" in More).
    var folderId by rememberSaveable { mutableStateOf<String?>(null) }
    val chipFocus = remember { FocusRequester() }
    val firstTile = remember { FocusRequester() }
    var inChips by remember { mutableStateOf(false) }

    var open by remember(groups, category) { mutableStateOf(DirCache.of(groups)[category]) }
    val tick = now / 300_000L
    LaunchedEffect(groups, category, guide, tick) {
        open = withContext(Dispatchers.Default) {
            val at = System.currentTimeMillis()
            LiveDirectory.page(
                groups, index.channels, category,
                has = { i -> hasShows(index.channels[i], guide, at) || LiveFill.nowNext(index.channels[i], guide, at).let { it.first != null || it.second != null } },
                could = { i -> GuideWeb.stationOf(index.channels[i]) != null },
            )
        }.also { DirCache.of(groups)[category] = it }
    }
    val folder = folderId?.let { id -> open?.tiles?.firstNotNullOfOrNull { t -> t.items.firstOrNull { it.id == id } } }
    var inside by remember(folder?.id) { mutableStateOf<DirPage?>(null) }
    LaunchedEffect(folder?.id, guide) {
        val f = folder ?: return@LaunchedEffect
        inside = withContext(Dispatchers.Default) {
            val at = System.currentTimeMillis()
            LiveDirectory.inside(
                f, groups, index.channels,
                has = { i -> hasShows(index.channels[i], guide, at) || GuideWeb.stationOf(index.channels[i]) != null },
                onNow = { i -> LiveFill.nowNext(index.channels[i], guide, at).first != null },
            )
        }
    }
    // Back: out of a folder, then up to the categories, then (false) to the rail.
    DisposableEffect(Unit) { onDispose { back.handle = null } }
    back.handle = {
        when {
            folderId != null -> { folderId = null; runCatching { chipFocus.requestFocus() }; true }
            !inChips -> runCatching { chipFocus.requestFocus() }.isSuccess
            else -> false
        }
    }

    /** A category or a folder: the guide when it has rows, else tiles only. */
    val page: @Composable (DirPage, String, String, FocusRequester?) -> Unit = { p, title, about, first ->
        if (p.rows.isEmpty()) {
            if (first != null) PaneHeader(title, about)
            TileList(p.tiles, index, favSet, guide, now, hint, lastPlayed, restoreFocus, onPlay, onMenu, onOpen = { folderId = it.id }, firstFocus = first)
        } else {
            val lines = remember(p) { p.rows.map { GuideLine(it.id, it.label, it.feeds, it.listing) } }
            GuideList(
                title = title, about = about, lines = lines, tiles = p.tiles, index = index, favSet = favSet, guide = guide, now = now, hint = hint,
                lastPlayed = lastPlayed, restoreFocus = restoreFocus,
                onPlay = { n -> lines[n].let { onPlay(it.play, if (it.play.size > 1) it.name else null) } },
                onPlayTile = onPlay, onMenu = onMenu, onOpen = { folderId = it.id }, firstFocus = first,
            )
        }
    }

    // Coming in from the rail lands on the open category: pick one with left and right, then go down.
    Column(Modifier.fillMaxSize().enterAt { chipFocus }.focusGroup()) {
        Row(
            Modifier.fillMaxWidth().onFocusChanged { inChips = it.hasFocus }.horizontalScroll(rememberScrollState()).padding(top = 6.dp, bottom = 8.dp, end = 32.dp),
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            categories.forEach { c ->
                ActionButton(
                    LiveDirectory.labelOf(c), { picked = c; folderId = null },
                    (if (c == category) Modifier.focusRequester(chipFocus) else Modifier)
                        // RIGHT on the last one stays there; it used to jump to the profile picture at the top.
                        .then(if (c == categories.last()) Modifier.focusProperties { right = FocusRequester.Cancel } else Modifier),
                    primary = c == category,
                )
            }
        }
        val p = open
        when {
            folder != null -> {
                val inner = inside
                if (inner == null) StatusText("Loading ${folder.label}…")
                else {
                    val all = inner.rows + inner.tiles.flatMap { it.items }
                    // The tile pressed is gone, so focus goes to the folder's first channel (or the one played last).
                    LaunchedEffect(folder.id) {
                        withFrameNanos { }; withFrameNanos { }
                        val played = all.any { e -> e.feeds.any { index.channels[it].url == lastPlayed } } && runCatching { restoreFocus.requestFocus() }.isSuccess
                        if (!played) runCatching { firstTile.requestFocus() }
                    }
                    key(folder.id) { page(inner, folder.label, "${countText(all.size)} channel${if (all.size == 1) "" else "s"}.", firstTile) }
                }
            }
            p == null -> StatusText("Sorting ${countText(index.size)} channels…")
            p.count == 0 -> StatusText("No channels here.")
            else -> key(category) { page(p, if (category == LiveDirectory.ALL) "All networks" else LiveDirectory.labelOf(category), "${countText(p.rows.size)} network${if (p.rows.size == 1) "" else "s"} and what's on for the next three hours.", null) }
        }
    }
}

/** The guide grid for any list: the focused show on top, the hours, a row per line, then [tiles]. */
@OptIn(ExperimentalComposeUiApi::class)
@Composable
internal fun GuideList(
    title: String,
    about: String,
    lines: List<GuideLine>,
    tiles: List<DirTiles>,
    index: LiveIndex,
    favSet: Set<String>,
    guide: Map<String, List<Programme>>,
    now: Long,
    hint: FocusedChannel,
    lastPlayed: String?,
    restoreFocus: FocusRequester,
    onPlay: (Int) -> Unit,
    onPlayTile: (IntArray, String?) -> Unit,
    onMenu: (Channel) -> Unit,
    onOpen: (DirEntry) -> Unit,
    firstFocus: FocusRequester? = null,
) {
    val start = now / SLOT_MS * SLOT_MS
    val end = start + LiveForYou.WINDOW_MS
    val tick = now / 300_000L
    var focused by remember { mutableStateOf<FocusedShow?>(null) }
    var watching by remember { mutableStateOf<Channel?>(null) }
    val preview = remember { GuideVideo.enabled() }
    val state = rememberLazyListState()
    KeepInView(state, lines.size) { n -> lines[n].play.any { index.channels[it].url == lastPlayed } }
    val at = remember { RowSpot() }
    val ownFirst = remember { FocusRequester() }
    val first = firstFocus ?: ownFirst
    Column(Modifier.fillMaxSize().padding(end = 24.dp)) {
        GuidePreview(focused, now, if (preview) ({ m -> GuidePreviewVideo(watching, m) }) else null, title, about)
        BoxWithConstraints(Modifier.fillMaxSize().padding(top = 6.dp)) {
            val gridW = (maxWidth - ChannelCol).coerceAtLeast(200.dp)
            val perMin = gridW / ((end - start) / 60_000f)
            Column(Modifier.fillMaxSize()) {
                TimeHeader(start, end, perMin, now)
                LazyColumn(
                    state = state,
                    contentPadding = PaddingValues(bottom = 24.dp),
                    verticalArrangement = Arrangement.spacedBy(3.dp),
                    // Coming in from the menu or the categories lands on the first channel, not on whichever row is level with it.
                    modifier = Modifier.fillMaxSize().pageKeys(state, at)
                        .enterAt { if (state.firstVisibleItemIndex == 0) first else FocusRequester.Default }.focusGroup(),
                ) {
                    items(count = lines.size, key = { lines[it].key }) { n ->
                        val line = lines[n]
                        val ch = index.channels[line.play[0]]
                        val listing = index.channels[if (line.listing >= 0) line.listing else line.play[0]]
                        // Read when the row comes on screen, and again when the guide or the half hour changes.
                        val (shows, reading) = rememberShows(listing, guide, tick, now)
                        val blocks = remember(shows, start) { blocksFor(shows, start, end, null) }
                        GuideRow(
                            logo = ch.logo, name = line.name, favorite = line.play.any { index.channels[it].url in favSet }, blocks = blocks,
                            start = start, now = now, perMin = perMin,
                            restoreFocus = if (lastPlayed != null && line.play.any { index.channels[it].url == lastPlayed }) restoreFocus else null,
                            first = if (n == 0) first else null,
                            height = 45.dp, // a long list: one more channel on screen than My Guide
                            reading = reading,
                            onPlay = { onPlay(n) },
                            onMenu = { onMenu(ch) },
                            onFocus = { b ->
                                at.move(n, b != null)
                                if (b != null) {
                                    val next = b.p?.let { cur -> shows.firstOrNull { it.start >= cur.end - 60_000L && it.start > cur.start } }
                                    focused = FocusedShow(ch, line.name, b.p, 0.0, next)
                                    watching = ch
                                    hint.show(ch, line.name, line.play.size - 1)
                                } else {
                                    watching = null
                                    hint.channel = null
                                }
                            },
                        )
                    }
                    tileItems(tiles, index, favSet, guide, now, hint, lastPlayed, restoreFocus, onPlayTile, onMenu, onOpen, null)
                }
            }
        }
    }
}

private fun hasShows(ch: Channel, guide: Map<String, List<Programme>>, at: Long): Boolean = guide[Epg.keyOf(ch)]?.any { it.end > at } == true

/**
 * A row's shows: the guide's, else the TV listings site's, asked when the row comes on screen ([GuideWeb.forChannel]).
 * A game or event read from the channel's own name stands in until they arrive. Second value: still being read.
 */
@Composable
internal fun rememberShows(ch: Channel, guide: Map<String, List<Programme>>, tick: Long, now: Long): Pair<List<Programme>, Boolean> {
    val own = remember(ch, guide, tick) { hasShows(ch, guide, now) }
    var web by remember(ch) { mutableStateOf(if (own) null else GuideWeb.known(ch)) }
    val ask = !own && web == null && GuideWeb.stationOf(ch) != null
    if (ask) LaunchedEffect(ch) {
        delay(200) // not for rows that fly past
        web = GuideWeb.forChannel(ch)
    }
    val shows = remember(ch, guide, tick, web) { web?.takeIf { l -> !own && l.any { it.end > now } } ?: LiveFill.programmes(ch, guide, now) }
    return shows to (ask && shows.isEmpty())
}

/** Tiles only: More, and the channels inside a folder. */
@Composable
private fun TileList(
    tiles: List<DirTiles>,
    index: LiveIndex,
    favSet: Set<String>,
    guide: Map<String, List<Programme>>,
    now: Long,
    hint: FocusedChannel,
    lastPlayed: String?,
    restoreFocus: FocusRequester,
    onPlay: (IntArray, String?) -> Unit,
    onMenu: (Channel) -> Unit,
    onOpen: (DirEntry) -> Unit,
    firstFocus: FocusRequester? = null,
) {
    val state = rememberLazyListState()
    LazyColumn(
        state = state,
        contentPadding = PaddingValues(start = 6.dp, top = 4.dp, end = 30.dp, bottom = 24.dp),
        verticalArrangement = Arrangement.spacedBy(3.dp),
        modifier = Modifier.fillMaxSize().pageKeys(state),
    ) { tileItems(tiles, index, favSet, guide, now, hint, lastPlayed, restoreFocus, onPlay, onMenu, onOpen, firstFocus) }
}

private fun androidx.compose.foundation.lazy.LazyListScope.tileItems(
    tiles: List<DirTiles>,
    index: LiveIndex,
    favSet: Set<String>,
    guide: Map<String, List<Programme>>,
    now: Long,
    hint: FocusedChannel,
    lastPlayed: String?,
    restoreFocus: FocusRequester,
    onPlay: (IntArray, String?) -> Unit,
    onMenu: (Channel) -> Unit,
    onOpen: (DirEntry) -> Unit,
    firstFocus: FocusRequester?,
) {
    tiles.forEachIndexed { ti, t ->
        if (t.title.isNotEmpty()) item(key = "h:${t.title}") { Text(t.title, style = titleStyle(16.sp), modifier = Modifier.padding(start = 4.dp, top = 14.dp, bottom = 6.dp)) }
        val lines = (t.items.size + TILE_COLUMNS - 1) / TILE_COLUMNS
        items(count = lines, key = { "t:${t.title}:$it" }) { l ->
            Row(Modifier.fillMaxWidth().padding(bottom = 5.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                for (c in 0 until TILE_COLUMNS) {
                    val e = t.items.getOrNull(l * TILE_COLUMNS + c)
                    if (e == null) { Spacer(Modifier.weight(1f)); continue }
                    val ch = index.channels[e.feeds[0]]
                    val last = !e.folder && lastPlayed != null && e.feeds.any { index.channels[it].url == lastPlayed }
                    EntryTile(
                        e, ch, favorite = !e.folder && e.feeds.any { index.channels[it].url in favSet }, guide = guide, now = now,
                        onClick = { if (e.folder) onOpen(e) else onPlay(e.feeds, if (e.feeds.size > 1) e.label else null) },
                        onMenu = { if (!e.folder) onMenu(ch) },
                        onFocused = { f -> if (!f) hint.channel = null else if (e.folder) hint.folder(e.label) else hint.show(ch, e.label, e.feeds.size - 1) },
                        modifier = Modifier.weight(1f)
                            .then(if (last) Modifier.focusRequester(restoreFocus) else Modifier)
                            .then(if (firstFocus != null && ti == 0 && l == 0 && c == 0) Modifier.focusRequester(firstFocus) else Modifier),
                    )
                }
            }
        }
    }
}

/** A channel (logo, name, what's on) or a folder (name, how many channels). */
@Composable
private fun EntryTile(
    e: DirEntry, ch: Channel, favorite: Boolean, guide: Map<String, List<Programme>>, now: Long,
    onClick: () -> Unit, onMenu: () -> Unit, onFocused: (Boolean) -> Unit, modifier: Modifier,
) {
    val sub = if (e.folder) "${countText(e.feeds.size)} channels" else remember(ch.url, guide, now / 60_000L) {
        LiveFill.nowNext(ch, guide, now).let { (cur, next) -> cur?.title ?: next?.let { "${guideTime(it.start)}  ${it.title}" } }
    }
    HudCard(onClick = onClick, onLongClick = onMenu, focusedScale = 1.03f, modifier = modifier.height(56.dp).onFocusChanged { onFocused(it.isFocused) }.onMenuKey(onMenu)) {
        Row(Modifier.fillMaxSize().padding(horizontal = 12.dp), verticalAlignment = Alignment.CenterVertically) {
            if (!e.folder && ch.logo != null) {
                AsyncImage(ch.logo, null, contentScale = ContentScale.Fit, modifier = Modifier.size(width = 40.dp, height = 30.dp))
                Spacer(Modifier.width(10.dp))
            }
            Column(Modifier.weight(1f)) {
                Text(e.label, color = McdColors.White, fontSize = 14.sp, fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis)
                if (!sub.isNullOrBlank()) Text(sub, color = McdColors.Muted, fontSize = 11.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
            if (favorite) Text("★", color = StarGold, fontSize = 13.sp)
            if (e.folder) Text("›", color = McdColors.Muted, fontSize = 18.sp, fontWeight = FontWeight.Bold)
        }
    }
}

/** The guide row that has the focus, -1 for none (a tile, or the focus is elsewhere). */
internal class RowSpot {
    var row = -1
        private set
    fun move(n: Int, focused: Boolean) { if (focused) row = n else if (row == n) row = -1 }
}

/** True when row [n] is on screen from top to bottom. */
private fun LazyListState.shows(n: Int): Boolean = layoutInfo.visibleItemsInfo.firstOrNull { it.index == n }
    ?.let { it.offset >= layoutInfo.viewportStartOffset && it.offset + it.size <= layoutInfo.viewportEndOffset } == true

/** Back from the player: the row that played must be on screen, or there is nothing to give the focus to. */
@Composable
internal fun KeepInView(state: LazyListState, count: Int, played: (Int) -> Boolean) {
    remember(state) {
        val n = (0 until count).firstOrNull(played) ?: -1
        if (n >= 0 && n !in state.firstVisibleItemIndex..state.firstVisibleItemIndex + 2) state.requestScrollToItem((n - 2).coerceAtLeast(0))
        n
    }
}

/** Fast forward and channel down go a page down a long list; rewind and channel up go a page up. */
internal fun Modifier.pageKeys(state: LazyListState, at: RowSpot? = null): Modifier = composed {
    val focus = LocalFocusManager.current
    val scope = rememberCoroutineScope()
    var moving by remember { mutableStateOf(false) }
    onPreviewKeyEvent { e ->
        val dir = when (e.key) {
            Key.MediaFastForward, Key.ChannelDown, Key.PageDown -> FocusDirection.Down
            Key.MediaRewind, Key.ChannelUp, Key.PageUp -> FocusDirection.Up
            else -> return@onPreviewKeyEvent false
        }
        if (e.type == KeyEventType.KeyDown && !moving) {
            moving = true
            scope.launch {
                try {
                    // Row by row, one a frame: focus can only go to a row that is on screen. Up stops at the list's top.
                    for (n in 0 until PAGE_ROWS) {
                        if (if (dir == FocusDirection.Down) !state.canScrollForward && n > 0 else !state.canScrollBackward) break
                        if (!focus.moveFocus(dir)) break
                        withFrameNanos { }
                    }
                    // Five quick moves can outrun the list's own scrolling and leave the focused row below the edge.
                    withFrameNanos { }
                    val n = at?.row ?: -1
                    if (n >= 0 && !state.shows(n)) state.scrollToItem((n - 2).coerceAtLeast(0))
                } finally { moving = false }
            }
        }
        true
    }
}
