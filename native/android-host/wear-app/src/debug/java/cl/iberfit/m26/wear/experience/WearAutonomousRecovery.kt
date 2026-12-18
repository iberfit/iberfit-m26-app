package cl.iberfit.m26.wear.experience

import cl.iberfit.m26.phone.Connected360AthleticQaCore as Core
import cl.iberfit.nativebridge.wear.IBERFITWearCaptureLease

/** Reopen an unfinished record only under fresh account authority AND positive
 * native proof that no exercise is active or in flight. Never extrapolate a
 * monotonic clock across process death. No automatic restart, completion or
 * deletion. The durable interrupted record requires explicit reconciliation. */
internal class WearAutonomousRecovery(private val scope:WearPhoneCommandGate.Scope,
    private val store:WearAutonomousStore,private val lease:IBERFITWearCaptureLease,
    private val current:()->Boolean,private val confirmedIdle:()->Boolean) {
    init{require(store.owns(scope))}
    fun reconcile():Core.Record? {
        val owner=Any();check(current()&&lease.acquire(owner)){"WX_AUTO_RECOVERY_BUSY"}
        try {
            check(current()&&confirmedIdle()){ "WX_AUTO_SENSOR_STATE_UNCERTAIN" }
            val old=store.snapshot();val record=old.current?:return null
            check(current()&&confirmedIdle())
            if(record.state==Core.State.INTERRUPTED)return record
            val next=record.copy(state=Core.State.INTERRUPTED,partial=true)
            val result=store.checkpoint(old,next).current
            check(current()&&confirmedIdle());return result
        }finally{lease.release(owner)} // recovery never submits sensor commands
    }
}
