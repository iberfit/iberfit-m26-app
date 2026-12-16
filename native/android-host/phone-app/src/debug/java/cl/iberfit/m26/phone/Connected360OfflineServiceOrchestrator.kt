package cl.iberfit.m26.phone

/** Process-local reservation shared by offline workers. A failed sensor stop
 * poisons the lane until process restart; no optimistic release. The Android
 * host must additionally arbitrate against the existing GPS/BLE QA services. */
internal class Connected360OfflineServiceLane {
    private var owner: Any? = null
    private var uncertain = false
    @Synchronized fun claim(token: Any): Boolean {
        if (owner != null || uncertain) return false
        owner = token; return true
    }
    @Synchronized fun release(token: Any, stopped: Boolean) {
        check(owner === token)
        if (!stopped) uncertain = true
        owner = null
    }
    companion object { val process = Connected360OfflineServiceLane() }
}

/** DEBUG-only lifecycle coordinator. All host commands and callbacks must be
 * dispatched on one serialized worker, never the Android main thread. Sensor
 * ports must enqueue callbacks (never wait for them or reenter this coordinator)
 * and stop must positively confirm deregistration. The host must tick at most
 * once per second while running or paused; OS scheduling is not guaranteed.
 * No permissions, automatic restart, network or history access are added. */
internal class Connected360OfflineServiceOrchestrator(
    private val controller: Connected360OfflineWorkoutController,
    private val sensors: Sensors,
    private val elapsedMs: () -> Long,
    private val lane: Connected360OfflineServiceLane = Connected360OfflineServiceLane.process,
) {
    interface Sensors {
        fun start(epoch: Any)
        fun stop(): Boolean
    }
    enum class State { READY, RUNNING, PAUSED, FINISHED, RECOVERY_REQUIRED }
    private val token = Any()
    private var claimed = false
    private var state = State.READY
    private var epoch: Any? = null
    private var lastCheckpoint = 0L
    private var lastObserved = 0L
    private var possiblyRegistered = false
    private fun stopSensors(): Boolean {
        epoch = null // fence queued callbacks before invoking the adapter
        if (!possiblyRegistered) return true
        val stopped = runCatching { sensors.stop() }.getOrDefault(false)
        if (stopped) possiblyRegistered = false
        return stopped
    }
    private fun release(stopped: Boolean) {
        if (claimed) { lane.release(token, stopped); claimed = false }
    }
    private fun recover() {
        state = State.RECOVERY_REQUIRED
        controller.retire()
        release(stopSensors())
    }
    private fun verify(): Boolean {
        if (state != State.RUNNING && state != State.PAUSED) return false
        val now = elapsedMs()
        if (now < lastObserved || controller.status() == Connected360OfflineWorkoutController.Status.RECOVERY_REQUIRED) {
            recover(); return false
        }
        lastObserved = now
        return true
    }
    private fun <T> operation(block: () -> T): T {
        try { return block() } catch (e: Exception) { recover(); throw e }
    }
    private fun activateSensors() {
        val next = Any()
        possiblyRegistered = true // compensate partial registration on throw
        sensors.start(next)
        check(verify()) { "CL360_SERVICE_AUTHORITY_LOST" }
        epoch = next
    }
    @Synchronized fun status(): State { verify(); return state }
    @Synchronized fun start(sport: Connected360AthleticQaCore.Sport): Boolean {
        if (state != State.READY || !lane.claim(token)) return false
        claimed = true
        return operation {
            controller.start(sport) // durable checkpoint before sensors
            lastObserved = elapsedMs(); lastCheckpoint = lastObserved
            state = State.RUNNING
            activateSensors(); true
        }
    }
    @Synchronized fun tick(): Boolean {
        if (!verify()) return false
        // Pause already committed an immutable checkpoint. Keep checking authority
        // but avoid disk reads and crypto work while no sensor can change it.
        if (state == State.PAUSED || elapsedMs() - lastCheckpoint < 5_000L) return true
        return operation {
            controller.checkpoint()
            lastCheckpoint = elapsedMs()
            verify()
        }
    }
    @Synchronized fun fix(from: Any, fix: Connected360GpsQaCore.Fix, interactive: Boolean?): Boolean {
        if (!verify() || state != State.RUNNING || epoch !== from) return false
        return operation { controller.accept(fix, interactive) }
    }
    @Synchronized fun pulse(from: Any, bpm: Int, recorded: Long, receipt: Long, source: Connected360AthleticQaPulse.Source): Boolean {
        if (!verify() || state != State.RUNNING || epoch !== from) return false
        return operation { controller.acceptPulse(bpm, recorded, receipt, source) }
    }
    @Synchronized fun gap(from: Any): Boolean {
        if (!verify() || state != State.RUNNING || epoch !== from) return false
        return operation { controller.gap(); lastCheckpoint = elapsedMs(); true }
    }
    @Synchronized fun pause(): Boolean {
        if (!verify() || state != State.RUNNING) return false
        return operation {
            check(stopSensors()) { "CL360_SERVICE_STOP_UNCERTAIN" }
            controller.pause(); state = State.PAUSED; lastCheckpoint = elapsedMs(); true
        }
    }
    @Synchronized fun resume(): Boolean {
        if (!verify() || state != State.PAUSED) return false
        return operation {
            controller.resume(); state = State.RUNNING; lastCheckpoint = elapsedMs()
            activateSensors(); true
        }
    }
    @Synchronized fun finish(): Connected360AthleticQaCore.Record? {
        if (!verify()) return null
        return operation {
            check(stopSensors()) { "CL360_SERVICE_STOP_UNCERTAIN" }
            val result = controller.finish()
            state = State.FINISHED; release(true); result
        }
    }
    /** Host must invoke on logout/account switch/service destruction. Invalidate
     * the capture capability before waiting for the serialized sensor shutdown. */
    fun revoke() {
        controller.retire()
        synchronized(this) { if (state != State.FINISHED && state != State.RECOVERY_REQUIRED) recover() }
    }
}
