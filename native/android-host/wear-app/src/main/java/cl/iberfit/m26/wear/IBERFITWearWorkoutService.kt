package cl.iberfit.m26.wear

import cl.iberfit.nativebridge.runtime.IBERFITLegacySportAdmission
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.util.Log
import cl.iberfit.nativebridge.heartrate.IBERFITHeartRateProviderChange
import cl.iberfit.nativebridge.heartrate.IBERFITHeartRateProviderError
import cl.iberfit.nativebridge.heartrate.IBERFITHeartRateProviderSnapshot
import cl.iberfit.nativebridge.heartrate.IBERFITHeartRateSample
import cl.iberfit.nativebridge.heartrate.IBERFITHeartRateSessionContext
import cl.iberfit.nativebridge.heartrate.IBERFITHeartRateSessionListener
import cl.iberfit.nativebridge.heartrate.IBERFITHeartRateSessionManager
import cl.iberfit.nativebridge.runtime.IBERFITWearDataLayerRuntime
import cl.iberfit.nativebridge.runtime.IBERFITWearIncomingSession
import cl.iberfit.nativebridge.runtime.IBERFITWearCommand
import cl.iberfit.nativebridge.runtime.IBERFITWearCommandOrder
import cl.iberfit.nativebridge.runtime.IBERFITWearAcceptedStop
import cl.iberfit.nativebridge.runtime.IBERFITWearPeerSession
import cl.iberfit.nativebridge.wear.IBERFITWearHealthServicesBridge
import java.time.Instant
import org.json.JSONArray
import org.json.JSONObject

class IBERFITWearWorkoutService : Service() {
    private lateinit var healthProvider:
        IBERFITWearHealthServicesBridge

    private lateinit var sessionManager:
        IBERFITHeartRateSessionManager

    private lateinit var dataLayer:
        IBERFITWearDataLayerRuntime

    private var foregroundStarted = false
    @Volatile private var autonomousForeground = false
    private val autonomousMount by lazy { WearAutonomousMount(this) }
    internal fun autonomousForegroundConfirmed(): Boolean = autonomousForeground
    private var closing = false
    private val incoming = IBERFITWearIncomingSession()
    private var qaOwner: String? = null
    private var qaStartedAt = 0L
    private val qaHandler = Handler(Looper.getMainLooper())
    private val qaWatchdog = object : Runnable {
        override fun run() {
            if (closing || !Connected360WearQaPhoneConsent(this@IBERFITWearWorkoutService).enabled()) return
            val owner = qaOwner ?: return
            if (!Connected360WearQaPhoneConsent(this@IBERFITWearWorkoutService).permits(owner) ||
                SystemClock.elapsedRealtime() - qaStartedAt >= 6 * 60 * 60 * 1000L) {
                closing = true; stopWorkout(); return
            }
            qaHandler.postDelayed(this, 10_000L)
        }
    }

    private val commandReceiver =
        object : BroadcastReceiver() {
            override fun onReceive(
                context: Context?,
                intent: Intent?
            ) {
                if (
                    intent?.action !=
                        INTERNAL_COMMAND_BROADCAST
                ) {
                    return
                }

                val command = readCommand(intent) ?: return
                handleCommand(command, intent.getStringExtra(EXTRA_SOURCE_NODE_ID) ?: return)
            }
        }

    private val sessionListener =
        object : IBERFITHeartRateSessionListener {
            override fun onPrimaryProviderChanged(
                change: IBERFITHeartRateProviderChange
            ) {
                Log.i(
                    TAG,
                    "PROVIDER_CHANGE previous=${change.previousProviderId} next=${change.nextProviderId}"
                )

                updateNotification(
                    "Fuente FC · " +
                        (
                            change.nextProviderId ?:
                                "sin fuente activa"
                        )
                )
            }

            override fun onProviderStateChanged(
                snapshot: IBERFITHeartRateProviderSnapshot
            ) {
                Log.i(
                    TAG,
                    "PROVIDER_STATE provider=${snapshot.descriptor.providerId} state=${snapshot.state} available=${snapshot.available} connected=${snapshot.connected}"
                )

                updateNotification(
                    "Frecuencia cardiaca · ${snapshot.state}"
                )
            }

            override fun onHeartRateSample(
                sample: IBERFITHeartRateSample
            ) {
                Log.d(
                    TAG,
                    "HEART_RATE_SAMPLE bpm=redacted provider=${sample.providerId}"
                )

                val execution = sample.executionId ?: return
                val peer = incoming.peerFor(execution) ?: return
                if (!Connected360WearQaPhoneConsent(this@IBERFITWearWorkoutService).permits(peer)) return
                dataLayer.sendSample(
                    sample.toDataLayerJson().put("commandSequence", order.sequenceFor(peer, execution) ?: return), peer
                ) { queued ->
                    if (queued) {
                        Log.d(
                            TAG,
                            "DATALAYER_SAMPLE_SEND=QUEUED bpm=redacted"
                        )
                    } else {
                        Log.w(
                            TAG,
                            "DATALAYER_SAMPLE_SEND=FAILED bpm=redacted"
                        )
                    }
                }

                updateNotification(
                    "FC ${sample.bpm.toInt()} bpm · entrenamiento activo"
                )
            }

            override fun onProviderError(
                error: IBERFITHeartRateProviderError
            ) {
                Log.e(
                    TAG,
                    "PROVIDER_ERROR provider=${error.providerId} code=${error.code} message=${error.message} recoverable=${error.recoverable}"
                )

                updateNotification(
                    "FC · ${error.code}"
                )
            }
        }

    override fun onCreate() {
        super.onCreate()

        running = true
        registerCommandReceiver()

        healthProvider =
            IBERFITWearHealthServicesBridge(this)

        sessionManager =
            IBERFITHeartRateSessionManager(
                listOf(healthProvider)
            )

        dataLayer =
            IBERFITWearDataLayerRuntime(
                context = this
            )
    }

    override fun onStartCommand(
        intent: Intent?,
        flags: Int,
        startId: Int
    ): Int {
        if (autonomousMount.handleStart(intent, sessionManager.currentExecutionId() != null || qaOwner != null || closing || foregroundStarted,
                { text -> ensureForeground(text, autonomous = true) }, { closing = true; stopWorkout() })) {
            if (!autonomousMount.hasOwner() && sessionManager.currentExecutionId() == null) stopSelf(startId)
            return START_NOT_STICKY
        }
        val command = intent?.let(::readCommand)
        val sourceNodeId = intent?.getStringExtra(EXTRA_SOURCE_NODE_ID)
        if(command!=null&&!IBERFITLegacySportAdmission.allowsCommand(this,command.action)){
            if(sourceNodeId!=null)dataLayer.sendReceipt(sourceNodeId,command,false)
            if(!autonomousMount.hasOwner()&&sessionManager.currentExecutionId()==null)stopSelf(startId)
            return START_NOT_STICKY
        }
        if (!WearAutonomousMount.legacyAllowed()) {
            if (command != null && sourceNodeId != null) dataLayer.sendReceipt(sourceNodeId, command, false)
            if (!autonomousMount.hasOwner() && sessionManager.currentExecutionId() == null) stopSelf(startId)
            return START_NOT_STICKY
        }
        if (command == null || sourceNodeId == null) {
            if (sessionManager.currentExecutionId() == null) stopSelf(startId)
            return START_NOT_STICKY
        }
        if (!foregroundStarted) {
            try {
                ensureForeground("Preparando entrenamiento")
            } catch (failure: Exception) {
                dataLayer.sendReceipt(sourceNodeId, command, false)
                order.retire(sourceNodeId, command.executionId)
                stopSelf(startId)
                return START_NOT_STICKY
            }
        }
        handleCommand(command, sourceNodeId)
        if (sessionManager.currentExecutionId() == null) stopSelf(startId)
        return START_NOT_STICKY
    }

    private fun readCommand(intent: Intent): IBERFITWearCommand? {
        return IBERFITWearCommand(
            intent.getStringExtra(EXTRA_COMMAND_ACTION) ?: return null,
            intent.getStringExtra(EXTRA_EXECUTION_ID) ?: return null,
            intent.getStringExtra(EXTRA_REQUEST_ID) ?: return null,
            intent.getLongExtra(EXTRA_SEQUENCE, -1L)
        ).takeIf { it.valid() }
    }

    private fun handleCommand(command: IBERFITWearCommand, sourceNodeId: String) {
        if (closing) { dataLayer.sendReceipt(sourceNodeId, command, false); return }
        if (!IBERFITLegacySportAdmission.allowsCommand(this,command.action)) { dataLayer.sendReceipt(sourceNodeId,command,false);return }
        if (!WearAutonomousMount.legacyAllowed()) { dataLayer.sendReceipt(sourceNodeId, command, false); return }
        if (!Connected360WearQaPhoneConsent(this).permits(sourceNodeId)) {
            dataLayer.sendReceipt(sourceNodeId, command, false); return
        }
        val executionId = command.executionId
        if (!order.admit(sourceNodeId, command)) {
            dataLayer.sendReceipt(sourceNodeId, command, false)
            return
        }
        // A positive receipt means the command handler accepted the operation.
        // The phone still requires an actual sample before claiming live pulse.
        val accepted = runCatching {
            when (command.action) {
                ACTION_START -> incoming.begin(sourceNodeId, executionId) && startHeartRateSession(executionId)
                ACTION_PAUSE -> incoming.setPaused(sourceNodeId, executionId, true).also {
                    if (it) { sessionManager.pause(); updateNotification("Entrenamiento en pausa") }
                }
                ACTION_RESUME -> incoming.setPaused(sourceNodeId, executionId, false).also {
                    if (it) { sessionManager.resume(); updateNotification("Reanudando entrenamiento") }
                }
                ACTION_STOP -> incoming.end(sourceNodeId, executionId).also {
                    if (it) sessionManager.stop()
                }
                else -> false
            }
        }.getOrDefault(false)
        if (!accepted) {
            order.retire(sourceNodeId, executionId)
            incoming.end(sourceNodeId, executionId)
            runCatching { sessionManager.stop() }
        }
        if (accepted && command.action == ACTION_START && Connected360WearQaPhoneConsent(this).enabled()) {
            qaOwner = sourceNodeId; qaStartedAt = SystemClock.elapsedRealtime()
            qaHandler.removeCallbacks(qaWatchdog); qaHandler.postDelayed(qaWatchdog, 10_000L)
        }
        if (accepted && command.action == ACTION_STOP) acceptedStops.record(sourceNodeId, command)
        dataLayer.sendReceipt(sourceNodeId, command, accepted)
        if (!accepted || command.action == ACTION_STOP) { closing = true; stopWorkout() }
    }

    private fun startHeartRateSession(
        commandExecutionId: String
    ): Boolean {
        val now = System.currentTimeMillis()

        val executionId = commandExecutionId

        val started =
            sessionManager.start(
                context =
                    IBERFITHeartRateSessionContext(
                        sessionId = "hr-$executionId",
                        executionId = executionId,
                        startedAtEpochMs = now
                    ),
                listener = sessionListener,
                preferredProviderId =
                    IBERFITWearHealthServicesBridge.PROVIDER_ID
            )

        Log.i(
            TAG,
            "SESSION_START_REQUEST accepted=$started"
        )

        if (!started) {
            updateNotification(
                "No se pudo iniciar una nueva sesión de FC"
            )
        }
        return started
    }

    private fun stopWorkout() {
        autonomousForeground = false
        Log.i(
            TAG,
            "SESSION_STOP_REQUEST"
        )

        sessionManager.stop()

        if (foregroundStarted) {
            stopForeground(STOP_FOREGROUND_REMOVE)
            foregroundStarted = false
        }

        stopSelf()
    }

    private fun registerCommandReceiver() {
        // Explicitly non-exported across API levels; keep signature permission as defense in depth.
        androidx.core.content.ContextCompat.registerReceiver(
            this,
            commandReceiver,
            IntentFilter(INTERNAL_COMMAND_BROADCAST),
            "$packageName.permission.WORKOUT_INTERNAL",
            null,
            androidx.core.content.ContextCompat.RECEIVER_NOT_EXPORTED
        )
    }

    private fun ensureForeground(
        initialText: String, autonomous: Boolean = false
    ) {
        createNotificationChannel()

        val notification =
            buildNotification(initialText)

        if (Build.VERSION.SDK_INT >= 34) {
            startForeground(
                NOTIFICATION_ID,
                notification,
                ServiceInfo.FOREGROUND_SERVICE_TYPE_HEALTH or
                    (if (autonomous) ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION else 0)
            )
        } else if (Build.VERSION.SDK_INT >= 29) {
            // Explicit type avoids implicitly starting DEBUG's location type
            // for the existing remote heart-rate service on older Android.
            startForeground(NOTIFICATION_ID, notification,
                if (autonomous) ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION else 0)
        } else {
            startForeground(NOTIFICATION_ID, notification)
        }

        foregroundStarted = true
        autonomousForeground = autonomous
    }

    private fun updateNotification(
        text: String
    ) {
        if (!foregroundStarted) return

        val manager =
            getSystemService(
                NotificationManager::class.java
            )

        manager.notify(
            NOTIFICATION_ID,
            buildNotification(text)
        )
    }

    private fun createNotificationChannel() {
        val manager =
            getSystemService(
                NotificationManager::class.java
            )

        val channel =
            NotificationChannel(
                NOTIFICATION_CHANNEL_ID,
                "Entrenamiento IBERFIT",
                NotificationManager.IMPORTANCE_LOW
            ).apply {
                description =
                    "Mantiene activo el entrenamiento y la frecuencia cardiaca."
                setShowBadge(false)
            }

        manager.createNotificationChannel(channel)
    }

    private fun buildNotification(
        text: String
    ): Notification {
        val openIntent =
            Intent(
                this,
                WearMainActivity::class.java
            ).apply {
                flags =
                    Intent.FLAG_ACTIVITY_SINGLE_TOP or
                        Intent.FLAG_ACTIVITY_CLEAR_TOP
            }

        val pendingIntent =
            PendingIntent.getActivity(
                this,
                0,
                openIntent,
                PendingIntent.FLAG_UPDATE_CURRENT or
                    PendingIntent.FLAG_IMMUTABLE
            )

        return Notification.Builder(
            this,
            NOTIFICATION_CHANNEL_ID
        )
            .setContentTitle("IBERFIT")
            .setContentText(text)
            .setSmallIcon(
                android.R.drawable.ic_media_play
            )
            .setContentIntent(pendingIntent)
            .setOngoing(true)
            .setCategory(Notification.CATEGORY_SERVICE)
            .build()
    }

    private fun IBERFITHeartRateSample.toDataLayerJson():
        JSONObject {
        val json =
            JSONObject()
                .put("type", "sample")
                .put("provider", providerId)
                .put("heartRateBpm", bpm)
                .put(
                    "quality",
                    quality.name.lowercase()
                )
                .put(
                    "deviceType",
                    deviceType.name.lowercase()
                )
                .put(
                    "contactStatus",
                    contactStatus.name.lowercase()
                )
                .put(
                    "receivedAtEpochMs",
                    receivedAtEpochMs
                )
                .put(
                    "recordedAt",
                    Instant.ofEpochMilli(
                        recordedAtEpochMs ?:
                            receivedAtEpochMs
                    ).toString()
                )

        recordedAtEpochMs?.let {
            json.put(
                "recordedAtEpochMs",
                it
            )
        }

        latencyMs?.let {
            json.put(
                "latencyMs",
                it
            )
        }

        deviceId
            ?.takeIf { it.isNotBlank() }
            ?.let {
                json.put(
                    "deviceId",
                    it
                )
            }

        executionId
            ?.takeIf { it.isNotBlank() }
            ?.let {
                json.put(
                    "executionId",
                    it
                )
            }

        sessionId
            ?.takeIf { it.isNotBlank() }
            ?.let {
                json.put(
                    "sessionId",
                    it
                )
            }

        val rrIntervals =
            JSONArray()

        rrIntervalsMs.forEach {
            rrIntervals.put(it)
        }

        json.put(
            "rrIntervalsMs",
            rrIntervals
        )

        return json
    }

    override fun onBind(intent: Intent?): IBinder? =
        null

    override fun onDestroy() {
        autonomousForeground = false
        autonomousMount.destroy()
        qaHandler.removeCallbacks(qaWatchdog); qaOwner = null
        running = false
        order.retireActive()

        runCatching {
            unregisterReceiver(
                commandReceiver
            )
        }

        if (
            this::sessionManager.isInitialized
        ) {
            sessionManager.stop()
        }

        if (
            this::healthProvider.isInitialized
        ) {
            healthProvider.close()
        }

        super.onDestroy()
    }

    companion object {
        private const val TAG =
            "IBERFITWorkout"

        const val ACTION_START = "start"
        const val ACTION_PAUSE = "pause"
        const val ACTION_RESUME = "resume"
        const val ACTION_STOP = "stop"

        private const val EXTRA_COMMAND_ACTION =
            "cl.iberfit.m26.extra.WORKOUT_ACTION"

        private const val EXTRA_EXECUTION_ID =
            "cl.iberfit.m26.extra.EXECUTION_ID"

        private const val EXTRA_REQUEST_ID = "cl.iberfit.m26.extra.REQUEST_ID"
        private const val EXTRA_SEQUENCE = "cl.iberfit.m26.extra.SEQUENCE"
        private val order = IBERFITWearCommandOrder()
        private val acceptedStops = IBERFITWearAcceptedStop()

        private const val EXTRA_SOURCE_NODE_ID = "cl.iberfit.m26.extra.SOURCE_NODE_ID"

        private const val INTERNAL_COMMAND_BROADCAST =
            "cl.iberfit.m26.wear.INTERNAL_WORKOUT_COMMAND"

        private const val NOTIFICATION_CHANNEL_ID =
            "iberfit_workout"

        private const val NOTIFICATION_ID =
            57601

        @Volatile
        private var running =
            false

        internal fun isLegacyServiceRunning(): Boolean = running
        internal fun isWorkoutRunning(): Boolean = running || !WearAutonomousMount.legacyAllowed()

        internal fun dispatch(context: Context, command: IBERFITWearCommand, sourceNodeId: String): Boolean {
            if (!command.valid() || !IBERFITWearPeerSession.validId(sourceNodeId)) return false
            if (!Connected360WearQaPhoneConsent(context).permits(sourceNodeId)) return false
            // Re-send evidence of an accepted stop without dispatching any command
            // or touching a newer workout. Never infer acceptance from a tombstone.
            if (acceptedStops.confirms(sourceNodeId, command)) {
                IBERFITWearDataLayerRuntime(context).sendReceipt(sourceNodeId, command, true)
                return true
            }
            if (!IBERFITLegacySportAdmission.allowsCommand(context,command.action)) return false
            if (!WearAutonomousMount.legacyAllowed()) return false
            fun Intent.attachCommand(): Intent = apply {
                putExtra(EXTRA_COMMAND_ACTION, command.action)
                putExtra(EXTRA_SOURCE_NODE_ID, sourceNodeId)
                putExtra(EXTRA_EXECUTION_ID, command.executionId)
                putExtra(EXTRA_REQUEST_ID, command.requestId)
                putExtra(EXTRA_SEQUENCE, command.sequence)
            }
            if (running) {
                val broadcast = Intent(INTERNAL_COMMAND_BROADCAST).setPackage(context.packageName).attachCommand()
                return runCatching {
                    context.sendBroadcast(broadcast, "${context.packageName}.permission.WORKOUT_INTERNAL")
                    true
                }.getOrDefault(false)
            }
            if (command.action != ACTION_START) {
                // Stop can overtake an asynchronously scheduled start. Fence it
                // even when the service is not yet running.
                if (command.action == ACTION_STOP) order.admit(sourceNodeId, command)
                return false
            }
            return runCatching {
                context.startForegroundService(Intent(context, IBERFITWearWorkoutService::class.java).attachCommand())
                true
            }.getOrDefault(false)
        }

        fun isSupportedAction(
            action: String
        ): Boolean =
            action in
                setOf(
                    ACTION_START,
                    ACTION_PAUSE,
                    ACTION_RESUME,
                    ACTION_STOP
                )
    }
}