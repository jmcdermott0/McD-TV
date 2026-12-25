package com.mcd.tv.data

/** Whether My Guide plays the focused channel in its panel. Pure (MultiviewGridTest). See ui/GuideVideo.kt. */
object GuidePreviewRule {
    val CHOICES = listOf("auto", "on", "off")

    fun shows(choice: String, maxStreams: Int): Boolean = when (choice) {
        "on" -> true
        "off" -> false
        else -> maxStreams >= 2
    }

    fun label(choice: String): String = when (choice) {
        "on" -> "Always. On a one-stream account this can stop another TV."
        "off" -> "Off"
        else -> "Automatic: only when your provider plays two or more streams at a time."
    }

    fun next(choice: String): String = CHOICES[(CHOICES.indexOf(choice).coerceAtLeast(0) + 1) % CHOICES.size]
}
