package cl.iberfit.m26.wear.experience

import cl.iberfit.m26.phone.Connected360AthleticQaCore as Core
import cl.iberfit.m26.phone.Connected360AthleticQaCodec as Codec
import cl.iberfit.m26.phone.Connected360GpsQaCore as GPS
import cl.iberfit.m26.phone.Connected360AthleticQaPulse as Pulse
import cl.iberfit.nativebridge.wear.IBERFITWearCaptureLease
import java.util.UUID

/** DEBUG-only composition candidate. Reuses byte-identical canonical core.
 * Admission MUST represent a signed, watch-exclusive server reservation for
 * this exact activity; a remembered peer, ordinary identity proof or local
 * boolean is insufficient in the real host. No issuer/host mounted here.
 * All calls serialized by the native host; sensor callbacks carry exact epoch. */
internal class WearAutonomousWorkout(private val scope:WearPhoneCommandGate.Scope,
    private val store:WearAutonomousStore,private val lease:IBERFITWearCaptureLease,
    private val sensors:Sensors,private val elapsed:()->Long,private val wall:()->Long,
    private val current:()->Boolean) {
    data class Assignment(val scope:WearPhoneCommandGate.Scope,val id:String,val sport:Core.Sport,val untilElapsed:Long) {
        init { require(UUID.fromString(id).toString()==id&&untilElapsed>0) }
    }
    interface Admission { fun consume(assignment:Assignment):Boolean;fun active(assignment:Assignment):Boolean }
    interface Sensors {
        /** Submit asynchronously. ACTIVE callback, not submission, starts time. */
        fun start(epoch:Any,sport:Core.Sport)
        /** Must cancel pending start as well, and confirm no sensor can later start.
         * Failure/uncertainty MUST NOT report stopped=true. */
        fun stop(epoch:Any)
    }
    enum class State { READY, STARTING, RUNNING, STOPPING, PAUSED, FINISHED, RECOVERY_REQUIRED }
    private enum class Target { PAUSED, FINISHED, RECOVERY }
    init { require(store.owns(scope)) }
    private val owner=Any()
    private var state=State.READY
    private var assignment:Assignment?=null
    private var admission:Admission?=null
    private var journal:Codec.Journal?=null
    private var core:Core?=null
    private var epoch:Any?=null
    private var target=Target.RECOVERY
    private var last=0L
    private var checkpointAt=0L
    private var stopAt=0L
    private var stoppedRecord:Core.Record?=null
    private fun live(now:Long):Boolean=runCatching{
        val a=assignment?:return false
        now>=last&&now<a.untilElapsed&&current()&&admission?.active(a)==true&&lease.owns(owner)
    }.getOrDefault(false)
    private fun verify():Boolean {
        if(state !in setOf(State.STARTING,State.RUNNING,State.STOPPING,State.PAUSED))return false
        val now=elapsed();if(!live(now)){recover();return false};last=now;return true
    }
    private fun persist(record:Core.Record){
        check(live(elapsed()));journal=store.checkpoint(checkNotNull(journal),record);check(live(elapsed()))
    }
    private fun recover(){
        if(state==State.FINISHED||state==State.RECOVERY_REQUIRED)return
        val wasStopping=state==State.STOPPING
        state=State.RECOVERY_REQUIRED;target=Target.RECOVERY;core=null;stoppedRecord=null
        val token=epoch
        if(token!=null){if(!wasStopping)runCatching{sensors.stop(token)}} else lease.release(owner)
        // Keep the lease if stop was not confirmed, including a partially started sensor.
    }
    private inline fun <T> guarded(block:()->T):T { try{return block()}catch(e:Exception){recover();throw e} }
    @Synchronized fun state():State {verify();return state}
    @Synchronized fun start(a:Assignment,permit:Admission,foregroundGesture:()->Boolean):Boolean {
        if(state!=State.READY||a.scope!=scope||!current()||!foregroundGesture()||elapsed() !in 0 until a.untilElapsed||!lease.acquire(owner))return false
        assignment=a;admission=permit;last=elapsed()
        return guarded {
            val existing=store.snapshot();journal=existing
            check(existing.current==null&&existing.history.size<Codec.MAX_HISTORY&&existing.history.none{it.id==a.id}){"WX_AUTO_RECOVERY_OR_CAPACITY"}
            check(foregroundGesture()&&current()&&permit.consume(a)&&live(elapsed())){"WX_AUTO_ADMISSION"}
            val now=elapsed();val initial=Core.start(a.id,a.sport,now,wall()).pause(now)
            // Durable reservation before sensor submission, zero active time until confirmed.
            persist(initial);core=Core.recover(initial);startSensors();true
        }
    }
    private fun startSensors(){
        val token=Any();epoch=token;state=State.STARTING;checkpointAt=elapsed()
        sensors.start(token,checkNotNull(assignment).sport)
    }
    @Synchronized fun started(token:Any):Boolean {
        if(epoch!==token||state!=State.STARTING||!verify())return false
        return guarded {val now=elapsed();val c=checkNotNull(core);persist(c.resume(now));checkpointAt=now;state=State.RUNNING;true}
    }
    @Synchronized fun fix(token:Any,fix:GPS.Fix,interactive:Boolean?):Boolean {
        if(epoch!==token||state!=State.RUNNING||!verify())return false
        return guarded{checkNotNull(core).accept(fix,elapsed(),interactive)}
    }
    @Synchronized fun pulse(token:Any,bpm:Int,recordedEpoch:Long,receiptElapsed:Long):Boolean {
        if(epoch!==token||state!=State.RUNNING||!verify())return false
        return guarded{checkNotNull(core).acceptPulse(bpm,recordedEpoch,wall(),receiptElapsed,elapsed(),Pulse.Source.WEAR_OS)}
    }
    @Synchronized fun gap(token:Any):Boolean {
        if(epoch!==token||state!=State.RUNNING||!verify())return false
        return guarded{checkNotNull(core).gap(elapsed());true}
    }
    @Synchronized fun tick():Boolean {
        if(!verify())return false
        val now=elapsed()
        if(state==State.STARTING&&now-checkpointAt>=15_000||state==State.STOPPING&&now-stopAt>=15_000){recover();return false}
        if(state==State.RUNNING)return guarded{
            val c=checkNotNull(core)
            if(now-checkpointAt>=5_000){val r=c.snapshot(now);persist(r);checkpointAt=now;if(r.activeMs>=Core.MAX_MS){recover();return@guarded false}}
            true
        }
        return true
    }
    @Synchronized fun liveRecord():Core.Record? {
        if(state !in setOf(State.RUNNING,State.PAUSED)||!verify())return null
        return guarded{checkNotNull(core).snapshot(elapsed())}
    }
    private fun requestStop(next:Target):Boolean {
        if(state!=State.RUNNING||!verify())return false
        return guarded {
            stopAt=elapsed();stoppedRecord=checkNotNull(core).pause(stopAt);target=next;state=State.STOPPING
            sensors.stop(checkNotNull(epoch));true
        }
    }
    @Synchronized fun pause()=requestStop(Target.PAUSED)
    @Synchronized fun resume():Boolean {
        if(state!=State.PAUSED||!verify())return false
        return guarded{startSensors();true}
    }
    @Synchronized fun finish():Boolean {
        if(state==State.RUNNING)return requestStop(Target.FINISHED)
        if(state!=State.PAUSED||!verify()||epoch!=null)return false
        return guarded {finishStopped();true}
    }
    private fun finishStopped(){
        val r=checkNotNull(core).finish(elapsed(),endedEpochMs=wall());persist(r)
        state=State.FINISHED;core=null;lease.release(owner)
    }
    @Synchronized fun stopped(token:Any,confirmed:Boolean):Boolean {
        if(epoch!==token||state !in setOf(State.STOPPING,State.RECOVERY_REQUIRED))return false
        if(!confirmed){recover();return false}
        epoch=null
        if(state==State.RECOVERY_REQUIRED||!verify()){lease.release(owner);return false}
        return guarded{
            when(target){
                Target.PAUSED->{persist(checkNotNull(stoppedRecord));state=State.PAUSED;stoppedRecord=null;true}
                Target.FINISHED->{finishStopped();stoppedRecord=null;true}
                Target.RECOVERY->{recover();false}
            }
        }
    }
    /** Stops immediately even if auth is gone; never fabricates a final record. */
    @Synchronized fun revoke(){if(state!=State.READY)recover()}
}
