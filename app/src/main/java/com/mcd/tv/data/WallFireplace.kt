package com.mcd.tv.data

/**
 * Jarvis Wall fireplace mode (issue #63): a fireplace as the Wall wallpaper. Pure mode/source
 * decisions live here so they can be unit-tested; playback lives in ui/WallScreen.kt.
 *
 * Primary source (John's pick, 2026-12-15, replacing the muted clip he called out): the YouTube
 * live stream "Fireplace Evenings of Calm: Burning Logs, Crackling Sounds...", WITH crackle
 * audio on by default. John explicitly overrode the issue's crackle-off default.
 *
 * Playback route (John's call, 2026-12-15, after trying it): the stream opens in the TV's
 * YouTube app, not in Jarvis. The in-app embed came first, but its WebView cookie jar is
 * separate from the YouTube app, Google blocks sign-in from embedded WebViews ("This browser
 * or app may not be secure", seen on the Wall TV), so John's Premium could never remove the
 * ads there. The YouTube app is already signed in (QR/code activation), so Premium applies.
 * Entering fireplace mode launches the app once; backing out of YouTube returns to a calm
 * "press OK to reopen" state, never an immediate relaunch trap. Launch targets are the
 * explicit YouTube app packages ONLY, never a generic view intent: on the Wall TV
 * (2026-12-15, Projectivy launcher, no YouTube app installed) a generic intent resolved to
 * the Amazon Silk browser, which John explicitly does not want. When no YouTube app is
 * installed, Jarvis falls back to the official embed (IFrame player in a WebView, ads
 * possible), and if that errors or never starts, to the old Mixkit clip: "Closeup view of a
 * fireplace" (Mixkit Stock Video Free License, 1920x1080 H.264, about 14 seconds, no audio
 * track), downloaded once and cached in filesDir, looped locally. No stream extraction, ever.
 */
object WallFireplace {
    /** The wall_mode value for the fireplace. "" = photos and calendar, "photos" = photos only. */
    const val MODE = "fireplace"

    /** YouTube live fireplace John chose. Opened in the TV's YouTube app; embed is fallback. */
    const val YOUTUBE_ID = "mSX3OyW9Rao"

    /** TV YouTube apps, best first: Fire TV, then Android/Google TV. */
    val YOUTUBE_PACKAGES = listOf("com.amazon.firetv.youtube", "com.google.android.youtube.tv")

    fun watchUrl(id: String = YOUTUBE_ID): String = "https://www.youtube.com/watch?v=$id"

    fun appUri(id: String = YOUTUBE_ID): String = "vnd.youtube:$id"

    /** One way to open something: the package to target (always explicit) and the URI to view. */
    data class LaunchTarget(val packageName: String, val uri: String)

    /**
     * Opening order: each TV YouTube app with the watch URL, then its vnd.youtube URI. The
     * caller tries each until one starts. Deliberately NO generic (package-less) target: with
     * no YouTube app installed that resolves to a browser (Amazon Silk on the Wall TV,
     * 2026-12-15), and the fireplace must never open in a browser.
     */
    fun launchTargets(id: String = YOUTUBE_ID): List<LaunchTarget> =
        YOUTUBE_PACKAGES.flatMap { pkg ->
            listOf(LaunchTarget(pkg, watchUrl(id)), LaunchTarget(pkg, appUri(id)))
        }

    /** Amazon Appstore package on Fire TV. */
    const val APPSTORE_PACKAGE = "com.amazon.venezia"

    /**
     * Where OK sends John when no YouTube app is installed: the Fire TV YouTube app's Amazon
     * Appstore listing, targeted at the Appstore package (amzn scheme first, market scheme as
     * the fallback). Both stay inside the Appstore; neither can resolve to a browser.
     */
    fun storeTargets(): List<LaunchTarget> = listOf(
        LaunchTarget(APPSTORE_PACKAGE, "amzn://apps/android?p=${YOUTUBE_PACKAGES.first()}"),
        LaunchTarget(APPSTORE_PACKAGE, "market://details?id=${YOUTUBE_PACKAGES.first()}"),
    )

    /**
     * What the fireplace panel shows. LAUNCH: just entered, open the YouTube app once.
     * RETURNED: the app opened (or John backed out of it); calm state, OK reopens, never an
     * automatic relaunch. EMBED: no YouTube app is installed (or none could open the link),
     * play the official embed in Jarvis; when the app is missing, an install prompt overlays
     * EMBED/CLIP and OK opens the Appstore listing instead. CLIP: the embed failed too, loop
     * the cached clip.
     */
    enum class Panel { LAUNCH, RETURNED, EMBED, CLIP }

    /** After a launch attempt (first entry or OK-reopen): app opened, or embed fallback. */
    fun afterLaunch(opened: Boolean): Panel = if (opened) Panel.RETURNED else Panel.EMBED

    /** The embed errored, ended, or never started: cached clip until the mode is re-entered. */
    fun afterEmbedFailure(): Panel = Panel.CLIP

    /** Crackle audio on by default (John, 2026-12-15). Volume is the TV's; the player is unmuted. */
    const val AUDIO_ON = true

    /** Official embed URL: autoplay with sound, no controls, no related videos, inline. */
    fun embedUrl(id: String = YOUTUBE_ID): String =
        "https://www.youtube.com/embed/$id?autoplay=1&mute=0&controls=0&rel=0&playsinline=1" +
            "&disablekb=1&fs=0&iv_load_policy=3&enablejsapi=1"

    /**
     * The page loaded into the WebView: YouTube's IFrame API, full-screen, unmuted on ready.
     * Reports back through the JarvisFireplace JS bridge: onPlaying() once actually playing,
     * onError(code) on a player error (including the live stream having ended), so the panel
     * can fall back to the cached clip instead of showing YouTube's error screen forever.
     */
    fun embedHtml(id: String = YOUTUBE_ID): String = """
        <!DOCTYPE html>
        <html><head><meta name="viewport" content="width=device-width, initial-scale=1">
        <style>html,body{margin:0;padding:0;background:#000;height:100%;overflow:hidden}
        #p{position:fixed;inset:0;width:100%;height:100%}</style></head>
        <body><div id="p"></div>
        <script src="https://www.youtube.com/iframe_api"></script>
        <script>
        var player;
        function onYouTubeIframeAPIReady(){
          player = new YT.Player('p', {
            videoId: '$id',
            playerVars: {autoplay:1, mute:0, controls:0, rel:0, playsinline:1,
                         disablekb:1, fs:0, iv_load_policy:3},
            events: {
              onReady: function(e){ e.target.unMute(); e.target.setVolume(100); e.target.playVideo(); },
              onStateChange: function(e){
                if (e.data === YT.PlayerState.PLAYING && window.JarvisFireplace) JarvisFireplace.onPlaying();
                if (e.data === YT.PlayerState.ENDED && window.JarvisFireplace) JarvisFireplace.onError(0);
              },
              onError: function(e){ if (window.JarvisFireplace) JarvisFireplace.onError(e.data); }
            }
          });
        }
        </script></body></html>
    """.trimIndent()

    /** Fallback clip: direct 1080p file, verified reachable 2026-12-11 (HTTP 200, video/mp4). */
    const val URL = "https://assets.mixkit.co/videos/2709/2709-1080.mp4"

    /** Where the downloaded fallback loop lives under filesDir. */
    const val CACHE_DIR = "wall"
    const val CACHE_FILE = "fireplace.mp4"

    /** A cached copy smaller than this is a truncated download, not the clip; fetch it again. */
    const val MIN_BYTES = 1_000_000L

    /** Every wall_mode value the app accepts; anything else cleans to "" (photos and calendar). */
    val MODES = listOf("", "photos", MODE)

    fun cleanMode(raw: String?): String = raw?.trim()?.lowercase()?.takeIf { it in MODES } ?: ""

    fun isFireplace(mode: String?): Boolean = cleanMode(mode) == MODE

    /** Settings / Control page label for a mode value. */
    fun label(mode: String?): String = when (cleanMode(mode)) {
        "photos" -> "Photos only"
        MODE -> "Fireplace"
        else -> "Photos and calendar"
    }

    /** True when the cached fallback loop is missing or truncated and should be downloaded (again). */
    fun needsDownload(cachedBytes: Long): Boolean = cachedBytes < MIN_BYTES
}
