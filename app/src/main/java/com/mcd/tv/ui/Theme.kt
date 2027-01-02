package com.mcd.tv.ui

import androidx.compose.foundation.background
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.TextUnit
import androidx.compose.ui.unit.sp
import androidx.tv.material3.LocalTextStyle
import androidx.tv.material3.MaterialTheme
import androidx.tv.material3.Text
import androidx.tv.material3.Typography
import androidx.tv.material3.darkColorScheme
import com.mcd.tv.R

/**
 * Jarvis palette: near-black pages, neutral grays, white for focus, buttons and progress. Red only for live.
 * No tint anywhere, so posters and backdrops are the only color on a page.
 */
object McdColors {
    val Navy = Color(0xFF0B0B0C)       // page background (darkest)
    val NavyLight = Color(0xFF232326)  // raised surfaces, focused rows
    val Card = Color(0xFF161618)       // panels and cards at rest
    val Line = Color(0xFF2E2E32)       // hairlines and outlines
    val Accent = Color(0xFFFFFFFF)     // focus, selected items, progress, filled buttons
    val AccentBright = Color(0xFFFFFFFF) // text and outlines of the focused item
    val Deep = Color(0xFF3A3A3F)       // filled badge behind white text
    val White = Color(0xFFF2F2F3)      // primary text
    val Muted = Color(0xFFA6A6AB)      // labels and secondary text

    val Raised = NavyLight

    /** Text on white fills. */
    val Ink = Color(0xFF0B0B0C)

    /** Warnings only: something failed, is over a limit or is due. */
    val Amber = Color(0xFFE8B04A)
    val Coral = Color(0xFFE5484D)

    /** Live badges and live clocks: the only red in the app. */
    val LiveRed = Color(0xFFE50F1E)

    /** The same red for small text on a dark card, lighter so it reads from the couch. */
    val LiveText = Color(0xFFFF4A55)
}

/** The page background: one flat color. */
fun Modifier.pageBackground(): Modifier = background(McdColors.Navy)

/** Inter Tight (SIL OFL): the one typeface of the app, for headings, text, numbers and buttons. */
val AppFont = FontFamily(
    Font(R.font.inter_tight_regular, FontWeight.Normal),
    Font(R.font.inter_tight_medium, FontWeight.Medium),
    Font(R.font.inter_tight_semibold, FontWeight.SemiBold),
    Font(R.font.inter_tight_bold, FontWeight.Bold),
)

/** Headlines, section titles, card titles. Big titles top out at 34sp. */
fun titleStyle(size: TextUnit, color: Color = McdColors.White): TextStyle {
    val v = if (size.isSp) size.value else 16f
    val px = if (v >= 20f) minOf(v * 0.94f, 34f) else v
    return TextStyle(
        fontFamily = AppFont,
        fontWeight = if (px < 20f) FontWeight.SemiBold else FontWeight.Bold,
        fontSize = px.sp,
        color = color,
        letterSpacing = if (px < 20f) 0.sp else (-0.3).sp,
    )
}

/** The exact size given (no cap), with digits of one width: codes, scores, odds and clocks. */
fun numberStyle(size: TextUnit, color: Color = McdColors.White, spacing: TextUnit = 0.sp) = TextStyle(
    fontFamily = AppFont,
    fontWeight = FontWeight.SemiBold,
    fontSize = size,
    color = color,
    letterSpacing = spacing,
    fontFeatureSettings = "tnum",
)

/** Small label in sentence case. */
fun labelStyle(size: TextUnit = 10.sp, color: Color = McdColors.Muted) = TextStyle(
    fontFamily = AppFont,
    fontWeight = FontWeight.SemiBold,
    fontSize = (if (size.isSp) size.value * 1.1f else 11f).sp,
    color = color,
    letterSpacing = 0.sp,
)

/** Every Material text style in [AppFont], so plain Text() calls pick it up. */
private fun appTypography(): Typography {
    val b = Typography()
    fun TextStyle.app() = copy(fontFamily = AppFont)
    return Typography(
        displayLarge = b.displayLarge.app(),
        displayMedium = b.displayMedium.app(),
        displaySmall = b.displaySmall.app(),
        headlineLarge = b.headlineLarge.app(),
        headlineMedium = b.headlineMedium.app(),
        headlineSmall = b.headlineSmall.app(),
        titleLarge = b.titleLarge.app(),
        titleMedium = b.titleMedium.app(),
        titleSmall = b.titleSmall.app(),
        bodyLarge = b.bodyLarge.app(),
        bodyMedium = b.bodyMedium.app(),
        bodySmall = b.bodySmall.app(),
        labelLarge = b.labelLarge.app(),
        labelMedium = b.labelMedium.app(),
        labelSmall = b.labelSmall.app(),
    )
}

@Composable
fun McdTheme(content: @Composable () -> Unit) {
    MaterialTheme(
        colorScheme = darkColorScheme(
            primary = McdColors.Accent,
            onPrimary = McdColors.Ink,
            background = McdColors.Navy,
            onBackground = McdColors.White,
            surface = McdColors.Card,
            onSurface = McdColors.White,
        ),
        typography = appTypography(),
    ) {
        CompositionLocalProvider(LocalTextStyle provides LocalTextStyle.current.merge(TextStyle(fontFamily = AppFont))) {
            content()
        }
    }
}

/** The Jarvis wordmark: plain bold lettering. [scale] 1 = 30sp. */
@Composable
fun McdLogo(modifier: Modifier = Modifier, scale: Float = 1f) {
    Text(
        "Jarvis",
        style = TextStyle(
            fontFamily = AppFont,
            fontWeight = FontWeight.Bold,
            fontSize = (30 * scale).sp,
            letterSpacing = (-0.9f * scale).sp,
            color = Color.White,
        ),
        maxLines = 1,
        modifier = modifier,
    )
}
