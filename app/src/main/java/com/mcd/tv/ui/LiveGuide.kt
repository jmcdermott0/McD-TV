package com.mcd.tv.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.input.key.KeyEventType
import androidx.compose.ui.input.key.key
import androidx.compose.ui.input.key.onPreviewKeyEvent
import androidx.compose.ui.input.key.type
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.coerceAtLeast
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.tv.material3.Text
import coil.compose.AsyncImage
import com.mcd.tv.data.Channel
import com.mcd.tv.data.LiveFill
import com.mcd.tv.data.LiveForYou
import com.mcd.tv.data.LiveIndex
import com.mcd.tv.data.LiveSubgroup
import com.mcd.tv.data.Programme
import com.mcd.tv.data.Taste

// ============================== My Guide ==============================
//
// An old-school TV guide for the channels picked for this profile (Live TV > My Guide): one row per channel,
// half-hour columns for the next three hours, a line at the current time, and the shows that fit the
// profile lit up (a topic it asked for, like poker or stand-up, glows brightest). The panel on top
// describes the focused show. OK plays the channel; Menu (☰) adds it to Favorites.

internal const val SLOT_MS = 30 * 60_000L
internal val ChannelCol = 176.dp
private val RowHeight = 54.dp
/** Keeps a cell's number (negative for shows that ended) above [RowSpot]'s "none". */
private const val SPOT = 1000

/** One block in a channel's row. [p] null = no guide info (or a gap). */
internal class GuideBlock(val p: Programme?, val start: Long, val end: Long, val match: Double, val playable: Boolean)

/** [next]: what follows [p] on that channel (shown when [p] is wrapping up). */
internal class FocusedShow(val ch: Channel, val name: String, val p: Programme?, val match: Double, val next: Programme? = null)

/** A show starting soon on one of the guide's channels: [pos] is its row in the shown list. */
private class SoonShow(val pos: Int, val name: String, val p: Programme, val match: Double)

private const val SOON_MS = 30 * 60_000L

@Composable
internal fun MyGuidePane(
    index: LiveIndex,
    items: IntArray,
    matcher: Taste.ProgrammeMatcher?,
    guide: Map<String, List<Programme>>,
    now: Long,
    favSet: Set<String>,
    lastPlayed: String?,
    restoreFocus: FocusRequester,
    onPlay: (IntArray, Int) -> Unit,
    onMenu: (Channel) -> Unit,
    onFocusChannel: (Channel?, String) -> Unit,
    groups: List<LiveSubgroup> = emptyList(),
) {
    // Window: from the current half hour, three hours ahead (the guide keeps 8 hours).
    val start = now / SLOT_MS * SLOT_MS
    val end = start + LiveForYou.WINDOW_MS
    var onlyMine by rememberSaveable { mutableStateOf(false) }
    // One group of the lineup (Huntsville Locals, Sports, Crime, Movies, More to Watch), or "" for all of them.
    var group by rememberSaveable { mutableStateOf("") }
    var focused by remember { mutableStateOf<FocusedShow?>(null) }

    // Listings per channel: the real guide, else the event title or the network's game (schedules already
    // loaded, no network). Refreshed every 5 minutes so a game going live shows up.
    val tick = now / 300_000L
    val listings = remember(items, guide, tick) {
        val games = LiveFill.loadedGames()
        items.associateWith { i -> LiveFill.programmes(index.channels[i], guide, now) { games } }
    }
    // Blocks per channel, scored once per guide / half hour.
    val rows = remember(listings, start, matcher) {
        items.map { i -> i to blocksFor(listings[i].orEmpty(), start, end, matcher) }
    }
    val inGroup = remember(groups, group) { groups.firstOrNull { it.label == group }?.items?.toHashSet() }
    val shown = remember(rows, onlyMine, inGroup) {
        val base = if (inGroup == null) rows else rows.filter { (i, _) -> i in inGroup }
        if (!onlyMine) base else base.filter { (_, b) -> b.any { it.match >= 0.5 } }
    }
    val shownItems = remember(shown) { shown.map { it.first }.toIntArray() }
    // Starting in the next 30 minutes on these channels: shows that fit your taste first, then by start time.
    val soon = remember(shown, listings, now / 60_000) {
        shown.mapIndexedNotNull { pos, (i, _) ->
            val p = listings[i].orEmpty().firstOrNull { it.start > now && it.start - now <= SOON_MS }
                ?: return@mapIndexedNotNull null
            SoonShow(pos, index.names[i], p, matcher?.score(p.title + " " + p.desc) ?: 0.0)
        }.sortedWith(compareByDescending<SoonShow> { if (it.match >= 0.5) 1 else 0 }.thenBy { it.p.start }).take(16)
    }

    // The channel under the focus, for the muted preview; none while focus is on the buttons or the menu.
    var watching by remember { mutableStateOf<Channel?>(null) }
    val preview = remember { GuideVideo.enabled() }

    val listState = androidx.compose.foundation.lazy.rememberLazyListState()
    val at = remember { RowSpot() }
    Column(Modifier.fillMaxSize().padding(end = 24.dp)) {
        GuidePreview(focused, now, if (preview) ({ m -> GuidePreviewVideo(watching, m) }) else null)
        val mine = rows.count { (_, b) -> b.any { it.match >= 0.5 } }
        LazyRow(Modifier.padding(top = 6.dp, bottom = 6.dp), horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
            item { ActionButton("All my channels  ${rows.size}", { onlyMine = false; group = "" }, primary = !onlyMine && group.isEmpty()) }
            items(count = groups.size) { k ->
                val g = groups[k]
                ActionButton("${g.label}  ${g.items.size}", { onlyMine = false; group = if (group == g.label) "" else g.label }, primary = group == g.label && !onlyMine)
            }
            item { ActionButton("★ Shows for me  $mine", { onlyMine = true; group = "" }, primary = onlyMine) }
        }
        if (soon.isNotEmpty()) {
            Text("Starting soon", style = labelStyle(11.sp, McdColors.Accent), modifier = Modifier.padding(top = 2.dp, bottom = 4.dp))
            LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.padding(bottom = 8.dp)) {
                items(count = soon.size) { k ->
                    val x = soon[k]
                    val mins = ((x.p.start - now + 59_999) / 60_000).coerceAtLeast(1)
                    ActionButton(
                        "${if (x.match >= 0.5) "★ " else ""}${guideTime(x.p.start)}  ${x.p.title}  ·  ${x.name}  (in $mins min)",
                        { onPlay(shownItems, x.pos) },
                    )
                }
            }
        }
        BoxWithConstraints(Modifier.fillMaxSize()) {
            val gridW = (maxWidth - ChannelCol).coerceAtLeast(200.dp)
            val perMin = gridW / ((end - start) / 60_000f)
            Column(Modifier.fillMaxSize()) {
                TimeHeader(start, end, perMin, now)
                if (shown.isEmpty()) {
                    StatusText("Nothing for you in the next three hours. Pick \"All my channels\".")
                } else {
                    KeepInView(listState, shown.size) { index.channels[shown[it].first].url == lastPlayed }
                    LazyColumn(
                        contentPadding = PaddingValues(bottom = 24.dp),
                        verticalArrangement = Arrangement.spacedBy(3.dp),
                        state = listState,
                        modifier = Modifier.fillMaxSize().pageKeys(listState, at),
                    ) {
                        items(count = shown.size, key = { pos -> index.channels[shown[pos].first].url }) { pos ->
                            val (i, blocks) = shown[pos]
                            val ch = index.channels[i]
                            val name = index.names[i]
                            GuideRow(
                                logo = ch.logo,
                                name = name,
                                favorite = ch.url in favSet,
                                blocks = blocks,
                                start = start,
                                now = now,
                                perMin = perMin,
                                restoreFocus = if (ch.url == lastPlayed) restoreFocus else null,
                                onPlay = { onPlay(shownItems, pos) },
                                onMenu = { onMenu(ch) },
                                onFocus = { b ->
                                    at.move(pos, b != null)
                                    if (b != null) {
                                        val next = b.p?.let { cur -> listings[i].orEmpty().firstOrNull { it.start >= cur.end - 60_000L && it.start > cur.start } }
                                        focused = FocusedShow(ch, name, b.p, b.match, next)
                                        watching = ch
                                        onFocusChannel(ch, name)
                                    } else {
                                        watching = null
                                        onFocusChannel(null, "")
                                    }
                                },
                            )
                        }
                    }
                }
            }
        }
    }
}

/** A row without a show: why. */
internal fun noGuideText(): String = when {
    LiveSession.guide.isNotEmpty() -> "No guide info"
    LiveSession.guideLoad != LiveSession.GuideLoad.DONE -> "Guide loading…"
    LiveSession.homeBlocked -> "Guide blocked by AT&T internet security"
    else -> "Your provider sent no guide"
}

internal fun blocksFor(programmes: List<Programme>, start: Long, end: Long, matcher: Taste.ProgrammeMatcher?): List<GuideBlock> {
    val list = programmes.filter { it.end > start && it.start < end }
    if (list.isEmpty()) return listOf(GuideBlock(null, start, end, 0.0, playable = true))
    val out = ArrayList<GuideBlock>()
    var t = start
    for (p in list) {
        val s = maxOf(p.start, start)
        val e = minOf(p.end, end)
        if (e <= t) continue
        if (s > t) out.add(GuideBlock(null, t, s, 0.0, playable = false))
        val m = matcher?.score(p.title + " " + p.desc) ?: 0.0
        out.add(GuideBlock(p, maxOf(s, t), e, m, playable = true))
        t = e
    }
    if (t < end) out.add(GuideBlock(null, t, end, 0.0, playable = false))
    return out
}

/** "8:00 PM   8:30 PM   9:00 PM ..." over the grid. */
@Composable
internal fun TimeHeader(start: Long, end: Long, perMin: Dp, now: Long) {
    Box(Modifier.fillMaxWidth().height(22.dp)) {
        // The current time: a bright mark here, a faint line down the rows (a bright line cut through the words).
        Box(
            Modifier.offset(x = ChannelCol + perMin * ((now - start) / 60_000f) - 1.dp).align(Alignment.BottomStart)
                .width(3.dp).height(8.dp).background(McdColors.Accent),
        )
    Row(Modifier.fillMaxSize()) {
        Spacer(Modifier.width(ChannelCol))
        var t = start
        while (t < end) {
            Text(
                guideTime(t),
                style = numberStyle(13.sp, McdColors.Muted, 0.5.sp), maxLines = 1,
                modifier = Modifier.width(perMin * 30f).padding(start = 4.dp),
            )
            t += SLOT_MS
        }
    }
    }
}

@Composable
internal fun GuideRow(
    logo: String?,
    name: String,
    favorite: Boolean,
    blocks: List<GuideBlock>,
    start: Long,
    now: Long,
    perMin: Dp,
    restoreFocus: FocusRequester?,
    onPlay: () -> Unit,
    onMenu: () -> Unit,
    onFocus: (GuideBlock?) -> Unit,
    reading: Boolean = false,
    first: FocusRequester? = null,
    height: Dp = RowHeight,
) {
    Row(Modifier.fillMaxWidth().height(height), verticalAlignment = Alignment.CenterVertically) {
        Row(
            Modifier.width(ChannelCol).fillMaxHeight().padding(end = 4.dp).clip(HudShapeSmall)
                .background(McdColors.Card).padding(horizontal = 10.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            if (logo != null) {
                AsyncImage(logo, null, contentScale = ContentScale.Fit, modifier = Modifier.size(width = 38.dp, height = 30.dp))
                Spacer(Modifier.width(8.dp))
            }
            Text(
                name, style = labelStyle(12.sp, McdColors.White), lineHeight = 15.sp,
                maxLines = 2, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f),
            )
            if (favorite) Text("★", color = McdColors.White, fontSize = 13.sp)
        }
        Box(Modifier.weight(1f).fillMaxHeight()) {
            Row(Modifier.fillMaxSize()) {
                var restoreUsed = false
                // Cells are counted from what is on now, so when better listings replace a row's shows the focus stays
                // on what is on now and does not slide to a later show. When the cell in focus is gone altogether (fewer
                // shows than before), the focus goes to what is on now, not out of the guide.
                val shown = blocks.count { it.playable }
                val gone = blocks.count { it.playable && it.end <= now }
                val spot = remember { RowSpot() }
                val onNow = remember { FocusRequester() }
                val home = if (gone < shown) 0 else -gone
                val lost = spot.row != -1 && spot.row - SPOT !in -gone until shown - gone
                LaunchedEffect(blocks) { if (lost) runCatching { onNow.requestFocus() } }
                var nth = -gone
                blocks.forEachIndexed { i, b ->
                    val w = perMin * ((b.end - b.start) / 60_000f)
                    val cell = if (b.playable) nth++ else null
                    key(cell ?: "gap$i") {
                        if (cell == null) {
                            Spacer(Modifier.width(w))
                        } else {
                            val takeRestore = restoreFocus != null && !restoreUsed && (b.p == null || b.end > now)
                            if (takeRestore) restoreUsed = true
                            GuideCell(
                                b, w, now, if (takeRestore) restoreFocus else null, onPlay, onMenu,
                                onFocus = { spot.move(cell + SPOT, it != null); onFocus(it) },
                                reading = reading, first = if (cell == -gone) first else null, onNow = if (cell == home) onNow else null,
                            )
                        }
                    }
                }
            }
            val x = perMin * ((now - start) / 60_000f)
            Box(Modifier.offset(x = x).width(1.dp).fillMaxHeight().background(McdColors.AccentBright.copy(alpha = 0.45f)))
        }
    }
}

@Composable
private fun GuideCell(
    b: GuideBlock,
    width: Dp,
    now: Long,
    restoreFocus: FocusRequester?,
    onPlay: () -> Unit,
    onMenu: () -> Unit,
    onFocus: (GuideBlock?) -> Unit,
    reading: Boolean,
    first: FocusRequester?,
    onNow: FocusRequester?,
) {
    var isFocused by remember { mutableStateOf(false) }
    // The show under the focus was replaced by newer listings: the panel on top follows.
    LaunchedEffect(b.p?.title, b.p?.start) { if (isFocused) onFocus(b) }
    val mine = b.match >= 0.5
    val topic = b.match >= 0.95
    val skip = b.match < 0
    val airing = b.p != null && b.start <= now && b.end > now
    val live = airing && b.p?.live == true
    val bg = when {
        isFocused -> McdColors.Accent.copy(alpha = 0.30f)
        topic -> StarGold.copy(alpha = 0.22f)
        mine -> McdColors.Accent.copy(alpha = 0.14f)
        airing -> McdColors.Raised.copy(alpha = 0.85f)
        else -> McdColors.Card
    }
    val edge = when {
        isFocused -> McdColors.AccentBright
        live -> McdColors.LiveRed.copy(alpha = 0.85f)
        topic -> StarGold
        mine -> McdColors.Accent.copy(alpha = 0.7f)
        else -> McdColors.Line.copy(alpha = 0.5f)
    }
    Box(
        Modifier
            .width(width)
            .fillMaxHeight()
            .padding(end = 3.dp)
            .then(if (restoreFocus != null) Modifier.focusRequester(restoreFocus) else Modifier)
            .then(if (first != null) Modifier.focusRequester(first) else Modifier)
            .then(if (onNow != null) Modifier.focusRequester(onNow) else Modifier)
            .onFocusChanged {
                val was = isFocused
                isFocused = it.isFocused
                if (it.isFocused) onFocus(b) else if (was) onFocus(null)
            }
            .onMenuKey(onMenu)
            .clip(HudShapeTiny)
            .background(bg)
            .border(if (isFocused) 2.dp else 1.dp, edge, HudShapeTiny)
            .clickable(onClick = onPlay)
            .padding(horizontal = 8.dp, vertical = 4.dp),
    ) {
        if (width >= 36.dp) {
            Column {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    if (live && width >= 110.dp) {
                        LiveTag()
                        Spacer(Modifier.width(6.dp))
                    }
                    Text(
                        (if (mine) "★ " else "") + (b.p?.title ?: if (reading) "Loading…" else noGuideText()),
                        color = when {
                            skip -> McdColors.Muted.copy(alpha = 0.6f)
                            topic -> StarGold
                            airing || isFocused -> McdColors.White
                            else -> McdColors.White.copy(alpha = 0.72f) // later shows sit back; what is on now reads first
                        },
                        fontSize = 13.sp,
                        fontWeight = if (mine || airing) FontWeight.Bold else FontWeight.Medium,
                        maxLines = 1, overflow = TextOverflow.Ellipsis,
                    )
                }
                if (b.p != null && width >= 90.dp) {
                    Text(
                        "${guideTime(b.p.start)} to ${guideTime(b.p.end)}",
                        color = if (isFocused) McdColors.AccentBright else McdColors.Muted, fontSize = 10.sp, maxLines = 1, overflow = TextOverflow.Ellipsis,
                    )
                }
            }
        }
    }
}

/**
 * The panel with fixed samples, for the screenshot page (ui/QaGallery.kt): a live game half way through, and a
 * show for this profile that ends soon. Focus in My Guide cannot be reached by a deep link.
 */
@Composable
internal fun GuidePreviewSamples() {
    val now = 1_800_000_000_000L
    val min = 60_000L
    val fox = Channel("WZDX 54 FOX Huntsville", null, "Locals", "http://127.0.0.1/none")
    val game = Programme("NFL Football: Philadelphia Eagles at Dallas Cowboys", now - 85 * min, now + 110 * min, "Division game from AT&T Stadium.", live = true)
    val news = Programme("WZDX News at 9", now + 110 * min, now + 140 * min, "")
    val poker = Programme("World Series of Poker: Main Event", now - 50 * min, now + 10 * min, "The final table plays down to a winner.")
    val next = Programme("Poker After Dark", now + 10 * min, now + 70 * min, "High-stakes cash game from Las Vegas.")
    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        GuidePreview(FocusedShow(fox, fox.name, game, 0.6, news), now)
        GuidePreview(FocusedShow(fox, "PokerGO", poker, 1.0, next), now)
    }
}

/** The small red LIVE tag (a game that is on now). */
@Composable
private fun LiveTag() {
    Text(
        "Live", style = numberStyle(10.sp, Color.White),
        modifier = Modifier.background(McdColors.LiveRed, HudShapeTiny).padding(horizontal = 5.dp),
    )
}

/**
 * Top panel: the focused show (design board "Live guide"). A label line with the channel and when it is on, the
 * title in the display face, one line about it, and for a show that is on now a bar from its start to its end
 * with what comes next.
 */
@Composable
internal fun GuidePreview(
    f: FocusedShow?,
    now: Long,
    video: (@Composable (Modifier) -> Unit)? = null,
    title: String = "My Guide",
    about: String = "Your channels and what's on for the next three hours. ★ marks shows that fit your taste.",
) {
    Row(Modifier.fillMaxWidth().height(112.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
    Column(
        Modifier.weight(1f).fillMaxHeight().clip(HudShapeSmall).background(McdColors.Card)
            .border(1.dp, McdColors.Line.copy(alpha = 0.6f), HudShapeSmall).padding(horizontal = 14.dp, vertical = 7.dp),
    ) {
        if (f == null) {
            Text(title, style = titleStyle(22.sp))
            Text(
                about,
                color = McdColors.Muted, fontSize = 12.sp, maxLines = 2, overflow = TextOverflow.Ellipsis,
            )
        } else {
            val p = f.p
            val onNow = p != null && p.start <= now && p.end > now
            Row(verticalAlignment = Alignment.CenterVertically) {
                if (onNow && p?.live == true) {
                    LiveTag()
                    Spacer(Modifier.width(8.dp))
                }
                val whenText = when {
                    p == null -> f.name
                    onNow -> "${f.name}  ·  on now, until ${guideTime(p.end)}"
                    else -> "${f.name}  ·  ${guideTime(p.start)} to ${guideTime(p.end)}"
                }
                Text(whenText, style = labelStyle(10.sp, McdColors.Muted), maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f, fill = false))
                if (f.match >= 0.5) {
                    Spacer(Modifier.width(10.dp))
                    Text(if (f.match >= 0.95) "★ Your topic" else "★ For you", style = labelStyle(10.sp, StarGold))
                }
            }
            Text(
                p?.title ?: noGuideText(),
                style = titleStyle(22.sp, if (f.match >= 0.95) StarGold else McdColors.White),
                maxLines = 1, overflow = TextOverflow.Ellipsis,
            )
            val nx = f.next
            val endsSoon = p != null && nx != null && onNow && p.end - now <= SOON_MS
            if (endsSoon) {
                // Wrapping up: what comes on next.
                val left = ((p!!.end - now + 59_999) / 60_000).coerceAtLeast(1)
                Text(
                    "Ends in $left min.  Up next at ${guideTime(nx!!.start)}: ${nx.title}",
                    color = McdColors.White, fontSize = 13.sp, fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis,
                )
            } else {
                Text(
                    p?.desc?.ifBlank { null } ?: "OK plays this channel.",
                    color = McdColors.Muted, fontSize = 12.sp, maxLines = 1, overflow = TextOverflow.Ellipsis,
                )
            }
            if (onNow && p != null && !p.untimed && p.end > p.start) {
                // How far along it is: start time, a bar, end time, then what follows.
                Row(Modifier.padding(top = 5.dp), verticalAlignment = Alignment.CenterVertically) {
                    Text(guideTime(p.start), style = numberStyle(11.sp, McdColors.Muted, 0.5.sp))
                    ProgrammeBar(p, now, McdColors.Line, Modifier.padding(horizontal = 8.dp).width(260.dp))
                    Text(guideTime(p.end), style = numberStyle(11.sp, McdColors.Muted, 0.5.sp))
                    if (nx != null && !endsSoon) {
                        Spacer(Modifier.width(14.dp))
                        Text("Next · ${nx.title}", style = labelStyle(10.sp, McdColors.Muted), maxLines = 1, overflow = TextOverflow.Ellipsis)
                    }
                }
            }
        }
    }
    if (video != null) video(Modifier.fillMaxHeight().width(199.dp).clip(HudShapeSmall))
    }
}

/** Menu acts on key up; both halves of the press are consumed. */
internal fun Modifier.onMenuKey(onMenu: () -> Unit): Modifier = onPreviewKeyEvent { e ->
    if (e.key == Key.Menu && e.type == KeyEventType.KeyUp) onMenu()
    e.key == Key.Menu
}
