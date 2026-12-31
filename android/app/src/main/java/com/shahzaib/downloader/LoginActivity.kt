package com.shahzaib.downloader

import android.annotation.SuppressLint
import android.app.Activity
import android.content.Context
import android.graphics.Color
import android.os.Bundle
import android.view.Gravity
import android.view.ViewGroup
import android.webkit.CookieManager
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextView
import android.widget.Toast
import java.io.File

/**
 * YouTube sometimes blocks a whole internet connection ("confirm you're not a bot").
 * Signing in to YouTube once here gives the download engine the same cookies a browser has,
 * which is the fix yt-dlp itself recommends.
 */
class LoginActivity : Activity() {
    private lateinit var web: WebView

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val pad = (12 * resources.displayMetrics.density).toInt()

        val bar = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setBackgroundColor(Color.parseColor("#16A34A"))
            setPadding(pad, pad, pad, pad)
        }
        val info = TextView(this).apply {
            text = getString(R.string.login_hint)
            setTextColor(Color.WHITE)
            textSize = 13f
            layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
        }
        val done = Button(this).apply {
            text = getString(R.string.login_done)
            isAllCaps = false
            setOnClickListener { finishLogin() }
        }
        bar.addView(info); bar.addView(done)

        web = WebView(this)
        CookieManager.getInstance().setAcceptCookie(true)
        CookieManager.getInstance().setAcceptThirdPartyCookies(web, true)
        web.settings.javaScriptEnabled = true
        web.settings.domStorageEnabled = true
        // Google refuses sign-in from embedded browsers that say "wv"; look like normal Chrome.
        web.settings.userAgentString = web.settings.userAgentString.replace("; wv", "").replace(Regex("Version/[\\d.]+ "), "")
        web.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest) = false
        }
        web.loadUrl("https://accounts.google.com/ServiceLogin?service=youtube&continue=https%3A%2F%2Fm.youtube.com%2F")

        val root = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        root.addView(bar, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))
        root.addView(web, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f))
        setContentView(root)
    }

    @Deprecated("Deprecated in Java")
    override fun onBackPressed() {
        if (web.canGoBack()) web.goBack() else finishLogin()
    }

    private fun finishLogin() {
        CookieManager.getInstance().flush()
        val n = Cookies.save(this)
        Toast.makeText(this, if (Cookies.isSignedIn(this)) getString(R.string.login_ok) else getString(R.string.login_not_yet, n),
            Toast.LENGTH_LONG).show()
        setResult(RESULT_OK)
        finish()
    }

    override fun onDestroy() { web.destroy(); super.onDestroy() }
}

/** Turns the WebView's cookies into a Netscape cookies.txt that yt-dlp understands. */
object Cookies {
    private val domains = listOf(".youtube.com", ".google.com")

    fun file(ctx: Context) = File(ctx.filesDir, "cookies.txt")

    fun has(ctx: Context) = file(ctx).let { it.isFile && it.length() > 0 }

    fun isSignedIn(ctx: Context) = has(ctx) && file(ctx).readText().let { "SAPISID" in it || "LOGIN_INFO" in it }

    fun save(ctx: Context): Int {
        val cm = CookieManager.getInstance()
        val expiry = System.currentTimeMillis() / 1000 + 180L * 24 * 3600
        val sb = StringBuilder("# Netscape HTTP Cookie File\n")
        var count = 0
        for (d in domains) {
            val raw = cm.getCookie("https://www" + d) ?: cm.getCookie("https://" + d.trimStart('.')) ?: continue
            for (pair in raw.split(";")) {
                val i = pair.indexOf('=')
                if (i <= 0) continue
                val name = pair.substring(0, i).trim()
                val value = pair.substring(i + 1).trim()
                if (name.isEmpty()) continue
                val secure = if (name.startsWith("__Secure-") || name.startsWith("__Host-")) "TRUE" else "FALSE"
                sb.append(d).append("\tTRUE\t/\t").append(secure).append('\t').append(expiry).append('\t')
                    .append(name).append('\t').append(value).append('\n')
                count++
            }
        }
        if (count > 0) file(ctx).writeText(sb.toString())
        return count
    }

    fun clear(ctx: Context) {
        file(ctx).delete()
        CookieManager.getInstance().removeAllCookies(null)
        CookieManager.getInstance().flush()
    }
}
