package cl.iberfit.m26.phone

/** Serialized, per-workout Wear control; never use a command ACK as a reading.
 * All calls and completions run on the Android main thread. The transport owns
 * exact peer/sequence correlation and bounded command deadlines. */
internal class Connected360AthleticQaWearSession(
    private val gate: Connected360WearQaCaptureGate,
    private val peerStillAllowed: () -> Boolean,
    private val executionId: () -> String,
    private val command: (String, String, (Boolean) -> Unit) -> Unit,
    private val state: (String) -> Unit,
    private val dispose: () -> Unit,
    private val onReleased: (Boolean) -> Unit = {}
) {
    private val token = Any()
    private var held = false
    private var closed = false
    private var fault = false
    private var desired = false
    private var execution: String? = null
    private var phase = "idle"
    private var stopAttempt = 0
    private var disposed = false

    fun resume() {
        if (closed || fault) return
        if (!peerStillAllowed()) { revoke(); return }
        desired = true
        if (execution != null) return
        if (!held) {
            if (!gate.claim(token)) { fault = true; state("unavailable"); disposeOnce(true); return }
            held = true
        }
        val id = executionId(); execution = id; phase = "starting"; state("connecting")
        send("start", id) { ok ->
            if (execution == id && phase == "starting") {
                if (ok && desired && !closed && peerStillAllowed()) { phase = "active"; state("waiting") }
                else { fault = true; desired = false; stop() }
            }
        }
    }
    fun permits(id: String): Boolean = !closed && !fault && desired && phase == "active" && execution == id && peerStillAllowed()
    fun pause() { desired = false; stop() }
    fun revoke() { fault = true; desired = false; stop() }
    fun close() { closed = true; desired = false; stop() }
    private fun send(action: String, id: String, done: (Boolean) -> Unit) {
        var completed = false
        fun once(ok: Boolean) { if (!completed) { completed = true; done(ok) } }
        try { command(action, id, ::once) } catch (_: Exception) { once(false) }
    }
    private fun stop() {
        val id = execution
        if (id == null) {
            if (closed || fault) { release(true); state(if (fault) "unavailable" else "off") }
            else state("paused")
            return
        }
        if (phase == "stopping") return
        phase = "stopping"; stopAttempt = 0; state("stopping")
        sendStop(id)
    }
    private fun sendStop(id: String) {
        stopAttempt++
        send("stop", id) { ok ->
            if (execution == id && phase == "stopping") {
                if (!ok && stopAttempt < 2) sendStop(id)
                else {
                    execution = null; phase = "idle"
                    if (!ok) { fault = true; desired = false; release(false); state("stop-unconfirmed") }
                    else if (closed || fault) { release(true); state(if (fault) "unavailable" else "off") }
                    else if (desired) resume()
                    else state("paused")
                }
            }
        }
    }
    private fun release(confirmed: Boolean) {
        if (held) { gate.release(token, confirmed); held = false }
        disposeOnce(confirmed)
    }
    private fun disposeOnce(confirmed: Boolean) {
        if (!disposed) { disposed = true; try { dispose() } finally { onReleased(confirmed) } }
    }
}

/** Source-specific validation before the existing epoch/segment/quality gate. */
internal object Connected360AthleticQaWearSample {
    fun bpm(provider: String?, quality: String?, contact: String?, device: String?, value: Double?): Int? {
        if (provider != "wear_os_health_services" || quality != "valid" || contact !in setOf("detected", "unknown", "unsupported") || device != "watch") return null
        return value?.takeIf { it.isFinite() && it in 25.0..240.0 }?.let { kotlin.math.round(it).toInt() }
    }
}
