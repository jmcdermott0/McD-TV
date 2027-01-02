package com.mcd.tv.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.tv.material3.Text

/**
 * A D-pad friendly tile with a title and a line of text.
 */
@Composable
fun TileCard(
    title: String,
    subtitle: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
) {
    HudCard(onClick = onClick, modifier = modifier.width(300.dp).height(168.dp)) { focused ->
        Box(
            modifier = Modifier
                .fillMaxSize()
                .background(
                    Brush.linearGradient(
                        listOf(McdColors.Raised, McdColors.Card),
                    ),
                ),
        )
        Column(
            modifier = Modifier
                .align(Alignment.BottomStart)
                .padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(4.dp),
        ) {
            Text(
                text = title,
                style = titleStyle(18.sp, if (focused) McdColors.AccentBright else McdColors.White),
                maxLines = 2,
                overflow = TextOverflow.Ellipsis,
            )
            Text(
                text = subtitle,
                color = McdColors.Muted,
                fontSize = 14.sp,
                maxLines = 2,
                overflow = TextOverflow.Ellipsis,
            )
        }
    }
}

/** Small tile for the "More" row on Home (Browse, Websites, Background Noise). */
@Composable
fun CompactTile(title: String, subtitle: String, onClick: () -> Unit, modifier: Modifier = Modifier) {
    HudCard(onClick = onClick, modifier = modifier.width(220.dp).height(84.dp)) { focused ->
        Column(Modifier.fillMaxSize().padding(horizontal = 16.dp, vertical = 12.dp), verticalArrangement = Arrangement.Center) {
            Text(
                title, style = titleStyle(14.sp, if (focused) McdColors.AccentBright else McdColors.White),
                maxLines = 1, overflow = TextOverflow.Ellipsis,
            )
            Spacer(Modifier.height(2.dp))
            Text(subtitle, color = McdColors.Muted, fontSize = 13.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
    }
}

/** Row title, sentence case as written. */
@Composable
fun RailHeader(text: String, modifier: Modifier = Modifier) {
    Text(
        text, style = titleStyle(18.sp), maxLines = 1, overflow = TextOverflow.Ellipsis,
        modifier = modifier.padding(bottom = 4.dp),
    )
}
