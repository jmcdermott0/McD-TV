package com.mcd.tv.data

/**
 * When Jarvis opens by itself. Pure (StartRulesTest); the receivers in UpdateReceiver.kt carry it out.
 *
 *  - After an update: only when Jarvis started that update itself (Update now on the TV). An install from
 *    outside (adb from McD-Server at night, or Downloader) stays silent, so a sleeping TV does not play the intro.
 *  - When the TV starts: only on a TV set to open straight into the Wall. After a power cut the Wall comes
 *    back by itself; every other TV stays on its home screen.
 */
object StartRules {
    /** A self-update takes a minute or two; half an hour allows a slow TV and a person who walked away from the Install screen. */
    const val SELF_UPDATE_WINDOW_MS = 30 * 60_000L

    /** [handedAt]: when Jarvis last gave its own update to the system installer (ms, 0 = never). */
    fun reopenAfterUpdate(handedAt: Long, now: Long): Boolean =
        handedAt > 0L && now - handedAt in 0L..SELF_UPDATE_WINDOW_MS

    /**
     * Does this launch play the intro? Not when the launch asks for quiet ("--ez quiet true"): McD-Server opens
     * Jarvis again that way after it updated a TV at night, and the intro has sound.
     */
    fun playIntro(introSetting: Boolean, quietLaunch: Boolean): Boolean = introSetting && !quietLaunch

    /** [wallStart]: this TV's "open straight into the Wall" setting (pref wall_start). */
    fun openAtBoot(wallStart: Boolean): Boolean = wallStart
}
