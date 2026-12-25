package com.shahzaib.downloader

import android.app.Notification
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import android.os.PowerManager
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.app.ServiceCompat
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch

/** Keeps a download running (with a progress notification) even when the app is closed. */
class DownloadService : Service() {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    @Volatile private var busy = false
    private var lastPush = 0L

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == ACTION_CANCEL) { Engine.cancel(); return START_NOT_STICKY }
        val url = intent?.getStringExtra(EXTRA_URL)
        if (url == null || busy) { if (!busy) stopSelf(); return START_NOT_STICKY }
        val title = intent.getStringExtra(EXTRA_TITLE) ?: "Video"
        val choice = Choice(intent.getStringExtra(EXTRA_LABEL) ?: "", intent.getIntExtra(EXTRA_QUALITY, 0),
            intent.getBooleanExtra(EXTRA_AUDIO, false))

        ServiceCompat.startForeground(this, NOTE_PROGRESS, progressNote(title, -1f, ""),
            if (Build.VERSION.SDK_INT >= 29) ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC else 0)
        busy = true
        val wake = (getSystemService(Context.POWER_SERVICE) as PowerManager)
            .newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "ShahzaibDownloader:dl").apply { acquire(3 * 60 * 60 * 1000L) }

        scope.launch {
            Engine.ensureReady(this@DownloadService)
            val result = Engine.download(this@DownloadService, url, title, choice) { p, eta, _ ->
                val now = System.currentTimeMillis()
                if (now - lastPush > 800) {
                    lastPush = now
                    notify(NOTE_PROGRESS, progressNote(title, p, etaText(eta)))
                }
            }
            if (wake.isHeld) wake.release()
            busy = false
            ServiceCompat.stopForeground(this@DownloadService, ServiceCompat.STOP_FOREGROUND_REMOVE)
            notify(NOTE_DONE, doneNote(result))
            stopSelf()
        }
        return START_NOT_STICKY
    }

    override fun onDestroy() { scope.cancel(); super.onDestroy() }

    private fun etaText(eta: Long) = if (eta > 0) "%d:%02d left".format(eta / 60, eta % 60) else ""

    private fun openAppIntent(): PendingIntent = PendingIntent.getActivity(
        this, 0, Intent(this, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP),
        PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)

    private fun progressNote(title: String, p: Float, eta: String): Notification {
        val cancel = PendingIntent.getService(this, 1,
            Intent(this, DownloadService::class.java).setAction(ACTION_CANCEL), PendingIntent.FLAG_IMMUTABLE)
        return NotificationCompat.Builder(this, App.CH_PROGRESS)
            .setSmallIcon(R.drawable.ic_notify)
            .setContentTitle(title)
            .setContentText(if (p >= 0) "${p.toInt()}%  $eta" else getString(R.string.preparing))
            .setProgress(100, if (p >= 0) p.toInt() else 0, p < 0)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setContentIntent(openAppIntent())
            .addAction(0, getString(R.string.cancel), cancel)
            .build()
    }

    private fun doneNote(result: DlState): Notification {
        val b = NotificationCompat.Builder(this, App.CH_DONE).setSmallIcon(R.drawable.ic_notify).setAutoCancel(true)
        return when (result) {
            is DlState.Done -> {
                val view = Intent(Intent.ACTION_VIEW).setDataAndType(result.uri, result.mime)
                    .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
                b.setContentTitle(getString(R.string.saved))
                    .setContentText(result.title)
                    .setContentIntent(PendingIntent.getActivity(this, 2, view, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT))
                    .build()
            }
            is DlState.Failed -> b.setContentTitle(getString(R.string.failed)).setContentText(result.message)
                .setContentIntent(openAppIntent()).build()
            else -> b.setContentTitle(getString(R.string.app_name)).build()
        }
    }

    private fun notify(id: Int, n: Notification) {
        try { NotificationManagerCompat.from(this).notify(id, n) } catch (_: SecurityException) { /* no permission */ }
    }

    companion object {
        const val ACTION_CANCEL = "cancel"
        const val EXTRA_URL = "url"
        const val EXTRA_TITLE = "title"
        const val EXTRA_LABEL = "label"
        const val EXTRA_QUALITY = "quality"
        const val EXTRA_AUDIO = "audio"
        private const val NOTE_PROGRESS = 1
        private const val NOTE_DONE = 2

        fun start(ctx: Context, url: String, title: String, c: Choice) {
            val i = Intent(ctx, DownloadService::class.java)
                .putExtra(EXTRA_URL, url).putExtra(EXTRA_TITLE, title)
                .putExtra(EXTRA_LABEL, c.label).putExtra(EXTRA_QUALITY, c.quality).putExtra(EXTRA_AUDIO, c.audio)
            if (Build.VERSION.SDK_INT >= 26) ctx.startForegroundService(i) else ctx.startService(i)
        }

        fun cancel(ctx: Context) {
            ctx.startService(Intent(ctx, DownloadService::class.java).setAction(ACTION_CANCEL))
        }
    }
}
