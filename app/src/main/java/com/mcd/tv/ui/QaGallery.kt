package com.mcd.tv.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.tv.material3.Text
import com.mcd.tv.data.RankedStream
import com.mcd.tv.data.StreamInfo
import com.mcd.tv.data.StreamSource

/**
 * A page of sample parts for the automated screenshots ("--es screen gallery", or "gallery:2" for the second
 * page). The emulator has no addons and no provider account, so the Sources rows and the Multiview stream meter
 * never show there with real data; this page draws them from fixed samples so a change to their look can be
 * seen before it reaches a TV. It is not linked from anywhere in the app.
 */
@Composable
fun QaGalleryScreen(page: Int = 1) {
    if (page == 6) return WallMainSample() // a whole screen, not a part
    Column(
        Modifier.fillMaxSize().hudBackground().padding(horizontal = 48.dp, vertical = 28.dp).verticalScroll(rememberScrollState()),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Text("QA GALLERY $page", style = broadcastStyle(24.sp))
        when (page) {
            1 -> {
                Text("SOURCES", style = hudLabelStyle(12.sp))
                TierLegend()
                SAMPLE_SOURCES.forEach { name -> SourceRow(sample(name), onClick = {}) }
            }
            2 -> QaGalleryPage2(Modifier.fillMaxWidth())
            3 -> QaGalleryPage3()
            5 -> WorkWeekSamples()
            else -> MultiviewPanelSample()
        }
    }
}

private val SAMPLE_SOURCES = listOf(
    "Sample.Movie.2024.2160p.UHD.BluRay.REMUX.DV.HDR.TrueHD.Atmos.7.1-QA 58.2 GB",
    "Sample.Movie.2024.2160p.WEB-DL.DV.HDR10.DDP5.1.Atmos-QA 22.4 GB",
    "Sample.Movie.2024.1080p.BluRay.x264.DTS-QA 12.1 GB",
    "Sample.Movie.2024.1080p.WEBRip.x265.AAC-QA 2.1 GB",
    "Sample.Movie.2024.720p.HDTV.x264-QA 1.2 GB",
)

private fun sample(name: String): RankedStream {
    val gb = Regex("""([\d.]+) GB$""").find(name)?.groupValues?.get(1)?.toDoubleOrNull() ?: 0.0
    val src = StreamSource(
        addon = "QA Addon", name = "QA", title = name, url = "http://127.0.0.1/none", infoHash = null, fileIdx = null,
        quality = "", sizeText = if (gb > 0) "$gb GB" else "", sizeGb = gb, cached = name.contains("WEB-DL") || name.contains("REMUX"),
    )
    return RankedStream(src, StreamInfo.parse(src))
}

/** Page 2: parts that need a live game or focus to show: the Home game banner and the My Guide panel. */
@Composable
internal fun QaGalleryPage2(modifier: Modifier = Modifier) {
    val now = 1_800_000_000_000L
    fun team(nick: String, abbr: String, score: String) =
        com.mcd.tv.data.TeamLine(id = abbr, name = nick, short = nick, abbr = abbr, nickname = nick, location = "", logo = null, score = score, record = "")
    fun game(state: String, detail: String, startIn: Long, home: com.mcd.tv.data.TeamLine, away: com.mcd.tv.data.TeamLine, league: com.mcd.tv.data.League) =
        com.mcd.tv.data.Game(id = "1", league = league, state = state, detail = detail, startMs = now + startIn, timeTbd = false, home = home, away = away, broadcasts = listOf("FOX"))
    val live = game("in", "Q3 8:42", 0, team("Cowboys", "DAL", "17"), team("Eagles", "PHI", "24"), com.mcd.tv.data.League.NFL)
    val soon = game("pre", "", 12 * 60_000L, team("Flyers", "PHI", ""), team("Rangers", "NYR", ""), com.mcd.tv.data.League.NHL)
    Column(modifier, verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Text("HOME GAME BANNER", style = hudLabelStyle(12.sp))
        HomeGameBanner(com.mcd.tv.data.HomeBanner.Pick(live, live.away, live.home, 0), "WZDX 54 FOX Huntsville", now, onOpen = {})
        HomeGameBanner(com.mcd.tv.data.HomeBanner.Pick(soon, soon.home, soon.away, 0), "NBC Sports Philadelphia", now, onOpen = {})
        Text("MY GUIDE PANEL", style = hudLabelStyle(12.sp), modifier = Modifier.padding(top = 10.dp))
        GuidePreviewSamples()
    }
}

/** Page 3: the Multiview stream meter in its four states. */
@Composable
internal fun QaGalleryPage3() {
    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Text("MULTIVIEW STREAM METER", style = hudLabelStyle(12.sp))
        Row(horizontalArrangement = Arrangement.spacedBy(40.dp)) {
            Column(Modifier.width(520.dp), verticalArrangement = Arrangement.spacedBy(18.dp)) {
                StreamMeter(tiles = 4, max = 1)
                StreamMeter(tiles = 1, max = 1)
            }
            Column(Modifier.width(520.dp), verticalArrangement = Arrangement.spacedBy(18.dp)) {
                StreamMeter(tiles = 4, max = 2)
                StreamMeter(tiles = 2, max = 0)
            }
        }
    }
}
