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
import cl.iberfit.m26.wear.experience.WearPhoneCommandGate as WearGate
import cl.iberfit.nativebridge.ble.IBERFITBlePreferredDevice
import cl.iberfit.nativebridge.ble.IBERFITBlePreferredDeviceStore

/** Internal DEBUG service. No caller is registered until the authenticated
 * native gesture and account lifecycle are certified. The Intent carries only
 * a one-use opaque ticket; a signed grant never enters extras or disk. */
class Connected360AuthenticatedAthleticService : Service() {
    companion object {
        private const val START = "cl.iberfit.qa.authenticated.START"
        private const val FINISH = "cl.iberfit.qa.authenticated.FINISH"
        private const val PAUSE = "cl.iberfit.qa.authenticated.PAUSE"
        private const val RESUME = "cl.iberfit.qa.authenticated.RESUME"
        private const val ABORT = "cl.iberfit.qa.authenticated.ABORT"
        private const val CHANNEL = "iberfit_authenticated_athletic_qa"
        private const val NOTIFICATION = 36027
        private data class Admission(val ticket: String, val grant: Connected360OfflineCaptureAuthorization.Grant,
            val sport: Connected360AthleticQaCore.Sport, val wearPeer: String?, val bleDevice: IBERFITBlePreferredDevice?,
            val handoff: Connected360NativeCaptureAuthority.ServiceAdmission, val wearControl: WearServiceControlAdmission?) {
            fun stopped(confirmed: Boolean) { handoff.stopped(confirmed) }
        }
        // Reservations and legacy GPS admission all run on the main looper.
        private var pending: Admission? = null
        private var owner: Admission? = null
        private var poisoned = false
        internal val busy: Boolean get() = pending != null || owner != null || poisoned
        private fun main() = check(Looper.myLooper() == Looper.getMainLooper())
        internal fun launch(activity: Activity, handoff: Connected360NativeCaptureAuthority.ServiceAdmission,
                            sport: Connected360AthleticQaCore.Sport, wearPeer: String? = null,
                            bleDevice: IBERFITBlePreferredDevice? = null,
                            wearControl: WearServiceControlAdmission? = null): Boolean {
            main()
            val grant = handoff.claim() ?: return false
            fun rejected(): Boolean { handoff.stopped(true); return false }
            if (!IBERFITLegacySportAdmission.allows(activity)) return rejected()
            try {
                if (busy || activity.isFinishing || activity.isDestroyed || !activity.hasWindowFocus() || !grant.active() ||
                    Connected360AthleticQaService.busy || Connected360AthleticQaService.shutdownUncertain ||
                    Connected360GpsQaService.active || Connected360GpsQaService.bridgeLease.busy || Connected360GpsQaService.shutdownUncertain) return rejected()
                if (wearPeer != null && (Connected360WearQaPreference(activity).load() != wearPeer ||
                        !Connected360WearQaCapture.gate.available())) return rejected()
                if (bleDevice != null && (wearPeer != null || IBERFITBlePreferredDeviceStore(activity).load() != bleDevice ||
                        (Build.VERSION.SDK_INT >= 31 && activity.checkSelfPermission(Manifest.permission.BLUETOOTH_CONNECT) != PackageManager.PERMISSION_GRANTED))) return rejected()
                if (wearControl != null && !wearControl.accepts(grant)) return rejected()
                val a = Admission(UUID.randomUUID().toString(), grant, sport, wearPeer, bleDevice, handoff, wearControl)
                pending = a
                return try {
                    activity.startForegroundService(Intent(activity, Connected360AuthenticatedAthleticService::class.java)
                        .setAction(START).putExtra("ticket", a.ticket))
                    check(Handler(Looper.getMainLooper()).postDelayed({ if (pending === a) { pending = null; a.stopped(true) } }, 10_000L))
                    true
                } catch (_: Exception) { if (pending === a) pending = null; a.stopped(true); false }
            } catch (_: Exception) { return rejected() }
        }
        /** Explicit foreground finish belongs to the exact submitted admission. */
        internal fun requestFinish(activity: Activity, handoff: Connected360NativeCaptureAuthority.ServiceAdmission): Boolean {
            main()
            val a = owner ?: return false
            if (a.handoff !== handoff || !a.grant.active() || activity.isFinishing || activity.isDestroyed || !activity.hasWindowFocus()) return false
            return try {
                activity.startService(Intent(activity,Connected360AuthenticatedAthleticService::class.java)
                    .setAction(FINISH).putExtra("ticket",a.ticket)) != null
            } catch (_: Exception) { a.grant.retire(); false }
        }
        /** Native account owner must invoke this on local logout/account switch. */
        internal fun retireAccount() {
            main()
            pending?.stopped(true); pending = null
            owner?.grant?.retire() // watchdog stops even without sensor callbacks
        }
    }
    private val mainHandler = Handler(Looper.getMainLooper())
    private var admission: Admission? = null
    private var thread: HandlerThread? = null
    private var worker: Handler? = null
    private var coordinator: Connected360OfflineServiceOrchestrator? = null // worker only
    private var connectedControl: WearCanonicalWorker? = null // worker only
    private var terminal = false // worker only
    @Volatile private var closing = false
    private var gps: LocationManager? = null // worker only
    private var listener: LocationListener? = null // worker only
    private var gpsUncertain = false // worker only, never reset
    private var gpsEpoch: Any? = null
    private var wear: Connected360AuthenticatedWearPort? = null // worker only
    private var wearUncertain = false
    private var ble: Connected360AuthenticatedBlePort? = null // worker only
    private var bleUncertain = false
    private var lastAcceptedFix = 0L
    private var gapReported = false
    private fun permitted(): Boolean {
        val nm = getSystemService(NotificationManager::class.java) ?: return false
        return checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED &&
            (Build.VERSION.SDK_INT < 33 || checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED) &&
            (admission?.bleDevice == null || Build.VERSION.SDK_INT < 31 || checkSelfPermission(Manifest.permission.BLUETOOTH_CONNECT) == PackageManager.PERMISSION_GRANTED) &&
            nm.areNotificationsEnabled() && (nm.getNotificationChannel(CHANNEL)?.importance ?: 0) != NotificationManager.IMPORTANCE_NONE
    }
    private fun notification(a: Admission, paused: Boolean, recovery: Boolean = false): Notification {
        fun command(action: String): PendingIntent = PendingIntent.getService(this, 0,
            Intent(this, Connected360AuthenticatedAthleticService::class.java).setAction(action).putExtra("ticket",a.ticket)
                .setData(android.net.Uri.parse("iberfit-qa://authenticated/${a.ticket}/$action")),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        val builder = Notification.Builder(this, CHANNEL).setSmallIcon(android.R.drawable.ic_menu_mylocation)
            .setContentTitle("IBERFIT · entrenamiento QA")
            .setContentText(if (recovery) "Confirmación pendiente · puedes detener la captura" else if (paused) "Entrenamiento en pausa" else "Captura GPS local autorizada")
            .setOngoing(true).setOnlyAlertOnce(true)
        if (recovery) builder.addAction(Notification.Action.Builder(null, "Detener sin finalizar", command(ABORT)).build())
        else builder.addAction(Notification.Action.Builder(null, if (paused) "Reanudar" else "Pausar", command(if (paused) RESUME else PAUSE)).build())
            .addAction(Notification.Action.Builder(null, "Finalizar", command(FINISH)).build())
        return builder.build()
    }
    override fun onBind(intent: Intent?): IBinder? = null
    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val ticket = intent?.getStringExtra("ticket")
        if(intent?.action in setOf(START,RESUME)&&!IBERFITLegacySportAdmission.allows(this)){
            if(admission==null){pending?.takeIf{it.ticket==ticket}?.let{pending=null;it.stopped(true)};stopSelf(startId)}
            return START_NOT_STICKY
        }
        if (intent?.action == START && admission == null) {
            val a = pending
            if (a == null || a.ticket != ticket || !a.grant.active()) { if (a != null && a.ticket == ticket) { pending = null; a.stopped(true) }; stopSelf(startId); return START_NOT_STICKY }
            pending = null; owner = a; admission = a
            try {
                val nm = requireNotNull(getSystemService(NotificationManager::class.java))
                nm.createNotificationChannel(NotificationChannel(CHANNEL,"Entrenamiento autorizado IBERFIT QA",NotificationManager.IMPORTANCE_LOW))
                check(permitted())
                if (Build.VERSION.SDK_INT >= 29) startForeground(NOTIFICATION, notification(a,false), ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION or
                    (if (a.bleDevice != null) ServiceInfo.FOREGROUND_SERVICE_TYPE_CONNECTED_DEVICE else 0))
                else startForeground(NOTIFICATION, notification(a,false))
                val t = HandlerThread("iberfit-athletic-qa").also { it.start() }; thread = t
                val h = Handler(t.looper); worker = h
                check(h.post { guarded { startWorker(a) } })
            } catch (_: Exception) { a.stopped(true); closing = true; thread?.quitSafely(); owner = null; stopForeground(STOP_FOREGROUND_REMOVE); stopSelf() }
        } else if (ticket != null && ticket == admission?.ticket && !closing) {
            val action = intent?.action
            if (action in setOf(PAUSE,RESUME,FINISH) || (action == ABORT && admission?.wearControl != null)) {
                if (worker?.post { guarded { command(action) } } != true) failPosting()
            }
        } else if (admission == null) stopSelf(startId)
        return START_NOT_STICKY
    }
    private fun failPosting() { admission?.grant?.retire(); closing = true; poisoned = true; stopSelf() }
    private fun guarded(action: () -> Unit) {
        if (terminal) return
        try { action() } catch (_: Exception) { endWorker() }
    }
    private fun startWorker(a: Admission) {
        check(!closing && permitted() && a.grant.active())
        val spool = Connected360AccountAthleticStore.offlineSpool(this,a.grant)
        val controller = Connected360OfflineWorkoutController(a.grant,spool,SystemClock::elapsedRealtime,System::currentTimeMillis)
        val c = Connected360OfflineServiceOrchestrator(controller, object: Connected360OfflineServiceOrchestrator.Sensors {
            override fun start(epoch: Any) { startGps(epoch); startWear(a,epoch); startBle(a,epoch) }
            override fun stop(): Boolean = stopSensors()
        },SystemClock::elapsedRealtime)
        coordinator = c
        val opt = a.wearControl
        if (opt == null) check(c.start(a.sport))
        else {
            val control = opt.create(a.grant,a.sport,c,SystemClock::elapsedRealtime,
                { task -> worker?.post { guarded { task() } } == true }, ::connectedChanged)
            connectedControl = control
            check(control.start())
            opt.attach(control)
        }
        check(worker?.postDelayed(tick,1000L)==true)
    }
    private val tick = object: Runnable {
        override fun run() = guarded {
            val c = requireNotNull(coordinator)
            if (closing || !permitted() || wear?.healthy() == false || ble?.healthy() == false || !(connectedControl?.tick() ?: c.tick())) { endWorker(); return@guarded }
            val epoch = gpsEpoch
            if (epoch != null && !gapReported && SystemClock.elapsedRealtime() - lastAcceptedFix > 30_000L) {
                if (c.gap(epoch)) gapReported = true else if (c.status()==Connected360OfflineServiceOrchestrator.State.RECOVERY_REQUIRED) { endWorker(); return@guarded }
            }
            check(worker?.postDelayed(this,1000L)==true)
        }
    }
    private fun command(action: String?) {
        if (closing || !permitted()) { endWorker(); return }
        val c = requireNotNull(coordinator)
        val control = connectedControl
        if (control != null) {
            when(action) {
                PAUSE -> control.local(WearGate.Action.PAUSE)
                RESUME -> control.local(WearGate.Action.RESUME)
                FINISH -> control.local(WearGate.Action.FINISH)
                ABORT -> control.abortCapture()
            }
            if (!terminal) connectedChanged()
            return
        }
        when (action) {
            PAUSE -> if (c.pause()) updateNotification(true)
            RESUME -> if (c.resume()) updateNotification(false)
            FINISH -> { c.finish(); endWorker() }
        }
    }
    private fun connectedChanged() {
        if (terminal) return
        when (requireNotNull(coordinator).status()) {
            Connected360OfflineServiceOrchestrator.State.RUNNING -> updateNotification(false,connectedControl?.recoveryPending()==true)
            Connected360OfflineServiceOrchestrator.State.PAUSED -> updateNotification(true,connectedControl?.recoveryPending()==true)
            else -> endWorker()
        }
    }
    private fun updateNotification(paused: Boolean, recovery: Boolean = false) {
        val a = requireNotNull(admission)
        mainHandler.post { if (!closing && owner === a) runCatching { getSystemService(NotificationManager::class.java)?.notify(NOTIFICATION,notification(a,paused,recovery)) }.onFailure { a.grant.retire() } }
    }
    private fun startGps(epoch: Any) {
        check(!closing && permitted() && listener == null && !gpsUncertain)
        val manager = requireNotNull(getSystemService(LocationManager::class.java))
        check(manager.isProviderEnabled(LocationManager.GPS_PROVIDER))
        val l = object: LocationListener {
            override fun onLocationChanged(location: Location) = guarded {
                if (listener !== this) return@guarded
                if (closing || !permitted()) { endWorker(); return@guarded }
                @Suppress("DEPRECATION") val mock = location.isFromMockProvider
                val accepted = coordinator?.fix(epoch,Connected360GpsQaCore.Fix(location.elapsedRealtimeNanos/1_000_000L,
                    location.latitude,location.longitude,if(location.hasAccuracy()) location.accuracy.toDouble() else Double.NaN,mock),
                    getSystemService(PowerManager::class.java)?.isInteractive)
                if (accepted == true) { lastAcceptedFix = SystemClock.elapsedRealtime(); gapReported = false }
                if (coordinator?.status()==Connected360OfflineServiceOrchestrator.State.RECOVERY_REQUIRED) endWorker()
            }
            override fun onProviderDisabled(provider: String) = guarded { if (listener === this) endWorker() }
            override fun onProviderEnabled(provider: String) = Unit
            @Deprecated("Legacy callback") override fun onStatusChanged(provider: String?, status: Int, extras: Bundle?) = Unit
        }
        gps = manager; listener = l // compensate partially successful registration
        gpsEpoch = epoch; lastAcceptedFix = SystemClock.elapsedRealtime(); gapReported = false
        manager.requestLocationUpdates(LocationManager.GPS_PROVIDER,1000L,0f,l,requireNotNull(worker).looper)
    }
    private fun startWear(a: Admission, epoch: Any) {
        val peer = a.wearPeer ?: return
        check(wear == null && !wearUncertain)
        val port = Connected360AuthenticatedWearPort(this,peer,requireNotNull(worker),
            { bpm, recorded, receipt -> guarded {
                if (!closing && permitted()) coordinator?.pulse(epoch,bpm,recorded,receipt,Connected360AthleticQaPulse.Source.WEAR_OS)
                else endWorker()
            } }, { guarded { endWorker() } })
        wear = port
        port.start()
    }
    private fun startBle(a: Admission, epoch: Any) {
        val device = a.bleDevice ?: return
        check(a.wearPeer == null && ble == null && !bleUncertain)
        val port = Connected360AuthenticatedBlePort(this,device,requireNotNull(worker),
            { bpm, recorded, receipt -> guarded {
                if (!closing && permitted()) coordinator?.pulse(epoch,bpm,recorded,receipt,Connected360AthleticQaPulse.Source.BLE_DIRECT)
                else endWorker()
            } }, { guarded { endWorker() } })
        ble = port
        port.start()
    }
    private fun stopSensors(): Boolean {
        val gpsStopped = stopGps()
        val port = wear; wear = null
        if (port != null && !runCatching { port.stop() }.getOrDefault(false)) wearUncertain = true
        val blePort = ble; ble = null
        if (blePort != null && !runCatching { blePort.stop() }.getOrDefault(false)) bleUncertain = true
        return gpsStopped && !wearUncertain && !bleUncertain
    }
    private fun stopGps(): Boolean {
        val l = listener; listener = null; gpsEpoch = null
        if (l != null && !runCatching { requireNotNull(gps).removeUpdates(l) }.isSuccess) gpsUncertain = true
        gps = null
        return !gpsUncertain
    }
    private fun endWorker() {
        if (terminal) return
        terminal = true; closing = true; admission?.grant?.retire()
        worker?.removeCallbacks(tick)
        // Detach transport composition independently; always attempt sensor shutdown.
        val control = connectedControl; connectedControl = null
        runCatching { admission?.wearControl?.detach() }
        val closedControl = runCatching { control?.close() }.isSuccess
        val revoked = runCatching { coordinator?.revoke() }.isSuccess
        val sensorsStopped = runCatching { stopSensors() }.getOrDefault(false)
        val confirmed = closedControl && revoked && sensorsStopped
        val a = admission
        mainHandler.post {
            if (!confirmed) poisoned = true
            a?.stopped(confirmed)
            if (owner === a) owner = null
            stopForeground(STOP_FOREGROUND_REMOVE); stopSelf()
        }
        thread?.quitSafely()
    }
    override fun onDestroy() {
        closing = true; admission?.grant?.retire()
        // Do not release the reservation on the main looper before the worker
        // confirms sensor removal. A dead worker poisons this process lane.
        if (owner === admission && admission != null && worker?.post { endWorker() } != true) { poisoned = true; owner = null }
        super.onDestroy()
    }
}
