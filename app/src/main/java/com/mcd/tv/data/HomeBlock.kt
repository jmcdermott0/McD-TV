package com.mcd.tv.data

/**
 * Tells a provider's refusal from a block by the home's own internet service. On December 25, 2026 the "web page instead
 * of a playlist" turned out to be AT&T's security filter answering for the provider's address ("phishing"): nothing in
 * Jarvis or at the provider can change that, only the person who runs the home internet. Pure (GuideRelayTest).
 */
object HomeBlock {
    const val ATT = "AT&T's internet security is blocking your provider's address on this home internet. In the AT&T Smart Home Manager app you can allow it, if you trust it."

    /** The plain reason when [page] is a block page this knows, else "". */
    fun reason(page: String): String =
        if (page.contains("myhomenetwork.att.com") && page.contains("networkprotected")) ATT else ""
}
