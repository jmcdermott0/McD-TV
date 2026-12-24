package com.mcd.tv.data

/**
 * Server and page addresses in one place. The relay and the Wall run on Cloudflare Workers (cloudflare/
 * in the repo) since December 2026. The repo and its GitHub Pages site belong to the account in [OWNER]:
 * when the repo moves, change [OWNER] here and the same name in docs/ (EndpointsTest reads both).
 */
object Endpoints {
    /** GitHub account that owns the repo, its releases and its Pages site. */
    const val OWNER = "jmcdermott0"
    const val REPO = "McD-TV"

    /** The Control page (GitHub Pages). The TV's QR code is this address plus "#<link id>.<key>". */
    const val CONTROL_PAGE = "https://$OWNER.github.io/$REPO/"

    /** What to type in Downloader to install Jarvis on another TV. */
    const val INSTALL_ADDRESS = "$OWNER.github.io/$REPO/get"

    /** The newest release (Updater reads its tag and its Jarvis.apk). */
    const val LATEST_RELEASE = "https://api.github.com/repos/$OWNER/$REPO/releases/latest"

    /** The origin of the web app. The relay answers only this origin, so the TV names it on relay calls. */
    const val WEB_ORIGIN = "https://$OWNER.github.io"

    /** Relay: Real-Debrid and IPTV pass-through, house sync, invites, resume (cloudflare/relay). */
    const val RELAY = "https://jarvis-relay.jmcdermott0.workers.dev"

    /** Wall: calendar feed and photos (cloudflare/wall). The default for the house-synced pref wall_url. */
    const val WALL = "https://jarvis-wall.jmcdermott0.workers.dev"

    /** The old Netlify Wall. A saved wall_url that still names it is read as [WALL]. */
    const val WALL_OLD_HOST = "jarvis-wall.netlify.app"

    /** IPTV relay addresses, tried in order. One today; the list stays so a second relay can be added. */
    val IPTV_RELAYS = listOf("$RELAY/iptv")
}
