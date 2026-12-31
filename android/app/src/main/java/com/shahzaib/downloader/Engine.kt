package com.shahzaib.downloader

import android.content.ContentValues
import android.content.Context
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import android.webkit.MimeTypeMap
import androidx.core.content.FileProvider
import com.yausername.ffmpeg.FFmpeg
import com.yausername.youtubedl_android.YoutubeDL
import com.yausername.youtubedl_android.YoutubeDLRequest
import com.yausername.youtubedl_android.mapper.VideoInfo
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import java.io.File

/** One quality button: a video with a max quality (shorter side, e.g. 720) or MP3 audio. */
data class Choice(val label: String, val quality: Int, val audio: Boolean)

data class Found(val url: String, val title: String, val site: String, val uploader: String,
                 val duration: Int, val thumbnail: String?, val choices: List<Choice>)

sealed class DlState {
    data object Idle : DlState()
    data class Working(val title: String, val percent: Float, val etaSec: Long, val note: String) : DlState()
    data class Done(val title: String, val uri: Uri, val mime: String) : DlState()
    data class Failed(val message: String) : DlState()
}

/** Runs yt-dlp + ffmpeg on the phone (no server needed). */
object Engine {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private val initLock = Mutex()
    @Volatile private var ready = false

    private val _status = MutableStateFlow("")
    /** Short engine message for the footer ("Preparing…", "Engine updated", version). */
    val status: StateFlow<String> = _status

    private val _state = MutableStateFlow<DlState>(DlState.Idle)
    val state: StateFlow<DlState> = _state

    const val PROCESS_ID = "download"
    private const val FOLDER = "Shahzaib Downloader"

    fun warmUp(ctx: Context) {
        appCtx = ctx.applicationContext
        scope.launch {
            try {
                ensureReady(ctx)
                updateIfOld(ctx)
            } catch (e: Exception) {
                _status.value = ctx.getString(R.string.engine_failed)
            }
        }
    }

    suspend fun ensureReady(ctx: Context) = initLock.withLock {
        if (appCtx == null) appCtx = ctx.applicationContext
        if (ready) return@withLock
        _status.value = ctx.getString(R.string.engine_preparing)
        withContext(Dispatchers.IO) {
            YoutubeDL.getInstance().init(ctx.applicationContext)
            FFmpeg.getInstance().init(ctx.applicationContext)
        }
        ready = true
        _status.value = versionText(ctx)
    }

    /** Websites change often; a fresh yt-dlp keeps downloads working. Checked once a day. */
    private suspend fun updateIfOld(ctx: Context) {
        val prefs = ctx.getSharedPreferences("engine", Context.MODE_PRIVATE)
        if (prefs.getString("channel", "") != "nightly") prefs.edit().putString("channel", "nightly").putLong("updated", 0L).apply()
        val last = prefs.getLong("updated", 0L)
        if (System.currentTimeMillis() - last < 24L * 3600 * 1000) return
        _status.value = ctx.getString(R.string.engine_updating)
        try {
            withContext(Dispatchers.IO) {
                YoutubeDL.getInstance().updateYoutubeDL(ctx.applicationContext, YoutubeDL.UpdateChannel.NIGHTLY)
            }
            prefs.edit().putLong("updated", System.currentTimeMillis()).apply()
        } catch (_: Exception) { /* offline: try next time */ }
        _status.value = versionText(ctx)
    }

    private fun versionText(ctx: Context): String {
        val v = try { YoutubeDL.getInstance().version(ctx.applicationContext) } catch (_: Exception) { null }
        return if (v.isNullOrBlank()) ctx.getString(R.string.engine_ready) else ctx.getString(R.string.engine_version, v)
    }

    @Volatile private var appCtx: Context? = null

    private fun baseOptions(r: YoutubeDLRequest) {
        appCtx?.let { c -> if (Cookies.has(c)) r.addOption("--cookies", Cookies.file(c).absolutePath) }
        r.addOption("--no-playlist")
        r.addOption("--socket-timeout", "20")
        r.addOption("--retries", "5")
        r.addOption("--fragment-retries", "5")
    }

    suspend fun lookUp(ctx: Context, url: String): Found = withContext(Dispatchers.IO) {
        ensureReady(ctx)
        val req = YoutubeDLRequest(url)
        baseOptions(req)
        val info: VideoInfo = YoutubeDL.getInstance().getInfo(req)
        Found(
            url = info.webpageUrl ?: url,
            title = cleanTitle(info.title ?: info.fulltitle ?: "Video"),
            site = info.extractorKey ?: "",
            uploader = info.uploader ?: "",
            duration = info.duration,
            thumbnail = info.thumbnail,
            choices = choicesFor(info),
        )
    }

    private fun cleanTitle(t: String) = t.replace(Regex("^[\\d.,KMB]+ (views|reactions)[^|]*\\|\\s*", RegexOption.IGNORE_CASE), "").trim()

    private fun choicesFor(info: VideoInfo): List<Choice> {
        val sizes = (info.formats ?: arrayListOf())
            .filter { (it.vcodec ?: "none") != "none" && it.height > 0 }
            .map { if (it.width > 0) minOf(it.width, it.height) else it.height }
            .toSet()
        val out = mutableListOf<Choice>()
        out += Choice("Best quality", 0, false)
        val top = sizes.maxOrNull() ?: 0
        for (q in listOf(2160, 1440, 1080, 720, 480, 360, 240, 144)) {
            if (top >= q * 0.9) out += Choice(label(q), q, false)
        }
        out += Choice("MP3 audio", 0, true)
        return out
    }

    private fun label(q: Int) = when (q) { 2160 -> "4K (2160p)"; 1440 -> "2K (1440p)"; else -> "${q}p" }

    /** Called from DownloadService (keeps running when the app is in the background). */
    fun download(ctx: Context, url: String, title: String, choice: Choice, onProgress: (Float, Long, String) -> Unit): DlState {
        val tmp = File(ctx.cacheDir, "dl").apply { deleteRecursively(); mkdirs() }
        return try {
            val req = YoutubeDLRequest(url)
            baseOptions(req)
            req.addOption("-o", tmp.absolutePath + "/%(title).90B.%(ext)s")
            req.addOption("--concurrent-fragments", "8")   // faster on YouTube / DASH videos
            req.addOption("--no-mtime")
            if (choice.audio) {
                req.addOption("-f", "ba/b")
                req.addOption("-x")
                req.addOption("--audio-format", "mp3")
                req.addOption("--audio-quality", "192K")
            } else {
                req.addOption("-f", "bv*+ba/b")
                req.addOption("-S", if (choice.quality > 0) "res:${choice.quality},vcodec:h264,acodec:aac,ext:mp4:m4a" else "res,vcodec:h264,acodec:aac,ext:mp4:m4a")
                req.addOption("--merge-output-format", "mp4")
            }
            _state.value = DlState.Working(title, 0f, -1, "")
            YoutubeDL.getInstance().execute(req, PROCESS_ID) { p, eta, line ->
                _state.value = DlState.Working(title, p, eta, line)
                onProgress(p, eta, line)
            }
            val file = tmp.listFiles()?.filter { it.isFile && !it.name.endsWith(".part") && !it.name.endsWith(".ytdl") }
                ?.maxByOrNull { it.length() } ?: throw IllegalStateException("Nothing was downloaded.")
            val (uri, mime) = saveToDownloads(ctx, file)
            DlState.Done(file.nameWithoutExtension, uri, mime).also { _state.value = it }
        } catch (e: YoutubeDL.CanceledException) {
            DlState.Failed(ctx.getString(R.string.err_cancelled)).also { _state.value = it }
        } catch (e: Exception) {
            DlState.Failed(friendly(ctx, e)).also { _state.value = it }
        } finally {
            tmp.deleteRecursively()
        }
    }

    fun cancel() {
        try { YoutubeDL.getInstance().destroyProcessById(PROCESS_ID) } catch (_: Exception) {}
    }

    fun reset() { if (_state.value !is DlState.Working) _state.value = DlState.Idle }

    private fun saveToDownloads(ctx: Context, file: File): Pair<Uri, String> {
        val ext = file.extension.lowercase()
        val mime = MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext) ?: if (ext == "mp3") "audio/mpeg" else "video/mp4"
        if (Build.VERSION.SDK_INT >= 29) {
            val values = ContentValues().apply {
                put(MediaStore.Downloads.DISPLAY_NAME, file.name)
                put(MediaStore.Downloads.MIME_TYPE, mime)
                put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/" + FOLDER)
                put(MediaStore.Downloads.IS_PENDING, 1)
            }
            val resolver = ctx.contentResolver
            val uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values)
                ?: throw IllegalStateException("Could not save to Downloads.")
            resolver.openOutputStream(uri)!!.use { out -> file.inputStream().use { it.copyTo(out, 1 shl 16) } }
            values.clear(); values.put(MediaStore.Downloads.IS_PENDING, 0)
            resolver.update(uri, values, null, null)
            return uri to mime
        } else {
            @Suppress("DEPRECATION")
            val dir = File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS), FOLDER).apply { mkdirs() }
            var dest = File(dir, file.name)
            var n = 1
            while (dest.exists()) dest = File(dir, "${file.nameWithoutExtension} ($n).${file.extension}").also { n++ }
            file.copyTo(dest)
            val uri = FileProvider.getUriForFile(ctx, ctx.packageName + ".files", dest)
            return uri to mime
        }
    }

    private fun friendly(ctx: Context, e: Exception): String = errorText(ctx, e, R.string.err_generic)

    /** A plain-language reason plus the real yt-dlp error line, so problems can be diagnosed. */
    fun errorText(ctx: Context, e: Throwable, fallback: Int): String {
        val raw = e.message ?: e.toString()
        val m = raw.lowercase()
        val reason = when {
            "libpython" in m || "exec format" in m || "no closing quote" in m || "syntax error" in m ->
                ctx.getString(R.string.err_wrong_apk)
            "not a bot" in m || "confirm you" in m -> ctx.getString(R.string.err_bot)
            "unsupported url" in m -> ctx.getString(R.string.err_unsupported)
            "private" in m || "sign in" in m || "login" in m || "cookies" in m -> ctx.getString(R.string.err_login)
            "unavailable" in m || "not available" in m || "404" in m -> ctx.getString(R.string.err_unavailable)
            "unable to download" in m || "timed out" in m || "network" in m || "connection" in m ||
                "resolve" in m || "ssl" in m -> ctx.getString(R.string.err_network)
            "no space" in m -> ctx.getString(R.string.err_space)
            else -> ctx.getString(fallback)
        }
        val line = raw.lines().map { it.trim() }.lastOrNull { it.startsWith("ERROR") }
            ?: raw.lines().map { it.trim() }.firstOrNull { it.isNotEmpty() } ?: ""
        val detail = line.replace(Regex("\\s+"), " ").take(220)
        return if (detail.isEmpty()) reason else "$reason\n\n" + ctx.getString(R.string.details) + " " + detail
    }

    fun isBotError(e: Throwable): Boolean {
        val m = (e.message ?: "").lowercase()
        return "not a bot" in m || "confirm you" in m || ("sign in" in m && "youtube" in m)
    }

    /** After a failure, refresh yt-dlp right away (at most once an hour) in case a site changed. */
    fun updateSoon(ctx: Context) {
        val prefs = ctx.getSharedPreferences("engine", Context.MODE_PRIVATE)
        if (System.currentTimeMillis() - prefs.getLong("forced", 0L) < 3600_000L) return
        prefs.edit().putLong("forced", System.currentTimeMillis()).putLong("updated", 0L).apply()
        scope.launch { try { updateIfOld(ctx) } catch (_: Exception) {} }
    }
}
