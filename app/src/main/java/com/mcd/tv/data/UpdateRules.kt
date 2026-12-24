package com.mcd.tv.data

import org.json.JSONObject

/**
 * The decisions of the app updater, without Android: what GitHub's "latest release" answer holds, whether it
 * is newer, when a check is due, whether a download is whole, and when the Update button may come back.
 * [Updater] carries them out. Pure (UpdateRulesTest, on a real release answer).
 *
 * States of the update flow (STATE-MACHINES.md): Idle, Checking, Downloading, HandedOver, Failed.
 */
object UpdateRules {
    /** A release Jarvis can install. [code] is the N of tag "v0.2.N" and the app's versionCode. */
    data class Found(val code: Long, val name: String, val apkUrl: String, val bytes: Long, val sha256: String)

    const val CHECK_EVERY_MS = 6 * 3600_000L

    /** How long Update now stays off after the APK went to the system installer with no answer. */
    const val INSTALL_WAIT_MS = 3 * 60_000L

    private val TAG = Regex("""^v\d+\.\d+\.(\d+)$""")
    private val SHA = Regex("""^sha256:([0-9a-f]{64})$""")

    /**
     * Reads GitHub's answer. Null when it has no "v0.2.N" tag, no Jarvis.apk, or a download address that is not
     * this repo's own release files: Jarvis installs nothing from anywhere else.
     */
    fun parse(json: String, owner: String = Endpoints.OWNER, repo: String = Endpoints.REPO): Found? = runCatching {
        val o = JSONObject(json)
        val tag = o.optString("tag_name")
        val code = TAG.find(tag)?.groupValues?.get(1)?.toLongOrNull() ?: return null
        val assets = o.optJSONArray("assets") ?: return null
        for (i in 0 until assets.length()) {
            val a = assets.getJSONObject(i)
            if (a.optString("name") != "Jarvis.apk") continue
            val url = a.optString("browser_download_url")
            if (!fromThisRepo(url, owner, repo)) return null
            val sha = SHA.find(a.optString("digest"))?.groupValues?.get(1).orEmpty()
            return Found(code, tag.removePrefix("v"), url, a.optLong("size"), sha)
        }
        null
    }.getOrNull()

    /** True for https://github.com/<owner>/<repo>/releases/download/... (the account name in any letter case). */
    fun fromThisRepo(url: String, owner: String = Endpoints.OWNER, repo: String = Endpoints.REPO): Boolean =
        url.lowercase().startsWith("https://github.com/${owner.lowercase()}/${repo.lowercase()}/releases/download/")

    fun newer(found: Found, installedCode: Long): Boolean = found.code > installedCode

    /** A forced check always runs. An automatic one waits for a running check and for [CHECK_EVERY_MS]. */
    fun checkDue(now: Long, lastCheck: Long, running: Int, force: Boolean): Boolean =
        force || (running <= 0 && now - lastCheck >= CHECK_EVERY_MS)

    /**
     * Is the downloaded file whole? [expected] is the size GitHub gave (0 = not given: any non-empty file passes,
     * and Android's own signature check is the last word either way).
     */
    fun downloadWhole(expected: Long, got: Long): Boolean = got > 0 && (expected <= 0 || got == expected)

    /** The installer never answered: may Update now come back? [handedOverAt] 0 = nothing handed over. */
    fun installWaitOver(now: Long, handedOverAt: Long): Boolean = handedOverAt > 0 && now - handedOverAt >= INSTALL_WAIT_MS
}
