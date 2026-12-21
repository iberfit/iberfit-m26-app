package cl.iberfit.m26.phone

import cl.iberfit.nativebridge.runtime.IBERFITLegacySportAdmission
import android.Manifest
import android.app.*
import android.content.Intent
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.location.Location
import android.location.LocationListener
import android.location.LocationManager
import android.os.*
import java.util.UUID

/** Explicitly started from the visible DEBUG proof UI. Never restarts itself. */
class Connected360GpsQaService : Service(), LocationListener {
    companion object {
        const val START = "cl.iberfit.qa.gps.START"
        const val STOP = "cl.iberfit.qa.gps.STOP"
        private const val CHANNEL = "iberfit_gps_qa"
        private const val ID = 36014
        internal const val BRIDGE_SEGMENT = "bridgeSegment"
        internal const val BRIDGE_SPORT = "bridgeSport"
        internal val bridgeLease = Connected360GpsQaLease()
        @Volatile internal var snapshot: Connected360GpsQaCore.Snapshot? = null
            private set
        // A failed listener removal is not a confirmed stop. Block new proof
        // captures in this process rather than risking a second registration.
        @Volatile internal var shutdownUncertain = false
            private set
        @Volatile internal var active = false
            private set
    }
    private var run: String? = null
    private var bridgeSegment: String? = null
    private var startMs = 0L
    private var core: Connected360GpsQaCore? = null
    private val handler = Handler(Looper.getMainLooper())
    private var manager: LocationManager? = null
    private val deadline = Runnable { finishCapture("time-limit") }
    private val watchdog = object : Runnable {
        override fun run() {
            if (run == null) return
            if (bridgeSegment?.let { !bridgeLease.owns(it) } == true) { finishCapture("stopped"); return }
            if (checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) != PackageManager.PERMISSION_GRANTED ||
                !notificationsAllowed()) {
                finishCapture("permission-revoked"); return
            }
            val c = core ?: return
            if (SystemClock.elapsedRealtime() - (c.snapshot().lastFixMs ?: startMs) > 30_000) {
                c.gap()
            }
            publishSnapshot(c.snapshot())
            handler.postDelayed(this, 1000)
        }
    }
    override fun onBind(intent: Intent?): IBinder? = null
    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == STOP) {
            if (run != null && run == intent.getStringExtra("run")) finishCapture("stopped")
            else if (run == null) stopSelf(startId)
            return START_NOT_STICKY
        }
        if (!IBERFITLegacySportAdmission.allows(this)) { if(run==null)stopSelf(startId); return START_NOT_STICKY }
        if (intent?.action != START || run != null || shutdownUncertain || Connected360AuthenticatedAthleticService.busy || Connected360AthleticQaService.busy || Connected360AthleticQaService.shutdownUncertain) {
            if (run == null) stopSelf(startId)
            return START_NOT_STICKY
        }
        val segment = intent.getStringExtra(BRIDGE_SEGMENT)
        val maxSpeed = when (intent.getStringExtra(BRIDGE_SPORT)) {
            "running" -> 12.0; "walking" -> 4.0; "cycling" -> 35.0; else -> null
        }
        val now = SystemClock.elapsedRealtime()
        if (segment != null) {
            if (maxSpeed == null || !bridgeLease.claim(segment, now)) { stopSelf(startId); return START_NOT_STICKY }
            bridgeSegment = segment
            if (!bridgeLease.attachShutdown(segment) { finishCapture("stopped") }) {
                finishCapture("unavailable"); return START_NOT_STICKY
            }
        } else if (bridgeLease.busy) { stopSelf(startId); return START_NOT_STICKY }
        snapshot = null
        if (checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) != PackageManager.PERMISSION_GRANTED ||
            (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED)) {
            finishCapture("permission-required"); return START_NOT_STICKY
        }
        run = UUID.randomUUID().toString()
        startMs = now
        core = Connected360GpsQaCore(startMs, maxSpeed ?: 35.0)
        try {
            val nm = requireNotNull(getSystemService(NotificationManager::class.java))
            nm.createNotificationChannel(NotificationChannel(CHANNEL, "Prueba GPS IBERFIT", NotificationManager.IMPORTANCE_LOW))
            check(notificationsAllowed())
            val stop = Intent(this, Connected360GpsQaService::class.java).setAction(STOP).putExtra("run", run)
                .setData(android.net.Uri.parse("iberfit-qa://gps-stop/$run"))
            val pi = PendingIntent.getService(this, 0, stop, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
            val notification = Notification.Builder(this, CHANNEL)
                .setSmallIcon(android.R.drawable.ic_menu_mylocation).setContentTitle("IBERFIT · prueba GPS activa")
                .setContentText("Captura local de prueba. No se envían datos.").setOngoing(true)
                .addAction(Notification.Action.Builder(null, "Detener", pi).build()).build()
            if (Build.VERSION.SDK_INT >= 29) startForeground(ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION)
            else startForeground(ID, notification)
            val lm = requireNotNull(getSystemService(LocationManager::class.java))
            manager = lm
            check(lm.isProviderEnabled(LocationManager.GPS_PROVIDER))
            lm.requestLocationUpdates(LocationManager.GPS_PROVIDER, 1000L, 0f, this, Looper.getMainLooper())
            active = true; core?.snapshot()?.let(::publishSnapshot)
            handler.postDelayed(deadline, 6 * 60 * 60 * 1000L)
            handler.postDelayed(watchdog, 1000)
        } catch (_: Exception) { finishCapture("unavailable") }
        return START_NOT_STICKY
    }
    override fun onLocationChanged(location: Location) {
        val c = core ?: return
        if (!active) return
        if (bridgeSegment?.let { !bridgeLease.owns(it) } == true) { finishCapture("stopped"); return }
        @Suppress("DEPRECATION") val mock = location.isFromMockProvider
        c.accept(Connected360GpsQaCore.Fix(location.elapsedRealtimeNanos / 1_000_000, location.latitude,
            location.longitude, if (location.hasAccuracy()) location.accuracy.toDouble() else Double.NaN, mock), SystemClock.elapsedRealtime(),
            getSystemService(PowerManager::class.java)?.isInteractive)
        publishSnapshot(c.snapshot())
    }
    override fun onProviderDisabled(provider: String) { if (active) finishCapture("provider-disabled") }
    override fun onProviderEnabled(provider: String) = Unit
    @Deprecated("Legacy callback") override fun onStatusChanged(provider: String?, status: Int, extras: Bundle?) = Unit
    private fun notificationsAllowed(): Boolean {
        val nm = getSystemService(NotificationManager::class.java) ?: return false
        return nm.areNotificationsEnabled() &&
            (nm.getNotificationChannel(CHANNEL)?.importance ?: NotificationManager.IMPORTANCE_NONE) != NotificationManager.IMPORTANCE_NONE
    }
    private fun publishSnapshot(value: Connected360GpsQaCore.Snapshot) {
        val segment = bridgeSegment
        if (segment == null) snapshot = value
        else bridgeLease.publish(segment, SystemClock.elapsedRealtime(), value)
    }
    private fun release(reason: String): Boolean {
        active = false; run = null; handler.removeCallbacksAndMessages(null)
        val removed = try { manager?.removeUpdates(this); true } catch (_: Exception) { false }
        if (!removed) shutdownUncertain = true
        manager = null
        val finalReason = if (removed) reason else "shutdown-uncertain"
        val c = core
        if (c != null) { c.stop(finalReason); publishSnapshot(c.snapshot()) }
        else if (snapshot == null) publishSnapshot(Connected360GpsQaCore.Snapshot(0,0,0.0,null,finalReason))
        bridgeSegment?.let { bridgeLease.noteShutdown(it, removed) }
        bridgeSegment = null; core = null
        stopForeground(STOP_FOREGROUND_REMOVE)
        return removed
    }
    private fun finishCapture(reason: String): Boolean { val removed = release(reason); stopSelf(); return removed }
    override fun onDestroy() { if (core != null || active || bridgeSegment != null) release("interrupted"); super.onDestroy() }
}
