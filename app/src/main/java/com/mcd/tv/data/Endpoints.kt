package com.mcd.tv.data

/**
 * Server addresses in one place. The relay and the Wall moved from Netlify to Cloudflare Workers in
 * December 2026 (cloudflare/ in the repo). Code under cloudflare/relay and cloudflare/wall.
 */
object Endpoints {
    /** Relay: Real-Debrid and IPTV pass-through, house sync, invites, resume (cloudflare/relay). */
    const val RELAY = "https://jarvis-relay.jmcdermott0.workers.dev"

    /** The old Netlify relay. Only the IPTV channel list still tries it, second, while that site answers. */
    const val RELAY_OLD = "https://jarvis-rd.netlify.app"

    /** Wall: calendar feed and photos (cloudflare/wall). The default for the house-synced pref wall_url. */
    const val WALL = "https://jarvis-wall.jmcdermott0.workers.dev"

    /** The old Netlify Wall. A wall_url that still names it is read as [WALL]. */
    const val WALL_OLD_HOST = "jarvis-wall.netlify.app"

    /** IPTV relay addresses, tried in order. */
    val IPTV_RELAYS = listOf("$RELAY/iptv", "$RELAY_OLD/iptv")
}
