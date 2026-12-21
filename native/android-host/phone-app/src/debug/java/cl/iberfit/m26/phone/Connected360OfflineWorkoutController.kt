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
    private var pulseAge: Pair<Long,Long>? = null
    private fun stop() { grant.retire(); core=null; pulseAge=null; phase=Status.RECOVERY_REQUIRED }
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
    private fun save(record:Connected360AthleticQaCore.Record, evidence:WearNativeSpoolStorage.Evidence?=null):Connected360AthleticQaCore.Record {
        spool.checkpoint(record,evidence)
        return record
    }
    internal fun ownsWorkout(scope:cl.iberfit.m26.wear.experience.WearPhoneCommandGate.Scope,id:String):Boolean =
        grant.workoutId==id && grant.scope.projectRef==scope.project && grant.scope.ownerId==scope.account && grant.scope.clientId==scope.client
    @Synchronized fun start(sport:Connected360AthleticQaCore.Sport):Connected360AthleticQaCore.Record {
        expect(Status.READY)
        // Mandatory for local gesture AND delegated watch start. This precedes
        // canonical checkpoint and sensor registration; never accept legacy alone.
        check(grant.beginExclusive(cl.iberfit.m26.wear.experience.WearPhoneCommandGate.Sport.valueOf(sport.name))) { "WX_PHONE_EXCLUSIVE_REQUIRED" }
        return guarded {
            val now=elapsedMs()
            val c=Connected360AthleticQaCore.start(grant.workoutId,sport,now,wallMs())
            val record=save(c.snapshot(now));core=c;pulseAge=null;phase=Status.RUNNING;record
        }
    }
    @Synchronized fun accept(fix:Connected360GpsQaCore.Fix,interactive:Boolean?):Boolean {
        if(status()!=Status.RUNNING)return false
        return guarded { checkNotNull(core).accept(fix,elapsedMs(),interactive) }
    }
    @Synchronized fun acceptPulse(bpm:Int,epoch:Long,receipt:Long,source:Connected360AthleticQaPulse.Source):Boolean {
        if(status()!=Status.RUNNING)return false
        return guarded {
            val n=elapsedMs(); val w=wallMs()
            val accepted=checkNotNull(core).acceptPulse(bpm,epoch,w,receipt,n,source)
            if(accepted) pulseAge=n to maxOf(n-receipt,w-epoch)
            accepted
        }
    }
    internal data class Live(val record:Connected360AthleticQaCore.Record,val bpm:Int?,val ageMs:Long?)
    /** Read-only in-memory projection. No write, no fabricated zero distance, no restored live pulse. */
    @Synchronized fun liveMetrics():Live? {
        if(status() !in setOf(Status.RUNNING,Status.PAUSED))return null
        return guarded {
            val n=elapsedMs();val c=checkNotNull(core);val record=c.snapshot(n)
            val age=pulseAge?.let{(at,age)->if(n>=at && age in 0..10_000 && n-at<=10_000-age)age+n-at else null}
            val bpm=if(phase==Status.RUNNING&&age!=null)c.livePulse(n)else null
            Live(record,bpm,if(bpm!=null)age else null)
        }
    }
    @Synchronized fun checkpoint():Connected360AthleticQaCore.Record {
        expect(Status.RUNNING,Status.PAUSED)
        return guarded { save(checkNotNull(core).snapshot(elapsedMs())) }
    }
    @Synchronized fun gap():Connected360AthleticQaCore.Record {
        expect(Status.RUNNING)
        return guarded { val c=checkNotNull(core);val now=elapsedMs();c.gap(now);c.invalidatePulse();pulseAge=null;save(c.snapshot(now)) }
    }
    @Synchronized fun pause(evidence:WearNativeSpoolStorage.Evidence?=null):Connected360AthleticQaCore.Record {
        expect(Status.RUNNING)
        return guarded { val r=save(checkNotNull(core).pause(elapsedMs()),evidence);pulseAge=null;phase=Status.PAUSED;r }
    }
    @Synchronized fun resume(evidence:WearNativeSpoolStorage.Evidence?=null):Connected360AthleticQaCore.Record {
        expect(Status.PAUSED)
        return guarded { val r=save(checkNotNull(core).resume(elapsedMs()),evidence);pulseAge=null;phase=Status.RUNNING;r }
    }
    @Synchronized fun finish(evidence:WearNativeSpoolStorage.Evidence?=null):Connected360AthleticQaCore.Record {
        expect(Status.RUNNING,Status.PAUSED)
        val r=guarded { save(checkNotNull(core).finish(elapsedMs(),endedEpochMs=wallMs()),evidence) }
        // No caller can use the old capture capability for another activity.
        grant.retire();core=null;pulseAge=null;phase=Status.FINISHED
        return r
    }
    /** Invalidate before waiting for any in-flight disk operation. */
    fun retire() { grant.retire();synchronized(this){if(phase!=Status.FINISHED)stop()} }
}
