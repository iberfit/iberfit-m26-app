package cl.iberfit.m26.phone

/** Capture-only worker component. No Android callbacks, history access, network
 * or process-death resumption. The service must stop sensors on terminal status
 * and call checkpoint on a bounded cadence. Never expose this via a WebView.
 * A new grant is required for each workout; an expired grant cannot finalize
 * the spool and the last confirmed checkpoint remains available for recovery. */
internal class Connected360OfflineWorkoutController(
    private val grant: Connected360OfflineCaptureAuthorization.Grant,
    private val spool: Connected360OfflineCaptureSpool,
    private val elapsedMs: () -> Long,
    private val wallMs: () -> Long,
) {
    enum class Status { READY, RUNNING, PAUSED, FINISHED, RECOVERY_REQUIRED }
    private var phase = Status.READY
    private var core: Connected360AthleticQaCore? = null
    init { check(grant.active() && spool.usesGrant(grant)) }
    private fun stop() { grant.retire(); core=null; phase=Status.RECOVERY_REQUIRED }
    @Synchronized fun status(): Status {
        if (phase != Status.FINISHED && phase != Status.RECOVERY_REQUIRED && !grant.active()) stop()
        return phase
    }
    private fun expect(vararg allowed:Status) { check(status() in allowed) { "CL360_OFFLINE_TRANSITION" } }
    private fun <T> guarded(action:()->T):T {
        try {
            check(grant.active())
            val result=action()
            check(grant.active()) { "CL360_OFFLINE_AUTHORITY_CHANGED" }
            return result
        } catch(e:Exception) { stop(); throw e }
    }
    private fun save(record:Connected360AthleticQaCore.Record):Connected360AthleticQaCore.Record {
        spool.checkpoint(record)
        return record
    }
    @Synchronized fun start(sport:Connected360AthleticQaCore.Sport):Connected360AthleticQaCore.Record {
        expect(Status.READY)
        return guarded {
            val now=elapsedMs()
            val c=Connected360AthleticQaCore.start(grant.workoutId,sport,now,wallMs())
            val record=save(c.snapshot(now));core=c;phase=Status.RUNNING;record
        }
    }
    @Synchronized fun accept(fix:Connected360GpsQaCore.Fix,interactive:Boolean?):Boolean {
        if(status()!=Status.RUNNING)return false
        return guarded { checkNotNull(core).accept(fix,elapsedMs(),interactive) }
    }
    @Synchronized fun acceptPulse(bpm:Int,epoch:Long,receipt:Long,source:Connected360AthleticQaPulse.Source):Boolean {
        if(status()!=Status.RUNNING)return false
        return guarded { checkNotNull(core).acceptPulse(bpm,epoch,wallMs(),receipt,elapsedMs(),source) }
    }
    @Synchronized fun checkpoint():Connected360AthleticQaCore.Record {
        expect(Status.RUNNING,Status.PAUSED)
        return guarded { save(checkNotNull(core).snapshot(elapsedMs())) }
    }
    @Synchronized fun gap():Connected360AthleticQaCore.Record {
        expect(Status.RUNNING)
        return guarded { val c=checkNotNull(core);val now=elapsedMs();c.gap(now);c.invalidatePulse();save(c.snapshot(now)) }
    }
    @Synchronized fun pause():Connected360AthleticQaCore.Record {
        expect(Status.RUNNING)
        return guarded { val r=save(checkNotNull(core).pause(elapsedMs()));phase=Status.PAUSED;r }
    }
    @Synchronized fun resume():Connected360AthleticQaCore.Record {
        expect(Status.PAUSED)
        return guarded { val r=save(checkNotNull(core).resume(elapsedMs()));phase=Status.RUNNING;r }
    }
    @Synchronized fun finish():Connected360AthleticQaCore.Record {
        expect(Status.RUNNING,Status.PAUSED)
        val r=guarded { save(checkNotNull(core).finish(elapsedMs(),endedEpochMs=wallMs())) }
        // No caller can use the old capture capability for another activity.
        grant.retire();core=null;phase=Status.FINISHED
        return r
    }
    /** Invalidate before waiting for any in-flight disk operation. */
    fun retire() { grant.retire();synchronized(this){if(phase!=Status.FINISHED)stop()} }
}
