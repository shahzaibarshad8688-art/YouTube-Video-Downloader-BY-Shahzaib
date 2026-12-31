package com.shahzaib.downloader

import android.Manifest
import android.app.Activity
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.os.Build
import android.os.Bundle
import android.view.KeyEvent
import android.view.View
import android.view.inputmethod.EditorInfo
import android.view.inputmethod.InputMethodManager
import android.widget.Button
import android.widget.EditText
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.ProgressBar
import android.widget.TextView
import android.widget.Toast
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.MainScope
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.net.URL

class MainActivity : Activity() {
    companion object { private const val REQ_LOGIN = 7 }

    private val ui: CoroutineScope = MainScope()
    private var lookupJob: Job? = null
    private var found: Found? = null

    private lateinit var input: EditText
    private lateinit var go: Button
    private lateinit var msg: TextView
    private lateinit var resultBox: View
    private lateinit var thumb: ImageView
    private lateinit var site: TextView
    private lateinit var title: TextView
    private lateinit var meta: TextView
    private lateinit var choices: LinearLayout
    private lateinit var dlBox: View
    private lateinit var dlTitle: TextView
    private lateinit var dlBar: ProgressBar
    private lateinit var dlText: TextView
    private lateinit var dlCancel: Button
    private lateinit var dlOpen: Button
    private lateinit var engine: TextView
    private lateinit var loginBtn: Button
    private lateinit var account: TextView

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_main)
        input = findViewById(R.id.url); go = findViewById(R.id.go); msg = findViewById(R.id.msg)
        resultBox = findViewById(R.id.result); thumb = findViewById(R.id.thumb); site = findViewById(R.id.site)
        title = findViewById(R.id.title); meta = findViewById(R.id.meta); choices = findViewById(R.id.choices)
        dlBox = findViewById(R.id.dlBox); dlTitle = findViewById(R.id.dlTitle); dlBar = findViewById(R.id.dlBar)
        dlText = findViewById(R.id.dlText); dlCancel = findViewById(R.id.dlCancel); dlOpen = findViewById(R.id.dlOpen)
        engine = findViewById(R.id.engine)
        loginBtn = findViewById(R.id.loginBtn); account = findViewById(R.id.account)
        loginBtn.setOnClickListener { openLogin() }
        account.setOnClickListener {
            if (Cookies.has(this)) { Cookies.clear(this); showAccount(); Toast.makeText(this, R.string.signed_out, Toast.LENGTH_SHORT).show() }
            else openLogin()
        }
        showAccount()

        findViewById<Button>(R.id.paste).setOnClickListener { pasteLink() }
        go.setOnClickListener { search() }
        input.setOnEditorActionListener { _, id, ev ->
            if (id == EditorInfo.IME_ACTION_GO || ev?.keyCode == KeyEvent.KEYCODE_ENTER) { search(); true } else false
        }
        dlCancel.setOnClickListener { DownloadService.cancel(this) }

        askPermissions()
        ui.launch { Engine.status.collect { engine.text = it } }
        ui.launch { Engine.state.collect { render(it) } }
        handleShare(intent)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        handleShare(intent)
    }

    override fun onDestroy() { ui.cancel(); super.onDestroy() }

    private fun handleShare(i: Intent?) {
        if (i?.action != Intent.ACTION_SEND) return
        val text = i.getStringExtra(Intent.EXTRA_TEXT) ?: return
        val link = Regex("https?://\\S+").find(text)?.value ?: return
        input.setText(link)
        search()
    }

    private fun pasteLink() {
        val cm = getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
        val text = cm.primaryClip?.takeIf { it.itemCount > 0 }?.getItemAt(0)?.coerceToText(this)?.toString().orEmpty()
        val link = Regex("https?://\\S+").find(text)?.value ?: text.trim()
        if (link.isEmpty()) { say(getString(R.string.nothing_to_paste), true); return }
        input.setText(link); input.setSelection(link.length)
        search()
    }

    private fun search() {
        val url = input.text.toString().trim().let { Regex("https?://\\S+").find(it)?.value ?: it }
        if (url.isEmpty()) { say(getString(R.string.paste_first), true); return }
        (getSystemService(Context.INPUT_METHOD_SERVICE) as InputMethodManager).hideSoftInputFromWindow(input.windowToken, 0)
        lookupJob?.cancel()
        resultBox.visibility = View.GONE
        loginBtn.visibility = View.GONE
        Engine.reset()
        go.isEnabled = false; go.text = getString(R.string.searching)
        say(getString(R.string.getting_details), false)
        lookupJob = ui.launch {
            try {
                val f = Engine.lookUp(this@MainActivity, url)
                found = f
                show(f)
                say("", false)
            } catch (e: Exception) {
                if (e is kotlinx.coroutines.CancellationException) throw e
                say(lookupError(e), true)
                if (Engine.isBotError(e)) loginBtn.visibility = View.VISIBLE
            } finally {
                go.isEnabled = true; go.text = getString(R.string.download)
            }
        }
    }

    private fun lookupError(e: Exception): String {
        Engine.updateSoon(this)
        return Engine.errorText(this, e, R.string.err_lookup)
    }

    private fun show(f: Found) {
        site.text = f.site.ifBlank { "Video" }.uppercase()
        title.text = f.title
        meta.text = listOf(f.uploader, duration(f.duration)).filter { it.isNotBlank() }.joinToString("  •  ")
        thumb.setImageDrawable(null); thumb.visibility = View.GONE
        f.thumbnail?.let { loadThumb(it) }
        choices.removeAllViews()
        for (c in f.choices) {
            val b = layoutInflater.inflate(R.layout.choice_button, choices, false) as Button
            b.text = if (c.audio) "🎵  ${c.label}" else "⬇  MP4  ${c.label}"
            if (c.audio) b.setBackgroundResource(R.drawable.btn_audio)
            b.setOnClickListener { startDownload(f, c) }
            choices.addView(b)
        }
        resultBox.visibility = View.VISIBLE
    }

    private fun loadThumb(url: String) = ui.launch {
        val bmp: Bitmap? = withContext(Dispatchers.IO) {
            try {
                URL(url).openStream().use { s ->
                    val opts = BitmapFactory.Options().apply { inSampleSize = 2 }
                    BitmapFactory.decodeStream(s, null, opts)
                }
            } catch (_: Exception) { null }
        }
        if (bmp != null) { thumb.setImageBitmap(bmp); thumb.visibility = View.VISIBLE }
    }

    private fun startDownload(f: Found, c: Choice) {
        if (Engine.state.value is DlState.Working) { Toast.makeText(this, R.string.wait_current, Toast.LENGTH_SHORT).show(); return }
        DownloadService.start(this, f.url, f.title, c)
    }

    private fun render(s: DlState) {
        when (s) {
            is DlState.Idle -> dlBox.visibility = View.GONE
            is DlState.Working -> {
                dlBox.visibility = View.VISIBLE
                dlTitle.text = s.title
                dlBar.isIndeterminate = s.percent <= 0f
                dlBar.progress = s.percent.toInt()
                val eta = if (s.etaSec > 0) "  •  " + "%d:%02d".format(s.etaSec / 60, s.etaSec % 60) + " " + getString(R.string.left) else ""
                dlText.text = if (s.percent > 0f) "${s.percent.toInt()}%$eta" else getString(R.string.preparing)
                dlCancel.visibility = View.VISIBLE; dlOpen.visibility = View.GONE
            }
            is DlState.Done -> {
                dlBox.visibility = View.VISIBLE
                dlTitle.text = s.title
                dlBar.isIndeterminate = false; dlBar.progress = 100
                dlText.text = getString(R.string.saved_to)
                dlCancel.visibility = View.GONE; dlOpen.visibility = View.VISIBLE
                dlOpen.setOnClickListener {
                    try {
                        startActivity(Intent(Intent.ACTION_VIEW).setDataAndType(s.uri, s.mime).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION))
                    } catch (_: Exception) { Toast.makeText(this, R.string.no_player, Toast.LENGTH_SHORT).show() }
                }
            }
            is DlState.Failed -> {
                dlBox.visibility = View.GONE
                say(s.message, true)
            }
        }
    }

    private fun openLogin() = startActivityForResult(Intent(this, LoginActivity::class.java), REQ_LOGIN)

    @Deprecated("Deprecated in Java")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        super.onActivityResult(requestCode, resultCode, data)
        if (requestCode != REQ_LOGIN) return
        showAccount()
        if (Cookies.has(this) && input.text.isNotBlank()) search()
    }

    private fun showAccount() {
        account.text = getString(if (Cookies.isSignedIn(this)) R.string.account_on else R.string.account_off)
    }

    private fun say(text: String, error: Boolean) {
        msg.text = text
        msg.setTextColor(getColor(if (error) R.color.error else R.color.muted))
        msg.visibility = if (text.isEmpty()) View.GONE else View.VISIBLE
    }

    private fun duration(s: Int): String {
        if (s <= 0) return ""
        val h = s / 3600; val m = (s % 3600) / 60; val sec = s % 60
        return if (h > 0) "%d:%02d:%02d".format(h, m, sec) else "%d:%02d".format(m, sec)
    }

    private fun askPermissions() {
        val need = mutableListOf<String>()
        if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED)
            need += Manifest.permission.POST_NOTIFICATIONS
        if (Build.VERSION.SDK_INT <= 28 && checkSelfPermission(Manifest.permission.WRITE_EXTERNAL_STORAGE) != PackageManager.PERMISSION_GRANTED)
            need += Manifest.permission.WRITE_EXTERNAL_STORAGE
        if (need.isNotEmpty() && Build.VERSION.SDK_INT >= 23) requestPermissions(need.toTypedArray(), 1)
    }
}
