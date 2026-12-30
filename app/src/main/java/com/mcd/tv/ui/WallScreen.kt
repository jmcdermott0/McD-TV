package com.mcd.tv.ui

import android.os.Build
import androidx.compose.animation.Crossfade
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.focusable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import android.view.ViewGroup
import androidx.annotation.OptIn
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.blur
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.input.key.KeyEventType
import androidx.compose.ui.input.key.key
import androidx.compose.ui.input.key.onPreviewKeyEvent
import androidx.compose.ui.input.key.type
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.layout.Layout
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.media3.common.MediaItem
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.ui.AspectRatioFrameLayout
import androidx.media3.ui.PlayerView
import androidx.tv.material3.Text
import coil.compose.AsyncImage
import coil.imageLoader
import coil.request.ImageRequest
import com.mcd.tv.data.BabyCountdown
import com.mcd.tv.data.Prefs
import com.mcd.tv.data.Wall
import com.mcd.tv.data.Wall.Day
import com.mcd.tv.data.WallCycle
import com.mcd.tv.data.WallFireplace
import com.mcd.tv.data.WallFit
import com.mcd.tv.data.WallSpotlight
import com.mcd.tv.data.WorkWeek
import kotlinx.coroutines.delay
import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Date
import java.util.Locale

/*
 * Jarvis Wall: photo frame plus family calendar for a wall TV.
 * Left: the photo album (new photo every 30 s, slow zoom). Right: clock, weather, today, the next days, school due dates.
 * Now and then it shows the whole month instead: by default the last minute of every half hour (pref wall_cycle, set
 * on the Control page or in Settings, see WallCycle). Remote: OK switches views (and stops the automatic switch
 * for 10 minutes), LEFT / RIGHT change the photo, BACK leaves.
 * Along the bottom: the running week of the work calendar, today and the next six days (WorkWeek).
 * Heads-up: one minute in five, a card for a one-off event in the next 4 weeks takes the place of the agenda list
 * (WallSpotlight). It never covers the photo and never changes when the month calendar shows.
 * The screen stays on while the Wall is open (MainActivity, ScreenAwake). From 11 PM to 6 AM it dims.
 */

private const val PHOTO_MS = 30_000L
private const val FEED_MS = 5 * 60_000L
private const val PHOTO_LIST_MS = 30 * 60_000L
private const val MANUAL_HOLD_MS = 10 * 60_000L

private enum class WallView { Agenda, Month }

@Composable
fun WallScreen() {
    var feed by remember { mutableStateOf(Wall.cachedFeed()) }
    var feedError by remember { mutableStateOf<String?>(null) }
    var photos by remember { mutableStateOf<List<String>>(emptyList()) }
    var photoIds by remember { mutableStateOf<List<String>>(emptyList()) }
    var photoIndex by remember { mutableIntStateOf(0) }
    var manualView by remember { mutableStateOf<WallView?>(null) }
    var manualAt by remember { mutableLongStateOf(0L) }
    // "photos": photos only, no calendar (set in Settings or from the Control page, live).
    val wallMode by Wall.mode.collectAsState()
    val wallCycle by Wall.cycle.collectAsState()

    // A minute tick: the day, the agenda and the automatic view switch follow it. The clock has its own faster tick.
    val minute by produceState(System.currentTimeMillis()) {
        while (true) {
            value = System.currentTimeMillis()
            delay(60_000 - value % 60_000 + 50)
        }
    }

    if (Wall.configured && wallMode != WallFireplace.MODE) {
        LaunchedEffect(Unit) {
            while (true) {
                runCatching { Wall.loadFeed() }
                    .onSuccess { feed = it; feedError = null }
                    .onFailure { feedError = it.message ?: "Can't reach the wall feed" }
                delay(FEED_MS)
            }
        }
        LaunchedEffect(Unit) {
            while (true) {
                // The order is shuffled (same order all day) so the album doesn't feel repetitive.
                val got = runCatching { Wall.loadPhotos() }.onSuccess { list ->
                    if (list != photoIds) {
                        photoIds = list
                        photos = list.shuffled(java.util.Random(Day.today().toLong()))
                        photoIndex = 0
                    }
                }
                delay(if (got.isSuccess) PHOTO_LIST_MS else FEED_MS) // a failed load is no empty album: ask again soon
            }
        }
        LaunchedEffect(photos) {
            while (photos.size > 1) {
                delay(PHOTO_MS)
                photoIndex = (photoIndex + 1) % photos.size
            }
        }
    }

    // Load the next photo early so the crossfade never waits on the network.
    val context = LocalContext.current
    LaunchedEffect(photoIndex, photos) {
        if (photos.size > 1) {
            val next = photos[(photoIndex + 1) % photos.size]
            context.imageLoader.enqueue(ImageRequest.Builder(context).data(Wall.photoUrl(next)).build())
        }
    }

    val cal = Calendar.getInstance().apply { timeInMillis = minute }
    val hour = cal.get(Calendar.HOUR_OF_DAY)
    val minuteOfDay = hour * 60 + cal.get(Calendar.MINUTE)
    val today = Day.ofMillis(minute)
    val spots = remember(feed, today) { feed?.let { WallSpotlight.pick(it, today) }.orEmpty() }
    val frame = WallSpotlight.frame(WallCycle.parse(wallCycle), spots.size, minuteOfDay)
    val autoView = if (frame.month) WallView.Month else WallView.Agenda
    val spot = frame.spot?.let { spots.getOrNull(it) }
    val shown = manualView?.takeIf { minute - manualAt < MANUAL_HOLD_MS } ?: autoView
    val night = hour >= 23 || hour < 6

    // Jarvis voice (data/WallSpeaker.kt): morning briefing, heads-ups and due soon. Silent with no key; each
    // spoken line also shows as the caption below.
    LaunchedEffect(minute, feed, wallMode) {
        if (Wall.configured && wallMode == "") runCatching { com.mcd.tv.data.WallSpeaker.tick(feed, minute) }
    }
    val spoken by com.mcd.tv.data.Voice.speaking.collectAsState()

    val focus = remember { FocusRequester() }
    LaunchedEffect(Unit) { runCatching { focus.requestFocus() } }
    // Fireplace: OK opens the stream in the YouTube app (see FireplacePanel). Counted here
    // because this focus box owns the remote; the panel reacts to each new count.
    var fireplaceReopen by remember { mutableIntStateOf(0) }
    // Only a switch INTO fireplace mode while the Wall is already up is an explicit selection that launches the
    // YouTube app; the Wall opening already in that mode never is (WallFireplace.kt). Keying the panel by session
    // keeps selections apart; its saveable state still survives process death within a session.
    var fireplaceSession by remember { mutableIntStateOf(0) }
    var fireplaceExplicit by remember { mutableStateOf(false) }
    var prevWallMode by remember { mutableStateOf(wallMode) }
    LaunchedEffect(wallMode) {
        if (wallMode == WallFireplace.MODE && prevWallMode != WallFireplace.MODE) {
            fireplaceSession++
            fireplaceExplicit = true
        }
        prevWallMode = wallMode
    }

    Box(
        Modifier
            .fillMaxSize()
            .hudBackground()
            .focusRequester(focus)
            .focusable()
            .onPreviewKeyEvent { e ->
                if (e.type != KeyEventType.KeyDown) return@onPreviewKeyEvent false
                when (e.key) {
                    Key.DirectionCenter, Key.Enter, Key.NumPadEnter -> {
                        if (wallMode == WallFireplace.MODE) {
                            fireplaceReopen++
                        } else {
                            manualView = if (shown == WallView.Agenda) WallView.Month else WallView.Agenda
                            manualAt = System.currentTimeMillis()
                        }
                        true
                    }
                    Key.DirectionRight -> { if (photos.isNotEmpty()) photoIndex = (photoIndex + 1) % photos.size; true }
                    Key.DirectionLeft -> { if (photos.isNotEmpty()) photoIndex = (photoIndex - 1 + photos.size) % photos.size; true }
                    else -> false
                }
            },
    ) {
        when {
            // The fireplace needs no wall feed or key, so it comes before the setup check.
            wallMode == WallFireplace.MODE -> key(fireplaceSession) {
                FireplacePanel(fireplaceReopen, explicit = fireplaceExplicit)
            }
            !Wall.configured -> NotSetUp()
            wallMode == "photos" -> PhotoPanel(photos.getOrNull(photoIndex), fade = false)
            shown == WallView.Month -> MonthView(feed, minute)
            else -> WallMain(feed, minute, feedError, spot, photos.getOrNull(photoIndex))
        }
        spoken?.let { line -> VoiceCaption(line, Modifier.align(Alignment.BottomCenter)) }
        if (night) Box(Modifier.fillMaxSize().background(Color.Black.copy(alpha = 0.78f)))
    }
}

/** The line Jarvis voice is speaking, on screen while it plays. */
@Composable
private fun VoiceCaption(line: String, modifier: Modifier) {
    Column(
        modifier
            .padding(bottom = 28.dp)
            .fillMaxWidth(0.7f)
            .background(McdColors.Navy.copy(alpha = 0.92f), HudShapeSmall)
            .border(1.dp, McdColors.Accent.copy(alpha = 0.7f), HudShapeSmall)
            .padding(horizontal = 22.dp, vertical = 14.dp),
    ) {
        Text("JARVIS", color = McdColors.Accent, fontSize = 13.sp, letterSpacing = 2.sp)
        Text(line, color = McdColors.White, fontSize = 22.sp, lineHeight = 30.sp, maxLines = 4, overflow = TextOverflow.Ellipsis)
    }
}

// ---------------- Photos ----------------

@Composable
private fun PhotoPanel(id: String?, fade: Boolean = true) {
    Crossfade(targetState = id, animationSpec = tween(1500), label = "wallPhoto") { pid ->
        if (pid == null) {
            EmptyPhotos()
        } else {
            val url = Wall.photoUrl(pid)
            // Slow zoom over the photo's 30 seconds.
            val zoom = remember(pid) { Animatable(1f) }
            LaunchedEffect(pid) { zoom.animateTo(1.06f, tween(PHOTO_MS.toInt() + 2000, easing = LinearEasing)) }
            Box(Modifier.fillMaxSize().clipToBounds()) {
                // Fill behind portrait photos: the same photo, cropped and dimmed (blurred on Android 12+).
                AsyncImage(
                    model = url, contentDescription = null, contentScale = ContentScale.Crop,
                    modifier = Modifier.fillMaxSize().graphicsLayer(alpha = 0.35f)
                        .let { if (Build.VERSION.SDK_INT >= 31) it.blur(28.dp) else it },
                )
                AsyncImage(
                    model = url, contentDescription = null, contentScale = ContentScale.Fit,
                    modifier = Modifier.fillMaxSize().graphicsLayer(scaleX = zoom.value, scaleY = zoom.value),
                )
                // Soft edge into the calendar panel.
                if (fade) Box(
                    Modifier.fillMaxHeight().width(60.dp).align(Alignment.CenterEnd)
                        .background(Brush.horizontalGradient(listOf(Color.Transparent, McdColors.Navy.copy(alpha = 0.7f)))),
                )
            }
        }
    }
}

@Composable
private fun EmptyPhotos() {
    Column(
        Modifier.fillMaxSize().padding(32.dp),
        verticalArrangement = Arrangement.Center,
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        HudRing(56.dp)
        Spacer(Modifier.height(14.dp))
        Text("No photos yet", style = broadcastStyle(22.sp))
        Spacer(Modifier.height(6.dp))
        Text("Scan to add photos from your phone.", color = McdColors.Muted, fontSize = 17.sp)
        Spacer(Modifier.height(16.dp))
        QrCode(Wall.uploadPage(), size = 150.dp)
    }
}

// ---------------- Agenda ----------------

@Composable
private fun ColumnScope.AgendaPanel(feed: Wall.Feed?, now: Long, error: String?, spot: WallSpotlight.Spot?, week: WorkWeek.Week?) {
    WallClock()
    feed?.weather?.let { w ->
        val today = w.days.firstOrNull()
        Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.padding(top = 2.dp)) {
            Text("${w.now}°", style = hudDisplayStyle(20.sp, McdColors.White, 0.5.sp))
            Spacer(Modifier.width(10.dp))
            Text(Wall.weatherLabel(w.code), color = McdColors.White, fontSize = 17.sp)
            if (today != null) {
                Spacer(Modifier.width(10.dp))
                Text(
                    "H ${today.hi}  L ${today.lo}" + (today.rain?.takeIf { it >= 30 }?.let { "  Rain $it%" } ?: ""),
                    color = McdColors.Muted, fontSize = 16.sp,
                )
            }
        }
    }
    BabyCard(feed, now)
    // The feed is built every 10 minutes. If none arrived for 45 minutes, say how old the calendar is.
    feed?.let { com.mcd.tv.data.WallFeedAge.note(it.generated, now) }?.let { note ->
        Text(note, color = McdColors.Muted, fontSize = 14.sp, modifier = Modifier.padding(top = 4.dp))
    }
    // 8, a bottom edge of 6 and a 58 dp week bar: with the baby card up, three days with one event each fit whole.
    Spacer(Modifier.height(8.dp))

    if (feed == null) {
        Text(if (error != null) "Can't load the calendar: $error" else "Loading the calendar…", color = McdColors.Muted, fontSize = 17.sp)
        return
    }

    val today = Day.ofMillis(now)
    val upcoming = remember(feed, today, now / 60_000) { agendaRows(feed, today, now, week?.takeIf { it.cells.isNotEmpty() }?.source) }
    if (spot != null) {
        Box(Modifier.weight(1f).fillMaxWidth().clipToBounds(), contentAlignment = Alignment.CenterStart) {
            HeadsUpCard(feed, spot)
        }
    } else AgendaList(feed, upcoming, Modifier.weight(1f).fillMaxWidth().clipToBounds())

    // School due dates in the next 10 days (school calendars, or titles starting with "SNHU"), so they never hide below the fold.
    val due = remember(feed, today) {
        feed.events.filter { e ->
            com.mcd.tv.data.VoiceLines.isSchool(feed, e) && e.lastDay >= today && e.firstDay <= Day.plus(today, 10) &&
                (e.end ?: Long.MAX_VALUE) >= now
        }.take(3)
    }
    if (due.isNotEmpty()) {
        Column(
            Modifier.fillMaxWidth().padding(top = 8.dp).border(1.dp, McdColors.Amber.copy(alpha = 0.6f), HudShapeSmall)
                .background(McdColors.Amber.copy(alpha = 0.08f), HudShapeSmall).padding(horizontal = 12.dp, vertical = 8.dp),
            verticalArrangement = Arrangement.spacedBy(3.dp),
        ) {
            Text("DUE SOON", style = hudLabelStyle(10.sp, McdColors.Amber))
            due.forEach { e ->
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text(dueLabel(e, today), color = McdColors.Amber, fontSize = 15.sp, modifier = Modifier.width(74.dp), maxLines = 1)
                    Text(e.title, color = McdColors.White, fontSize = 16.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
                }
            }
        }
    }

    // Every event row names its calendar. With the week bar taking height, the color key shows only to report trouble.
    if (week == null || error != null || feed.sources.any { it.error != null }) Legend(feed, error)
}

// ---------------- Heads-up ----------------

/** A one-off event coming up: "In 3 weeks", the title, the dates and the place. */
@Composable
private fun HeadsUpCard(feed: Wall.Feed, spot: WallSpotlight.Spot) {
    val color = Color(feed.sources.getOrNull(spot.event.source)?.color ?: 0xFF00E5FF)
    Row(
        Modifier.fillMaxWidth().height(IntrinsicSize.Min).border(1.dp, McdColors.Accent.copy(alpha = 0.6f), HudShapeSmall)
            .background(McdColors.Accent.copy(alpha = 0.08f), HudShapeSmall),
    ) {
        Box(Modifier.width(5.dp).fillMaxHeight().background(color))
        Column(Modifier.padding(horizontal = 16.dp, vertical = 12.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Text("HEADS-UP", style = hudLabelStyle(11.sp, McdColors.Accent))
            Text(spot.countdown, style = hudDisplayStyle(30.sp, McdColors.White, 0.5.sp), maxLines = 1)
            Text(spot.title, color = McdColors.White, fontSize = 21.sp, maxLines = 2, overflow = TextOverflow.Ellipsis)
            Text(spot.days, color = McdColors.Muted, fontSize = 16.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
            spot.location?.let { Text(it, color = McdColors.Muted, fontSize = 16.sp, maxLines = 1, overflow = TextOverflow.Ellipsis) }
        }
    }
}

// ---------------- Baby countdown ----------------

private val BabyBlue = Color(0xFF6EC1FF)

/**
 * Countdown to the baby's due date: the date set on the Control page, else an all-day calendar event called
 * "Due date" or "Baby due". Hidden when there is neither, or 3 weeks after the date.
 */
@Composable
private fun BabyCard(feed: Wall.Feed?, now: Long) {
    val today = Day.ofMillis(now)
    val due = BabyCountdown.parse(Prefs.wallDue)
        ?: feed?.events?.firstOrNull { it.allDay && BabyCountdown.isDueEvent(it.title) }?.day
        ?: return
    val s = remember(today, due) { BabyCountdown.state(today, due) } ?: return
    Column(
        Modifier.fillMaxWidth().padding(top = 8.dp).border(1.dp, BabyBlue.copy(alpha = 0.6f), HudShapeSmall)
            .background(BabyBlue.copy(alpha = 0.08f), HudShapeSmall).padding(horizontal = 12.dp, vertical = 8.dp),
    ) {
        val name = Prefs.wallBaby.trim()
        Text(name.ifEmpty { "Baby" }.uppercase(), style = hudLabelStyle(10.sp, BabyBlue))
        Text(s.headlineFor(name), style = hudDisplayStyle(22.sp, McdColors.White, 0.5.sp), maxLines = 1)
        Text(s.detail, color = McdColors.Muted, fontSize = 15.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
        Box(Modifier.padding(top = 6.dp).fillMaxWidth().height(4.dp).background(McdColors.Line.copy(alpha = 0.5f))) {
            Box(Modifier.fillMaxWidth(s.progress).height(4.dp).background(BabyBlue))
        }
    }
}

/**
 * The agenda rows that fit whole in the room above the work week (WallFit). A row is never cut in half: on
 * December 30, 2026 the third day's event was cut by the bar and read as a fault. Each row is one layout node.
 */
@Composable
private fun AgendaList(feed: Wall.Feed, rows: List<AgendaRow>, modifier: Modifier) {
    Layout(
        content = {
            rows.forEach { row ->
                when (row) {
                    is AgendaRow.Header -> Text(
                        row.text, style = hudLabelStyle(11.sp, if (row.today) McdColors.Accent else McdColors.Muted),
                        modifier = Modifier.padding(top = if (row.first) 0.dp else 6.dp),
                    )
                    is AgendaRow.Item -> EventRow(feed, row.event, row.day)
                    AgendaRow.Free -> Text("Nothing else today", color = McdColors.Muted, fontSize = 16.sp)
                }
            }
        },
        modifier = modifier,
    ) { measurables, constraints ->
        val gap = 6.dp.roundToPx()
        val placeables = measurables.map { it.measure(constraints.copy(minWidth = 0, minHeight = 0, maxHeight = Constraints.Infinity)) }
        val heights = IntArray(placeables.size) { placeables[it].height }
        val fits = if (!constraints.hasBoundedHeight) placeables.size else WallFit.count(
            heights, BooleanArray(placeables.size) { rows.getOrNull(it) is AgendaRow.Header }, gap, constraints.maxHeight,
        )
        // With no room for even one whole event, today's first rows still show (the edge clips them) and not a blank.
        val shown = if (fits == 0) minOf(2, placeables.size) else fits
        val height = if (constraints.hasBoundedHeight) constraints.maxHeight
        else (heights.sum() + gap * (placeables.size - 1).coerceAtLeast(0)).coerceAtLeast(constraints.minHeight)
        layout(if (constraints.hasBoundedWidth) constraints.maxWidth else constraints.minWidth, height) {
            var y = 0
            for (i in 0 until shown) {
                placeables[i].placeRelative(0, y)
                y += heights[i] + gap
            }
        }
    }
}

private sealed interface AgendaRow {
    data class Header(val text: String, val today: Boolean, val first: Boolean) : AgendaRow
    data class Item(val event: Wall.Event, val day: Int) : AgendaRow
    data object Free : AgendaRow
}

/**
 * Today (events not yet over) and then each following day with events, at most 13 rows in all. [weekSource]: the
 * calendar in the week bar below; its seven days are there, so here they would only push other events off.
 */
private fun agendaRows(feed: Wall.Feed, today: Int, now: Long, weekSource: Int?): List<AgendaRow> {
    val out = mutableListOf<AgendaRow>()
    var day = today
    for (i in 0 until 14) {
        val events = feed.events
            .filter { it.isOn(day) && (it.allDay || (it.end ?: 0) > now || day != today) }
            .filter { i >= WorkWeek.DAYS || it.source != weekSource }
            .sortedWith(compareBy<Wall.Event>({ !it.allDay }, { it.start ?: 0 }))
        if (events.isNotEmpty() || i == 0) {
            if (out.size >= 12) break
            out += AgendaRow.Header(dayHeader(day, today), today = i == 0, first = i == 0)
            if (events.isEmpty()) out += AgendaRow.Free
            events.forEach { if (out.size < 13) out += AgendaRow.Item(it, day) }
        }
        day = Day.plus(day, 1)
    }
    return out
}

@Composable
private fun EventRow(feed: Wall.Feed, e: Wall.Event, day: Int) {
    val src = feed.sources.getOrNull(e.source)
    val color = Color(src?.color ?: 0xFF00E5FF)
    Row(verticalAlignment = Alignment.CenterVertically) {
        Box(Modifier.width(4.dp).height(36.dp).background(color))
        Spacer(Modifier.width(10.dp))
        Column(Modifier.weight(1f)) {
            Text(e.title, color = McdColors.White, fontSize = 18.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
            Text(
                listOfNotNull(timeLabel(e, day), src?.tag?.takeIf { it.isNotBlank() }).joinToString("  ·  "),
                color = McdColors.Muted, fontSize = 14.sp, maxLines = 1, overflow = TextOverflow.Ellipsis,
            )
        }
    }
}

@Composable
private fun WallClock() {
    val now by produceState(System.currentTimeMillis()) {
        while (true) {
            value = System.currentTimeMillis()
            delay(1000 - value % 1000 + 20)
        }
    }
    val d = Date(now)
    Row(verticalAlignment = Alignment.Bottom) {
        Text(SimpleDateFormat("h:mm", Locale.US).format(d), style = hudDisplayStyle(46.sp, McdColors.White, 1.sp))
        Spacer(Modifier.width(6.dp))
        Text(
            SimpleDateFormat("a", Locale.US).format(d), style = hudLabelStyle(14.sp, McdColors.Accent),
            modifier = Modifier.padding(bottom = 9.dp),
        )
    }
    Text(SimpleDateFormat("EEEE  ·  MMMM d", Locale.US).format(d).uppercase(), style = hudLabelStyle(12.sp, McdColors.Muted))
}

@Composable
private fun Legend(feed: Wall.Feed, error: String?) {
    Row(
        Modifier.fillMaxWidth().padding(top = 10.dp),
        horizontalArrangement = Arrangement.spacedBy(12.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        feed.sources.forEach { s ->
            Row(verticalAlignment = Alignment.CenterVertically) {
                Box(Modifier.size(9.dp).background(Color(s.color), CircleShape))
                Spacer(Modifier.width(4.dp))
                Text(s.tag, color = if (s.error != null) McdColors.Coral else McdColors.Muted, fontSize = 13.sp, maxLines = 1)
            }
        }
        if (error != null) {
            Spacer(Modifier.weight(1f))
            Text("Offline", color = McdColors.Coral, fontSize = 13.sp)
        }
    }
}

/** The everyday view: the photo, the clock and agenda beside it, and the work week along the bottom. */
@Composable
private fun WallMain(feed: Wall.Feed?, minute: Long, feedError: String?, spot: WallSpotlight.Spot?, photo: String?) {
    val today = Day.ofMillis(minute)
    val week = remember(feed, today, minute) { feed?.let { WorkWeek.of(it, today, minute) } }
    Column(Modifier.fillMaxSize()) {
        Row(Modifier.weight(1f).fillMaxWidth()) {
            Box(Modifier.weight(0.62f).fillMaxHeight()) { PhotoPanel(photo) }
            Column(
                Modifier.weight(0.38f).fillMaxHeight().background(McdColors.Navy.copy(alpha = 0.6f))
                    .padding(start = 20.dp, end = 22.dp, top = 18.dp, bottom = 6.dp),
            ) {
                AgendaPanel(feed, minute, feedError, spot, week)
            }
        }
        week?.let { WorkWeekBar(it, today) }
    }
}

/** The everyday view with a made-up, busy feed, for the screenshot page (ui/QaGallery.kt): the emulator has no Wall. */
@Composable
internal fun WallMainSample() {
    val now = remember { System.currentTimeMillis() }
    val today = Day.ofMillis(now)
    fun at(day: Int, h: Int, m: Int = 0) =
        Day.calendar(Day.plus(today, day)).apply { set(Calendar.HOUR_OF_DAY, h); set(Calendar.MINUTE, m) }.timeInMillis
    fun timed(s: Int, t: String, day: Int, a: Int, b: Int) = Wall.Event(s, t, at(day, a), at(day, b))
    val feed = Wall.Feed(
        now,
        listOf(
            Wall.Source("Home", "Home", 0xFF7C9CFF, "personal", null), Wall.Source("School", "School", 0xFFFFB300, "school", null),
            Wall.Source("Partner's work schedule", "Partner", 0xFFC084FC, "work", null),
        ),
        listOf(
            timed(2, "Unit - 7a-7p", 0, 7, 19), Wall.Event(2, "Unit - Call", at(0, 20), at(0, 20, 1)), timed(2, "Unit - 7a-3p", 2, 7, 15),
            Wall.Event(2, "Unit - Call", at(3, 8), at(3, 8, 1)), Wall.Event(2, "Unit - 24 Hour", at(4, 7), at(5, 6, 59)),
            Wall.Event(0, "Trash day", day = today), timed(0, "Dentist", 1, 9, 10), timed(0, "Practice", 1, 17, 18), timed(0, "Dinner with friends", 2, 18, 20),
            Wall.Event(0, "Due date", day = Day.plus(today, 50)), Wall.Event(1, "Module 5 paper", at(3, 23, 59), at(3, 23, 59)),
        ).sortedBy { it.start ?: at(0, 0) },
        Wall.Weather(48, 2, listOf(Wall.WeatherDay(today, 55, 38, 2, 40))),
    )
    Box(Modifier.fillMaxSize().hudBackground()) { WallMain(feed, now, null, null, null) }
}

// ---------------- Work week ----------------

/** The running week of the work calendar along the bottom: today and the next six days, big enough to read across a room. */
@Composable
internal fun WorkWeekBar(week: WorkWeek.Week, today: Int) {
    val color = Color(week.color)
    Column(Modifier.fillMaxWidth().background(McdColors.Navy.copy(alpha = 0.85f))) {
        Box(Modifier.fillMaxWidth().height(1.dp).background(color.copy(alpha = 0.6f)))
        Row(
            Modifier.fillMaxWidth().height(58.dp).padding(start = 20.dp, end = 22.dp, top = 5.dp, bottom = 5.dp),
            horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically,
        ) {
            Column(Modifier.width(118.dp)) {
                // The bar holds two lines here: the name takes both, or one when "Read 12 hours ago" needs the other.
                val aged = week.note?.takeIf { week.cells.isNotEmpty() }
                Text(week.name.uppercase(), style = hudLabelStyle(11.sp, color), maxLines = if (aged == null) 2 else 1, overflow = TextOverflow.Ellipsis)
                aged?.let { Text(it, color = McdColors.Coral, fontSize = 11.sp, maxLines = 1) }
            }
            if (week.cells.isEmpty()) week.note?.let { Text(it, color = McdColors.Muted, fontSize = 17.sp) }
            week.cells.forEach { c ->
                val isToday = c.day == today
                Column(
                    Modifier.weight(1f).fillMaxHeight()
                        .background(if (c.off) Color.Transparent else color.copy(alpha = 0.16f), HudShapeTiny)
                        .border(if (isToday) 2.dp else 1.dp, if (isToday) McdColors.Accent else McdColors.Line.copy(alpha = 0.5f), HudShapeTiny)
                        .padding(horizontal = 8.dp),
                    verticalArrangement = Arrangement.Center,
                ) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Text(
                            if (isToday) "TODAY" else SimpleDateFormat("EEE d", Locale.US).format(Day.calendar(c.day).time).uppercase(),
                            style = hudLabelStyle(10.sp, if (isToday) McdColors.Accent else McdColors.Muted), maxLines = 1,
                        )
                        Spacer(Modifier.weight(1f))
                        c.extra?.let { Text(it, color = color, fontSize = 13.sp, maxLines = 1, softWrap = false) }
                    }
                    Text(c.main, style = hudDisplayStyle(19.sp, if (c.off) McdColors.Muted else McdColors.White, 0.3.sp), maxLines = 1, softWrap = false)
                }
            }
        }
    }
}

/** The week bar with fixed samples, for the screenshot page (ui/QaGallery.kt): a full week, an old one, an unreadable one. */
@Composable
internal fun WorkWeekSamples() {
    val today = 20261229
    fun week(vararg main: String, note: String? = null) = WorkWeek.Week(
        0, "Partner's work schedule", 0xFFC084FC,
        main.mapIndexed { i, m -> m.split("|").let { WorkWeek.Cell(Day.plus(today, i), it[0], it.getOrNull(1), off = it[0] == "Off") } }, note,
    )
    Column(verticalArrangement = Arrangement.spacedBy(14.dp)) {
        WorkWeekBar(week("7a-7p", "Off", "7a-7p|+ Call", "Call", "24 hours", "Until 7a", "7a-3p"), today)
        WorkWeekBar(week("7p-7:30a|+ Until 7:30a", "Off", "Until 7:30a|+ Call", "Off", "7:30a-3:30p", "Off", "Off", note = "Read 12 hours ago"), today)
        WorkWeekBar(week(note = "Can't read this calendar right now."), today)
    }
}

// ---------------- Month ----------------

@Composable
private fun MonthView(feed: Wall.Feed?, now: Long) {
    val today = Day.ofMillis(now)
    val first = Day.of(Day.year(today), Day.month(today), 1)
    // The grid starts on the Sunday on or before the 1st.
    val gridStart = Day.plus(first, -(Day.weekday(first) - Calendar.SUNDAY))
    val daysInMonth = Day.calendar(first).getActualMaximum(Calendar.DAY_OF_MONTH)
    val weeks = (Day.weekday(first) - Calendar.SUNDAY + daysInMonth + 6) / 7

    Column(Modifier.fillMaxSize().padding(horizontal = 24.dp, vertical = 16.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text(
                SimpleDateFormat("MMMM yyyy", Locale.US).format(Day.calendar(today).time).uppercase(),
                style = broadcastStyle(26.sp),
            )
            Spacer(Modifier.weight(1f))
            Column(horizontalAlignment = Alignment.End) { WallClock() }
        }
        Spacer(Modifier.height(8.dp))
        Row(Modifier.fillMaxWidth()) {
            listOf("SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT").forEach {
                Text(it, style = hudLabelStyle(11.sp, McdColors.Muted), modifier = Modifier.weight(1f).padding(start = 6.dp))
            }
        }
        Spacer(Modifier.height(4.dp))
        Column(Modifier.weight(1f).fillMaxWidth()) {
            for (w in 0 until weeks) {
                Row(Modifier.weight(1f).fillMaxWidth()) {
                    for (c in 0 until 7) {
                        val day = Day.plus(gridStart, w * 7 + c)
                        MonthCell(feed, day, today, inMonth = Day.month(day) == Day.month(today), modifier = Modifier.weight(1f).fillMaxHeight())
                    }
                }
            }
        }
    }
}

@Composable
private fun MonthCell(feed: Wall.Feed?, day: Int, today: Int, inMonth: Boolean, modifier: Modifier) {
    val isToday = day == today
    val events = feed?.events?.filter { it.isOn(day) }?.sortedWith(compareBy<Wall.Event>({ !it.allDay }, { it.start ?: 0 })).orEmpty()
    Column(
        modifier
            .border(if (isToday) 2.dp else 0.5.dp, if (isToday) McdColors.Accent else McdColors.Line.copy(alpha = 0.5f))
            .background(if (isToday) McdColors.Accent.copy(alpha = 0.08f) else Color.Transparent)
            .padding(horizontal = 5.dp, vertical = 3.dp)
            .clipToBounds(),
        verticalArrangement = Arrangement.spacedBy(1.dp),
    ) {
        Text(
            Day.dom(day).toString(),
            style = hudDisplayStyle(12.sp, if (isToday) McdColors.Accent else if (inMonth) McdColors.White else McdColors.Muted.copy(alpha = 0.4f), 0.5.sp),
        )
        val max = 3
        events.take(max).forEach { e ->
            val color = Color(feed?.sources?.getOrNull(e.source)?.color ?: 0xFF00E5FF)
            Row(verticalAlignment = Alignment.CenterVertically) {
                Box(Modifier.size(6.dp).background(color, CircleShape))
                Spacer(Modifier.width(3.dp))
                Text(
                    (if (e.allDay) "" else shortTime(e.start ?: 0) + " ") + e.title,
                    color = if (inMonth) McdColors.White else McdColors.Muted.copy(alpha = 0.5f),
                    fontSize = 11.sp, maxLines = 1, overflow = TextOverflow.Ellipsis,
                )
            }
        }
        if (events.size > max) Text("+${events.size - max} more", color = McdColors.Muted, fontSize = 10.sp)
    }
}

// ---------------- Not set up ----------------

@Composable
private fun NotSetUp() {
    Column(
        Modifier.fillMaxSize().padding(48.dp),
        verticalArrangement = Arrangement.Center,
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        HudRing(64.dp)
        Spacer(Modifier.height(16.dp))
        Text("JARVIS WALL", style = broadcastStyle(26.sp))
        Spacer(Modifier.height(10.dp))
        Text(
            "Not set up yet. On your phone, open the Control page and paste the wall key in the Wall section.",
            color = McdColors.Muted, fontSize = 18.sp,
        )
    }
}

// ---------------- Labels ----------------

private fun dayHeader(day: Int, today: Int): String = when (day) {
    today -> "TODAY"
    Day.plus(today, 1) -> "TOMORROW"
    else -> SimpleDateFormat("EEEE  ·  MMM d", Locale.US).format(Day.calendar(day).time).uppercase()
}

private fun timeLabel(e: Wall.Event, day: Int): String {
    if (e.allDay) return if (e.lastDay > day) "All day, through " + SimpleDateFormat("EEE", Locale.US).format(Day.calendar(e.lastDay).time) else "All day"
    val s = e.start ?: return ""
    val en = e.end ?: s
    val fmt = SimpleDateFormat("h:mm a", Locale.US)
    return when {
        e.firstDay < day && e.lastDay > day -> "All day"
        e.firstDay < day -> "Until " + fmt.format(Date(en))
        e.lastDay > day -> "From " + fmt.format(Date(s))
        en - s <= 60_000 -> fmt.format(Date(s)) // a deadline, not a meeting
        else -> fmt.format(Date(s)) + " to " + fmt.format(Date(en))
    }
}

/** "9a", "1:30p". */
private fun shortTime(ms: Long): String {
    val c = Calendar.getInstance().apply { timeInMillis = ms }
    val h = c.get(Calendar.HOUR).let { if (it == 0) 12 else it }
    val m = c.get(Calendar.MINUTE)
    val ap = if (c.get(Calendar.AM_PM) == Calendar.AM) "a" else "p"
    return if (m == 0) "$h$ap" else "$h:${m.toString().padStart(2, '0')}$ap"
}

private fun dueLabel(e: Wall.Event, today: Int): String {
    val d = e.firstDay
    return when (d) {
        today -> "Today"
        Day.plus(today, 1) -> "Tomorrow"
        else -> SimpleDateFormat("EEE M/d", Locale.US).format(Day.calendar(d).time)
    }
}

// ---------------- Fireplace ----------------

/**
 * The fireplace wallpaper. Why it plays in the TV's YouTube app, and what it falls back to: data/WallFireplace.kt.
 * The app launches ONLY on an explicit action, and only the YouTube packages, never a generic intent: Fireplace
 * selected while the Wall is up ([explicit]), or OK ([reopen] count from the Wall's key handler) on the calm state.
 * With no YouTube app the embed plays here; if it errors, has ended or is not playing within [FIREPLACE_START_MS],
 * the cached clip loops until the mode is selected again: the Wall is furniture, so no error screen.
 * In-app states keep the ScreenAwake.WALL hold and the 11 PM night dim; inside the YouTube app, its own playback
 * keeps the screensaver away and Jarvis's dim cannot apply.
 */
@Composable
private fun FireplacePanel(reopen: Int, explicit: Boolean) {
    val context = LocalContext.current
    // True when no YouTube app package is installed: embed/clip play under an install prompt
    // and OK opens the Appstore listing. Rechecked on every launch attempt, so installing the
    // app and pressing OK goes straight to the YouTube app.
    var appMissing by rememberSaveable { mutableStateOf(!youtubeAppInstalled(context)) }
    // Saveable so process death while YouTube is in front restores RETURNED, not a relaunch.
    // A passive entry (Wall/app opened in fireplace mode) starts calm or on the embed;
    // only an explicit selection starts at LAUNCH.
    var panelName by rememberSaveable {
        mutableStateOf(
            WallFireplace.initialPanel(
                if (explicit) WallFireplace.Entry.SELECTED else WallFireplace.Entry.OPENED,
                appInstalled = !appMissing,
            ).name
        )
    }
    val panel = WallFireplace.Panel.valueOf(panelName)

    fun launch() {
        appMissing = !youtubeAppInstalled(context)
        val opened = !appMissing && openYouTube(context, WallFireplace.YOUTUBE_ID)
        if (!opened) {
            com.mcd.tv.data.RecentErrors.note(
                if (appMissing) "Wall fireplace: YouTube app not installed; using the in-app player"
                else "Wall fireplace: no YouTube app opened the stream; using the in-app player"
            )
        }
        panelName = WallFireplace.afterLaunch(opened).name
    }

    // Once per explicit selection. A passive entry never reaches LAUNCH, and recomposition
    // and returning from YouTube keep the saved panel, so this never relaunches under John.
    LaunchedEffect(Unit) {
        if (panel == WallFireplace.Panel.LAUNCH) launch()
    }
    // OK on the calm state opens the YouTube app. OK on the embed/clip while the app is
    // missing opens its Appstore listing (or launches it, if John just installed it).
    // OK anywhere else in fireplace mode does nothing. Only counts past the one this panel
    // started with count, so an earlier session's OK presses cannot fire here.
    var seenReopen by remember { mutableIntStateOf(reopen) }
    LaunchedEffect(reopen) {
        if (reopen > seenReopen) {
            seenReopen = reopen
            when (WallFireplace.okAction(panel, appMissing, youtubeAppInstalled(context))) {
                WallFireplace.OkAction.OPEN_APP -> launch()
                WallFireplace.OkAction.OPEN_STORE ->
                    if (!openYouTubeAppstore(context)) {
                        com.mcd.tv.data.RecentErrors.note("Wall fireplace: could not open the Amazon Appstore listing")
                    }
                WallFireplace.OkAction.NONE -> Unit
            }
        }
    }

    Box(Modifier.fillMaxSize()) {
        when (panel) {
            // Brief: the YouTube app is taking the screen (or the launch is being attempted).
            WallFireplace.Panel.LAUNCH -> Box(Modifier.fillMaxSize().background(Color.Black))
            WallFireplace.Panel.RETURNED -> FireplaceReturnedPanel()
            WallFireplace.Panel.EMBED -> FireplaceYouTubePanel {
                panelName = WallFireplace.afterEmbedFailure().name
            }
            WallFireplace.Panel.CLIP -> FireplaceClipPanel()
        }
        if (appMissing && (panel == WallFireplace.Panel.EMBED || panel == WallFireplace.Panel.CLIP)) {
            FireplaceInstallPrompt(Modifier.align(Alignment.BottomCenter))
        }
    }
}

/**
 * Shown over the in-app fallback when no YouTube app is installed on this TV: the fireplace
 * still plays, and OK opens the app's Amazon Appstore listing so John can install it with
 * the remote (no browser involved). Dim pill, so the Wall stays furniture.
 */
@Composable
private fun FireplaceInstallPrompt(modifier: Modifier = Modifier) {
    Box(
        modifier
            .padding(bottom = 36.dp)
            .background(Color.Black.copy(alpha = 0.55f), CircleShape)
            .padding(horizontal = 28.dp, vertical = 12.dp),
    ) {
        Text(
            "YouTube app isn't installed on this TV. Press OK to get it from the Amazon Appstore.",
            color = McdColors.White.copy(alpha = 0.75f), fontSize = 20.sp,
        )
    }
}

/**
 * The calm fireplace state: Wall/app opened in fireplace mode, or John backed out of the
 * YouTube app. Calm, dim, nothing bright or busy, and nothing launches on its own. OK opens
 * the fireplace in YouTube; Back leaves the Wall to Home, so Settings (and turning the
 * fireplace off) is always reachable. Text is dim so an unattended Wall does not sit on a
 * bright static screen.
 */
@Composable
private fun FireplaceReturnedPanel() {
    Box(Modifier.fillMaxSize().background(Color.Black), contentAlignment = Alignment.Center) {
        Column(horizontalAlignment = Alignment.CenterHorizontally) {
            Text(
                "Fireplace is in the YouTube app",
                color = McdColors.White.copy(alpha = 0.55f), fontSize = 30.sp,
            )
            Spacer(Modifier.height(14.dp))
            Text(
                "Press OK to open it. Back leaves the Wall.",
                color = McdColors.White.copy(alpha = 0.4f), fontSize = 20.sp,
            )
        }
    }
}

private const val FIREPLACE_START_MS = 45_000L

/**
 * The YouTube live fireplace through the official embed (IFrame API in a WebView, the WebScreen
 * pattern): JavaScript on, no user gesture needed for media, audio unmuted on ready. The WebView
 * is not focusable, so D-pad/OK/Back stay with the Wall's own focus box exactly like other modes.
 * Leaving the Wall or switching mode destroys the WebView, so no audio leaks after exit.
 */
@android.annotation.SuppressLint("SetJavaScriptEnabled")
@Composable
private fun FireplaceYouTubePanel(onFallback: () -> Unit) {
    val context = LocalContext.current
    val activity = context as? android.app.Activity
    var playing by remember { mutableStateOf(false) }
    var failed by remember { mutableStateOf(false) }
    val mainHandler = remember { android.os.Handler(android.os.Looper.getMainLooper()) }
    var fullscreenView by remember { mutableStateOf<android.view.View?>(null) }

    // No playback in time (network down, embed blocked): fall back instead of a black Wall.
    LaunchedEffect(playing, failed) {
        if (!playing && !failed) {
            delay(FIREPLACE_START_MS)
            if (!playing && !failed) {
                failed = true
                com.mcd.tv.data.RecentErrors.note("Wall fireplace stream did not start; using the cached clip")
                onFallback()
            }
        }
    }

    val web = remember {
        android.webkit.WebView(context).apply {
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true
            settings.mediaPlaybackRequiresUserGesture = false // autoplay WITH sound is the point
            settings.setSupportMultipleWindows(false)
            settings.javaScriptCanOpenWindowsAutomatically = false
            // Third-party cookies on so the embed player frame works normally. (No sign-in here:
            // Google blocks it in embedded WebViews, which is why the YouTube app is primary.)
            val cm = android.webkit.CookieManager.getInstance()
            cm.setAcceptCookie(true)
            cm.setAcceptThirdPartyCookies(this, true)
            setBackgroundColor(android.graphics.Color.BLACK)
            isFocusable = false // the Wall's focus box keeps the remote; never trap D-pad here
            layoutParams = ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
            addJavascriptInterface(object {
                @android.webkit.JavascriptInterface
                fun onPlaying() { mainHandler.post { playing = true } }

                @android.webkit.JavascriptInterface
                fun onError(code: Int) {
                    mainHandler.post {
                        if (!failed) {
                            failed = true
                            com.mcd.tv.data.RecentErrors.note("Wall fireplace stream error $code; using the cached clip")
                            onFallback()
                        }
                    }
                }
            }, "JarvisFireplace")
            webViewClient = object : android.webkit.WebViewClient() {
                override fun shouldOverrideUrlLoading(
                    view: android.webkit.WebView,
                    request: android.webkit.WebResourceRequest,
                ): Boolean {
                    // Frames (the player itself) always load; the main frame never navigates
                    // away from YouTube (no click-throughs, no ad hijacks on a wall TV).
                    if (!request.isForMainFrame) return false
                    val host = request.url.host ?: return true
                    return !(host == "youtube.com" || host.endsWith(".youtube.com"))
                }

                override fun onReceivedError(
                    view: android.webkit.WebView,
                    request: android.webkit.WebResourceRequest,
                    error: android.webkit.WebResourceError,
                ) {
                    if (request.isForMainFrame && !failed) {
                        failed = true
                        com.mcd.tv.data.RecentErrors.note("Wall fireplace page failed to load; using the cached clip")
                        onFallback()
                    }
                }
            }
            webChromeClient = object : android.webkit.WebChromeClient() {
                override fun onShowCustomView(view: android.view.View, callback: CustomViewCallback) {
                    val decor = activity?.window?.decorView as? android.widget.FrameLayout ?: return
                    decor.addView(view, android.widget.FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
                    fullscreenView = view
                }

                override fun onHideCustomView() {
                    val decor = activity?.window?.decorView as? android.widget.FrameLayout
                    fullscreenView?.let { decor?.removeView(it) }
                    fullscreenView = null
                }
            }
            loadDataWithBaseURL("https://www.youtube.com", WallFireplace.embedHtml(), "text/html", "UTF-8", null)
        }
    }

    DisposableEffect(web) {
        onDispose {
            fullscreenView?.let { (activity?.window?.decorView as? android.widget.FrameLayout)?.removeView(it) }
            web.stopLoading()
            web.loadUrl("about:blank") // stop audio now, not whenever destroy gets around to it
            web.removeJavascriptInterface("JarvisFireplace")
            web.destroy()
        }
    }

    Box(Modifier.fillMaxSize().background(Color.Black)) {
        AndroidView(factory = { web }, modifier = Modifier.fillMaxSize())
    }
}

/**
 * Fallback fireplace: the cached Mixkit loop, muted, full-screen, no overlay. First play streams
 * from the source while a copy downloads into filesDir; later plays use the local copy, so it
 * works offline. If playback fails it retries once from the source, then shows plain black.
 */
@OptIn(UnstableApi::class)
@Composable
private fun FireplaceClipPanel() {
    val context = LocalContext.current
    val cache = remember {
        java.io.File(java.io.File(context.filesDir, WallFireplace.CACHE_DIR), WallFireplace.CACHE_FILE)
    }
    var source by remember {
        mutableStateOf(
            if (WallFireplace.needsDownload(cache.length())) WallFireplace.URL
            else android.net.Uri.fromFile(cache).toString()
        )
    }
    // Fetch the local copy once, in the background, while the stream plays.
    LaunchedEffect(Unit) {
        if (WallFireplace.needsDownload(cache.length())) {
            runCatching { downloadFireplace(cache) }
                .onFailure { com.mcd.tv.data.RecentErrors.note("Wall fireplace download failed: ${it.message}") }
        }
    }
    val player = remember(source) {
        ExoPlayer.Builder(context).build().apply {
            setMediaItem(MediaItem.fromUri(source))
            repeatMode = Player.REPEAT_MODE_ONE
            volume = 0f
            playWhenReady = true
            prepare()
        }
    }
    DisposableEffect(player) {
        val listener = object : Player.Listener {
            override fun onPlayerError(error: androidx.media3.common.PlaybackException) {
                // A bad cached copy must not wedge the Wall: drop it and stream from the source.
                if (source != WallFireplace.URL) {
                    cache.delete()
                    source = WallFireplace.URL
                } else {
                    com.mcd.tv.data.RecentErrors.note("Wall fireplace cannot play: ${error.errorCodeName}")
                }
            }
        }
        player.addListener(listener)
        onDispose {
            player.removeListener(listener)
            player.release()
        }
    }
    Box(Modifier.fillMaxSize().background(Color.Black)) {
        AndroidView(
            factory = { ctx ->
                PlayerView(ctx).apply {
                    layoutParams = ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
                    useController = false
                    setShutterBackgroundColor(android.graphics.Color.BLACK)
                    resizeMode = AspectRatioFrameLayout.RESIZE_MODE_ZOOM
                    isFocusable = false
                    this.player = player
                }
            },
            update = { it.player = player },
            modifier = Modifier.fillMaxSize(),
        )
    }
}

/** Downloads the fireplace loop to [cache] via a temp file, so a partial download is never played. */
private suspend fun downloadFireplace(cache: java.io.File) {
    kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.IO) {
        cache.parentFile?.mkdirs()
        val tmp = java.io.File(cache.parentFile, cache.name + ".part")
        val c = java.net.URL(WallFireplace.URL).openConnection() as java.net.HttpURLConnection
        try {
            c.connectTimeout = 20_000
            c.readTimeout = 60_000
            c.instanceFollowRedirects = true
            check(c.responseCode in 200..299) { "HTTP ${c.responseCode}" }
            c.inputStream.use { input -> tmp.outputStream().use { input.copyTo(it) } }
        } finally {
            c.disconnect()
        }
        check(!WallFireplace.needsDownload(tmp.length())) { "download too small (${tmp.length()} bytes)" }
        check(tmp.renameTo(cache)) { "could not save the fireplace loop" }
    }
}
