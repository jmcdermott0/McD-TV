package com.mcd.tv.ui

import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxScope
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.tv.material3.Border
import androidx.tv.material3.Card
import androidx.tv.material3.CardDefaults
import androidx.tv.material3.ClickableSurfaceDefaults
import androidx.tv.material3.Text
import kotlinx.coroutines.delay
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/** Cards, rows and panels. */
val HudShape: Shape = RoundedCornerShape(6.dp)

/** Buttons, tabs and chips. */
val HudShapeSmall: Shape = RoundedCornerShape(5.dp)

/** Little badges. */
val HudShapeTiny: Shape = RoundedCornerShape(3.dp)

/** White outline over the content, for a picture that is selected or has focus (Multiview tiles). */
fun Modifier.selectedOutline(visible: Boolean, width: Dp = 3.dp): Modifier =
    if (!visible) this else drawWithContent {
        drawContent()
        val w = width.toPx()
        drawRect(Color.White, topLeft = Offset(w / 2f, w / 2f), size = Size(size.width - w, size.height - w), style = Stroke(w))
    }

@Composable
private fun hudCardBorder() = CardDefaults.border(
    border = Border(border = BorderStroke(0.dp, Color.Transparent), shape = HudShape),
    focusedBorder = Border(border = BorderStroke(2.5.dp, McdColors.Accent), shape = HudShape),
)

/** Border for clickable tv-material Surfaces (rows, list items). */
@Composable
fun hudSurfaceBorder() = ClickableSurfaceDefaults.border(
    border = Border(border = BorderStroke(0.dp, Color.Transparent), shape = HudShape),
    focusedBorder = Border(border = BorderStroke(2.5.dp, McdColors.Accent), shape = HudShape),
)

/**
 * The card under every poster and tile. Focus = a white outline and a slight grow. [content] gets whether the
 * card has focus.
 */
@Composable
fun HudCard(
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    onLongClick: (() -> Unit)? = null,
    focusedScale: Float = 1.05f,
    content: @Composable BoxScope.(focused: Boolean) -> Unit,
) {
    var focused by remember { mutableStateOf(false) }
    Card(
        onClick = onClick,
        onLongClick = onLongClick,
        modifier = modifier.onFocusChanged { focused = it.isFocused },
        shape = CardDefaults.shape(shape = HudShape),
        colors = CardDefaults.colors(containerColor = McdColors.Card, focusedContainerColor = McdColors.Raised),
        border = hudCardBorder(),
        scale = CardDefaults.scale(focusedScale = focusedScale),
    ) {
        Box(Modifier.fillMaxSize()) {
            content(focused)
        }
    }
}

/** Static panel (settings sections, setup pages). */
@Composable
fun HudPanel(modifier: Modifier = Modifier, padding: Dp = 18.dp, content: @Composable ColumnScope.() -> Unit) {
    Column(
        modifier
            .background(McdColors.Card, HudShape)
            .padding(padding),
        verticalArrangement = Arrangement.spacedBy(10.dp),
        content = content,
    )
}

/** Red "Live" badge (the only red in the app). */
@Composable
fun LiveBadge(modifier: Modifier = Modifier, text: String = "Live") {
    Text(
        text,
        style = labelStyle(9.sp, Color.White).copy(fontWeight = FontWeight.Bold),
        maxLines = 1,
        modifier = modifier
            .background(McdColors.LiveRed, HudShapeTiny)
            .padding(horizontal = 6.dp, vertical = 2.dp),
    )
}

/** Loading indicator: one turning arc. */
@Composable
fun HudSpinner(modifier: Modifier = Modifier, diameter: Dp = 24.dp, color: Color = McdColors.Accent) {
    val spin = rememberInfiniteTransition(label = "spinner")
    val angle by spin.animateFloat(
        initialValue = 0f,
        targetValue = 360f,
        animationSpec = infiniteRepeatable(tween(durationMillis = 900, easing = LinearEasing)),
        label = "spinner-angle",
    )
    Canvas(modifier.size(diameter)) {
        val sw = (size.minDimension * 0.1f).coerceAtLeast(2.dp.toPx())
        val d = size.minDimension
        val at = Offset(sw / 2f, sw / 2f)
        val arc = Size(d - sw, d - sw)
        drawArc(color.copy(alpha = 0.2f), startAngle = 0f, sweepAngle = 360f, useCenter = false, topLeft = at, size = arc, style = Stroke(sw))
        drawArc(color, startAngle = angle, sweepAngle = 90f, useCenter = false, topLeft = at, size = arc, style = Stroke(sw, cap = StrokeCap.Round))
    }
}

/** One score as text: "8.2 TMDB", the number bright and the source gray. */
@Composable
fun ScoreText(value: String, source: String, modifier: Modifier = Modifier) {
    Row(modifier, verticalAlignment = Alignment.CenterVertically) {
        Text(value, style = numberStyle(14.sp), maxLines = 1)
        Text(source, style = labelStyle(11.sp), maxLines = 1, modifier = Modifier.padding(start = 4.dp))
    }
}

/** Clock in the top bar: "7:42 PM", updated on each minute. */
@Composable
fun HudClock(modifier: Modifier = Modifier) {
    val now by produceState(System.currentTimeMillis()) {
        while (true) {
            val t = System.currentTimeMillis()
            value = t
            delay(60_000L - t % 60_000L + 50L)
        }
    }
    val time = remember(now / 60_000L) { SimpleDateFormat("h:mm a", Locale.US).format(Date(now)) }
    Text(time, style = numberStyle(14.sp, McdColors.Muted), maxLines = 1, modifier = modifier)
}
