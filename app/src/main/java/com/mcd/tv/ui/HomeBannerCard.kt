package com.mcd.tv.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.tv.material3.ClickableSurfaceDefaults
import androidx.tv.material3.Surface
import androidx.tv.material3.Text
import com.mcd.tv.data.HomeBanner

/**
 * The game banner on Home (design board "Main"): LIVE or SOON, whose game it is and where, the two teams with
 * the favorite first, the score while it is live, and the clock. OK opens the channel. Rules: [HomeBanner].
 */
@Composable
fun HomeGameBanner(pick: HomeBanner.Pick, channelName: String, now: Long, onOpen: () -> Unit, modifier: Modifier = Modifier) {
    val live = pick.game.live
    Surface(
        onClick = onOpen,
        modifier = modifier.fillMaxWidth(),
        colors = ClickableSurfaceDefaults.colors(containerColor = McdColors.Card, focusedContainerColor = McdColors.NavyLight),
        scale = ClickableSurfaceDefaults.scale(focusedScale = 1.01f),
        shape = ClickableSurfaceDefaults.shape(HudShape),
        border = hudSurfaceBorder(),
    ) {
        Column {
            // The cyan line on top marks it as the thing to watch now (the board's score card has the same line).
            Box(Modifier.fillMaxWidth().height(2.dp).background(McdColors.Cyan))
            Row(Modifier.padding(horizontal = 20.dp, vertical = 12.dp), verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                        Text(
                            if (live) "LIVE" else "SOON",
                            style = hudDisplayStyle(13.sp, Color(0xFF050607), 1.5.sp),
                            modifier = Modifier.background(if (live) McdColors.LiveRed else McdColors.Amber, HudShapeTiny).padding(horizontal = 7.dp, vertical = 1.dp),
                        )
                        Text(HomeBanner.meta(pick, channelName), style = hudLabelStyle(11.sp, McdColors.Muted), maxLines = 1, overflow = TextOverflow.Ellipsis)
                    }
                    Text(HomeBanner.headline(pick), style = broadcastStyle(34.sp), maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.padding(top = 4.dp))
                }
                Spacer(Modifier.width(20.dp))
                if (live && pick.mine.score.isNotBlank() && pick.other.score.isNotBlank()) {
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                        Text(pick.mine.abbr, style = hudDisplayStyle(16.sp, McdColors.White, 1.sp))
                        Text(pick.mine.score, style = broadcastStyle(34.sp))
                        Text(pick.other.score, style = broadcastStyle(34.sp, McdColors.Muted))
                        Text(pick.other.abbr, style = hudDisplayStyle(16.sp, McdColors.Muted, 1.sp))
                    }
                    Spacer(Modifier.width(22.dp))
                }
                Column(horizontalAlignment = Alignment.End) {
                    Text(HomeBanner.status(pick, now), style = hudDisplayStyle(16.sp, McdColors.White, 1.sp), maxLines = 1)
                    Text("OK TO WATCH", style = hudLabelStyle(10.sp, McdColors.Muted), modifier = Modifier.padding(top = 3.dp))
                }
            }
        }
    }
}
