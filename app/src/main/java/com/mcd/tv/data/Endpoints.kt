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

    /**
     * The first relay, still on Netlify (site jarvis-rd). It is the second try for the IPTV channel list and it
     * is NOT dead weight: some providers refuse Cloudflare's addresses and answer Netlify's. On December 24,
     * 2026 J's provider stopped answering the house and the Cloudflare relay, and only this one returned the
     * channel list. A build without it (v0.2.273 and v0.2.279) showed "returned a web page instead of a
     * playlist". Do not remove it, and do not delete the Netlify site, while any provider needs it.
     */
    const val RELAY_FALLBACK = "https://jarvis-rd.netlify.app"

    /** IPTV relay addresses, tried in order: the next one is asked when one can't be reached or refuses. */
    val IPTV_RELAYS = listOf("$RELAY/iptv", "$RELAY_FALLBACK/iptv")
}
