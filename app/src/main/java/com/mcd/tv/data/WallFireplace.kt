package com.mcd.tv.data

/**
 * Jarvis Wall fireplace mode (issue #63): a fireplace as the Wall wallpaper. Pure mode/source
 * decisions live here so they can be unit-tested; playback lives in ui/WallScreen.kt.
 *
 * Primary source (John's pick, 2026-12-15, replacing the muted clip he called out): the YouTube
 * live stream "Fireplace Evenings of Calm: Burning Logs, Crackling Sounds..." played through
 * YouTube's official embed (IFrame player in a WebView), WITH crackle audio on by default. John
 * explicitly overrode the issue's crackle-off default. Official embed only: no stream extraction.
 * A live embed needs the network, may show YouTube's live badge or an occasional ad, and breaks
 * if the stream ends, so the old Mixkit clip stays as the fallback: "Closeup view of a fireplace"
 * (Mixkit Stock Video Free License, 1920x1080 H.264, about 14 seconds, no audio track), downloaded
 * once and cached in filesDir, looped locally when the embed errors or never starts.
 */
object WallFireplace {
    /** The wall_mode value for the fireplace. "" = photos and calendar, "photos" = photos only. */
    const val MODE = "fireplace"

    /** YouTube live fireplace John chose. Played via the official embed only. */
    const val YOUTUBE_ID = "mSX3OyW9Rao"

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

    /**
     * YouTube sign-in (John has Premium, 2026-12-15): the embed plays in a WebView with its own
     * cookie jar, separate from the Fire TV YouTube app, so Premium only removes ads here once
     * that jar is signed in. Settings > Wall > "YouTube sign-in (fireplace)" opens Google sign-in
     * in a WebView sharing the same default cookie store; the fireplace embed accepts third-party
     * cookies so the session applies inside the player frame. John signs in himself on the TV;
     * the app never sees or stores the password, only the cookies Google sets.
     */
    const val SIGN_IN_URL =
        "https://accounts.google.com/ServiceLogin?service=youtube&continue=https://www.youtube.com/"

    /** Cookie names that only exist on a signed-in Google/YouTube session. */
    val LOGIN_COOKIES = setOf("SAPISID", "__Secure-1PAPISID", "__Secure-3PAPISID", "__Secure-1PSID", "__Secure-3PSID", "SID")

    /** Cookie names cleared on sign-out (login cookies plus their companions). */
    val SESSION_COOKIES = LOGIN_COOKIES + setOf(
        "HSID", "SSID", "APISID", "LOGIN_INFO", "SIDCC", "__Secure-1PSIDCC", "__Secure-3PSIDCC",
        "__Secure-1PSIDTS", "__Secure-3PSIDTS", "PREF", "VISITOR_INFO1_LIVE", "YSC",
    )

    /**
     * Signed-in check from a CookieManager header ("name=value; name2=value2"), no scraping:
     * true when any login cookie is present with a non-empty value.
     */
    fun signedInFromCookies(cookieHeader: String?): Boolean {
        if (cookieHeader.isNullOrBlank()) return false
        return cookieHeader.split(';').any { part ->
            val eq = part.indexOf('=')
            eq > 0 && part.substring(0, eq).trim() in LOGIN_COOKIES && part.substring(eq + 1).isNotBlank()
        }
    }
}
