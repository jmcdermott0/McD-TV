package com.mcd.tv.ui

import android.annotation.SuppressLint
import android.webkit.CookieManager
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.runtime.withFrameNanos
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.tv.material3.Text
import com.mcd.tv.Nav
import com.mcd.tv.data.WallFireplace

/**
 * YouTube sign-in for the fireplace (issue #63, data/WallFireplace.kt). The fireplace embed runs
 * in a WebView whose cookie jar is separate from the Fire TV YouTube app, so John's YouTube
 * Premium only removes ads there once this jar is signed in. This screen loads Google's own
 * sign-in page in a WebView sharing the same default cookie store; John signs in himself, the
 * app never sees the password.
 *
 * QR/phone first, per John (2026-12-15: no typing a password with the remote). Honest limit:
 * Google's passkey QR code needs WebAuthn, and Android WebView only allows WebAuthn for the
 * host app's own domain (or privileged browsers), never for accounts.google.com, so the QR
 * option most likely never appears here. What can work without a password: enter the email,
 * then "Try another way" and approve the Google prompt ("Tap Yes") on the phone, if Google
 * offers it for the account. The on-screen copy walks that path first; password typing with
 * the on-screen keyboard stays as the fallback Google presents. youtube.com/activate is NOT
 * used: it signs in the YouTube TV app, not this cookie jar.
 *
 * Desktop user agent, same as WebScreen: it drops the "; wv" embedded-WebView token that makes
 * Google refuse sign-in outright ("This browser or app may not be secure" / disallowed_useragent
 * on OAuth endpoints). Google may still block some accounts; the screen detects that page and
 * says so instead of leaving John staring at it.
 */
private const val SIGN_IN_UA =
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36"

/** The shared WebView cookie jar: signed-in state and sign-out for the fireplace session. */
object YouTubeSession {
    /** True when the jar holds a Google/YouTube login cookie. Presence only, no scraping. */
    fun signedIn(): Boolean = runCatching {
        val cm = CookieManager.getInstance()
        WallFireplace.signedInFromCookies(cm.getCookie("https://www.youtube.com")) ||
            WallFireplace.signedInFromCookies(cm.getCookie("https://accounts.google.com"))
    }.getOrDefault(false)

    /** Expire the Google/YouTube session cookies only; other sites' cookies (WebScreen) stay. */
    fun signOut() {
        runCatching {
            val cm = CookieManager.getInstance()
            val domains = listOf(".youtube.com", ".google.com", "accounts.google.com", "www.youtube.com")
            for (name in WallFireplace.SESSION_COOKIES) {
                for (domain in domains) {
                    cm.setCookie(
                        "https://www.youtube.com",
                        "$name=; Domain=$domain; Path=/; Expires=Thu, 01 Jan 1970 00:00:00 GMT",
                    )
                }
            }
            cm.flush()
        }
    }
}

@SuppressLint("SetJavaScriptEnabled")
@Composable
fun YouTubeSignInScreen(nav: Nav) {
    val context = LocalContext.current
    var status by remember {
        mutableStateOf(
            if (YouTubeSession.signedIn()) {
                "Already signed in on this TV. The fireplace should play ad-free. Back returns to Settings."
            } else {
                "Sign in once and YouTube Premium removes the fireplace ads. " +
                    "Enter your email, then pick \"Try another way\" and approve on your phone " +
                    "(Google prompt, or the passkey QR code if Google shows one). " +
                    "No password needed if the phone option appears."
            },
        )
    }

    val web = remember {
        WebView(context).apply {
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true
            settings.setSupportMultipleWindows(false)
            settings.javaScriptCanOpenWindowsAutomatically = false
            settings.useWideViewPort = true
            settings.loadWithOverviewMode = true
            settings.userAgentString = SIGN_IN_UA
            // Same default cookie store the fireplace embed uses; third-party cookies on so the
            // session also applies inside the player frame.
            val cm = CookieManager.getInstance()
            cm.setAcceptCookie(true)
            cm.setAcceptThirdPartyCookies(this, true)
            isFocusable = true
            isFocusableInTouchMode = true
            webViewClient = object : WebViewClient() {
                override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                    if (!request.isForMainFrame) return false
                    val host = request.url.host ?: return true
                    // Stay on Google/YouTube sign-in pages; nothing else loads here.
                    return !(host == "google.com" || host.endsWith(".google.com") ||
                        host == "youtube.com" || host.endsWith(".youtube.com"))
                }

                override fun onPageFinished(view: WebView, url: String?) {
                    CookieManager.getInstance().flush() // login must survive an app restart
                    if (YouTubeSession.signedIn()) {
                        status = "Signed in. Premium now applies to the fireplace. Press Back to return to Settings."
                        return
                    }
                    // Google sometimes refuses embedded browsers outright; say so plainly.
                    view.evaluateJavascript(
                        "(function(){var t=document.body?document.body.innerText:'';" +
                            "return (t.indexOf('may not be secure')>=0||t.indexOf('disallowed_useragent')>=0" +
                            "||t.indexOf(\"Couldn't sign you in\")>=0)?'blocked':'ok';})()",
                    ) { r ->
                        if (r?.contains("blocked") == true) {
                            status = "Google blocked sign-in in this browser, so Premium can't be applied " +
                                "to the fireplace this way. The fireplace still plays, ads and all. " +
                                "Press Back to return to Settings."
                        }
                    }
                }
            }
            loadUrl(WallFireplace.SIGN_IN_URL)
        }
    }

    DisposableEffect(web) {
        onDispose {
            CookieManager.getInstance().flush()
            web.stopLoading()
            web.destroy()
        }
    }
    // D-pad drives the page itself (spatial navigation + on-screen keyboard when a field is picked).
    LaunchedEffect(Unit) { withFrameNanos { }; runCatching { web.requestFocus() } }
    BackHandler {
        if (web.canGoBack()) web.goBack() else nav.back()
    }

    Column(Modifier.fillMaxSize().background(Color.Black)) {
        Box(Modifier.fillMaxWidth().background(Color(0xEE07090D)).padding(horizontal = 32.dp, vertical = 14.dp)) {
            Column {
                Text("YOUTUBE SIGN-IN (FIREPLACE)", style = hudLabelStyle(12.sp, McdColors.Muted))
                Text(status, color = McdColors.White, fontSize = 16.sp, modifier = Modifier.padding(top = 4.dp))
                Text(
                    "Arrows move, OK picks, Back goes back a page, then back to Settings.",
                    color = McdColors.Muted, fontSize = 12.sp, modifier = Modifier.padding(top = 4.dp),
                )
            }
        }
        Box(Modifier.weight(1f).fillMaxWidth(), contentAlignment = Alignment.Center) {
            AndroidView(factory = { web }, modifier = Modifier.fillMaxSize())
        }
    }
}
