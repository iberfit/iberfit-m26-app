package cl.iberfit.m26.phone

import android.content.Context
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import cl.iberfit.nativebridge.runtime.IBERFITWearDataLayerRuntime
import java.util.UUID
import java.util.concurrent.atomic.AtomicBoolean

/** Explicit DEBUG-selected peer only; not production account pairing. Each
 * segment has a fresh command execution and fence. No main-looper waits. */
internal class Connected360AuthenticatedWearPort(
    context: Context,
    private val peer: String,
    private val worker: Handler,
    private val sample: (Int, Long, Long) -> Unit,
    private val failed: () -> Unit,
) {
    private val app = context.applicationContext
    private val main = Handler(Looper.getMainLooper())
    private val preference = Connected360WearQaPreference(app)
    private val stopping = AtomicBoolean(false)
    private val fence = Connected360AuthenticatedPulseFence()
    private var session: Connected360AthleticQaWearSession? = null // main only
    fun healthy() = fence.accepts() && runCatching { preference.load() == peer }.getOrDefault(false)
    private fun allowed() = healthy()
    private fun failure() { worker.post { if (!stopping.get()) failed() } }
    fun start() {
        check(Looper.myLooper() == worker.looper && worker.looper != main.looper)
        check(main.post {
            if (!allowed()) { failure(); fence.complete(true); return@post }
            try {
                val transport = IBERFITWearDataLayerRuntime(app, onSample = { raw ->
                    val execution = raw.opt("executionId") as? String
                    val bpm = Connected360AthleticQaWearSample.bpm(raw.opt("provider") as? String,
                        raw.opt("quality") as? String, raw.opt("contactStatus") as? String,
                        raw.opt("deviceType") as? String, (raw.opt("heartRateBpm") as? Number)?.toDouble())
                    val recorded = (raw.opt("recordedAtEpochMs") as? Number)?.toLong()
                    val receipt = SystemClock.elapsedRealtime()
                    if (allowed() && execution != null && session?.permits(execution) == true && bpm != null && recorded != null) {
                        worker.post { if (fence.accepts()) sample(bpm, recorded, receipt) }
                    }
                }, requiredPeer = { preference.load()?.takeIf { it == peer } })
                val s = Connected360AthleticQaWearSession(Connected360WearQaCapture.gate,
                    ::allowed, { UUID.randomUUID().toString() },
                    { action, id, done -> transport.sendCommand(action,id,done) },
                    { state -> if (state == "unavailable" || state == "stop-unconfirmed") failure() },
                    { transport.stopListening() },
                    { confirmed -> fence.complete(confirmed) })
                session = s
                transport.startListening()
                s.resume()
            } catch (_: Exception) {
                failure()
                val s = session
                if (s == null) fence.complete(true) else if (!runCatching { s.close() }.isSuccess) fence.complete(false)
            }
        })
    }
    fun stop(): Boolean {
        check(Looper.myLooper() == worker.looper && worker.looper != main.looper)
        stopping.set(true)
        fence.retire() // queued samples denied before remote stop
        if (!main.post {
            val s = session
            if (s == null) fence.complete(true) else if (!runCatching { s.close() }.isSuccess) fence.complete(false)
        }) fence.complete(false)
        return fence.awaitStop(12_000L)
    }
}
