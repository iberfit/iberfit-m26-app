package cl.iberfit.m26.wear.experience

import cl.iberfit.m26.phone.Connected360AthleticQaCore as Core
import cl.iberfit.m26.phone.Connected360GpsQaCore as GPS
import cl.iberfit.nativebridge.wear.IBERFITWearCaptureLease
import java.util.UUID

/** One service-owned serialized lane, NOT an Activity lifetime. No Android/network
 * call is implied by a frame. The native owner must marshal driver completions to
 * this lane, supply fresh scoped authority and keep the shared process lease. */
internal class WearAutonomousHost(
    private val scope:WearPhoneCommandGate.Scope, private val session:String, private val device:String,
    private val journal:WearAutonomousStore, private val outbox:WearAutonomousOutbox,
    private val replay:WearExclusiveCapture.ReplayFence, private val lease:IBERFITWearCaptureLease,
    private val issuer:WearExclusiveCapture.Verifier, private val deviceVerifier:WearAutonomousTransfer.Verifier,
    private val receiptVerifier:WearAutonomousTransfer.Verifier, private val driver:WearAutonomousSensorPort.Driver,
    private val authority:()->Boolean, private val readiness:()->Readiness,
    private val elapsed:()->Long, private val wall:()->Long,
    private val idleProof:()->Boolean, private val priorRetired:(WearExclusiveCapture.Claims)->Boolean,
    private val sign:(String)->WearAutonomousTransfer.Signed
) {
    data class Readiness(val pulse:Boolean,val fineLocation:Boolean,val gpsEnabled:Boolean,val foregroundService:Boolean,val online:Boolean){
        fun capture()=pulse&&fineLocation&&gpsEnabled&&foregroundService
    }
    enum class Stage { LOCKED, READY, PERMISSIONS, SERVICE, OFFLINE, AUTHORIZING, STARTING, RUNNING, PAUSING, PAUSED, RESUMING, FINISHING, SAVED, SYNC_PENDING, SYNCED, RECOVERY, RECOVERED }
    enum class Action { START, PAUSE, RESUME, FINISH, SYNC, OPEN_PHONE, PERMISSIONS, RECOVER, RECOVER_BOUND }
    data class Frame(val token:Long,val stage:Stage,val actions:Set<Action>,val sport:Core.Sport?,val activeMs:Long?,val meters:Double?,val bpm:Int?,val meanBpm:Double?,val partial:Boolean,val recoveryKind:WearBoundRecovery.Kind?=null)
    private val lane=Thread.currentThread()
    private fun lane()=check(Thread.currentThread()===lane){"WX_HOST_LANE"}
    private var visible=false;private var closed=false;private var fault=false;private var token=0L
    private var request:WearExclusiveCapture.Challenge?=null;private var requestedAt=0L;private var requestedToken=0L
    private var grant:WearExclusiveCapture.Grant?=null
    private var stopAction:Action?=null;private var resume=false;private var pulse:Pair<Int,Long>?=null
    private var finalRecord:Core.Record?=null;private var synced=false;private var lastSync:WearAutonomousSync.Result?=null
    private var storageReady=false;private var slotPresent=false;private var boundRecoverable=false;private var boundKind:WearBoundRecovery.Kind?=null;private var boundAck=false;private var recovered=false;private var pendingIntent:WearAutonomousOutbox.Intent?=null
    private fun current()=!closed&&runCatching(authority).getOrDefault(false)
    private fun ready()=runCatching(readiness).getOrElse{Readiness(false,false,false,false,false)}
    private fun captureAllowed()=current()&&ready().capture()&&(driver !is WearSensorLaneBridge||driver.healthy())
    private val sync=WearAutonomousSync(scope,device,journal,outbox,replay,lease,issuer,deviceVerifier,receiptVerifier,::current,elapsed)
    private val sensor:WearAutonomousSensorPort=WearAutonomousSensorPort(driver,object:WearAutonomousSensorPort.Sink{
        override fun started(epoch:Any):Boolean {lane();return safe(false){workout.started(epoch).also{if(it){resume=false;pulse=null;token++}}}}
        override fun stopped(epoch:Any,confirmed:Boolean):Boolean {lane();return safe(false){pulse=null;workout.stopped(epoch,confirmed).also{stopAction=null;token++;if(workout.state()==WearAutonomousWorkout.State.FINISHED)refreshFinished() else if(workout.state()==WearAutonomousWorkout.State.RECOVERY_REQUIRED)inspect()}}}
        override fun interrupted(epoch:Any){lane();pulse=null;safe(Unit){workout.revoke()};token++}
        override fun pulse(epoch:Any,bpm:Int,recordedEpoch:Long,receiptElapsed:Long){lane();safe(Unit){if(workout.pulse(epoch,bpm,recordedEpoch,receiptElapsed))pulse=bpm to receiptElapsed}}
        override fun fix(epoch:Any,fix:GPS.Fix,interactive:Boolean?){lane();safe(Unit){workout.fix(epoch,fix,interactive)}}
        override fun gap(epoch:Any){lane();safe(Unit){workout.gap(epoch)}}
    },::captureAllowed,elapsed,wall)
    private fun newWorkout():WearAutonomousWorkout=WearAutonomousWorkout(scope,journal,lease,sensor,elapsed,wall,::captureAllowed)
    private var workout:WearAutonomousWorkout=newWorkout()
    private fun <T> safe(fallback:T,block:()->T):T=try{block()}catch(_:Exception){fault=true;pulse=null;token++;runCatching{workout.revoke()};fallback}
    private fun inspect(){
        val state=outbox.state();val s=state.slot;val j=journal.snapshot();storageReady=true;slotPresent=s!=null;pendingIntent=state.intent;boundRecoverable=false;boundKind=null;boundAck=false
        if(s==null){if(j.current!=null||j.history.isNotEmpty())fault=true;return}
        val claims=WearAutonomousTransfer.claims(s.grant,issuer);val r=claims.request
        if(j.current!=null&&j.current.id!=r.activity||j.history.any{it.id!=r.activity}){fault=true;return}
        finalRecord=j.history.singleOrNull()?:s.payload?.recordValue()
        if(s.payload==null&&s.ack==null&&replay is WearBoundRecovery.Fence){
            boundKind=runCatching{
                if(s.recovery!=null){
                    s.recovery.validate(issuer,deviceVerifier)
                    require(j==s.recovery.journalValue()||s.recoveryAck!=null&&j==cl.iberfit.m26.phone.Connected360AthleticQaCodec.Journal())
                    s.recovery.kind
                }else WearBoundRecovery.requireMatches(j,claims)
            }.getOrNull()
            boundRecoverable=boundKind!=null
        }
        boundAck=s.recoveryAck!=null
    }
    /** Initial open / explicit reconciliation only. Never provisions missing stores. */
    fun open(){lane();if(current())safe(Unit){inspect()};token++}
    fun foreground(value:Boolean){lane();if(visible!=value){visible=value;token++;pulse=null}}
    /** Call on a service watchdog, including screen-off. No implicit sensor start. */
    fun tick(){lane();if(!captureAllowed()){pulse=null;safe(Unit){workout.revoke()}}
        else safe(Unit){workout.tick()}
        if(safe(WearAutonomousWorkout.State.RECOVERY_REQUIRED){workout.state()}==WearAutonomousWorkout.State.RECOVERY_REQUIRED)safe(Unit){sensor.reconcileStopped(false)}
        if(request!=null&&elapsed()-requestedAt>=WearExclusiveCapture.CHALLENGE_TTL){request=null;fault=true;token++}
    }
    private fun refreshFinished(){inspect();if(finalRecord==null)fault=true}
    private fun state():Stage {
        if(!current())return Stage.LOCKED
        val w=workout.state()
        when(w){
            WearAutonomousWorkout.State.STARTING->return if(resume)Stage.RESUMING else Stage.STARTING
            WearAutonomousWorkout.State.RUNNING->return Stage.RUNNING
            WearAutonomousWorkout.State.STOPPING->return if(stopAction==Action.PAUSE)Stage.PAUSING else Stage.FINISHING
            WearAutonomousWorkout.State.PAUSED->return Stage.PAUSED
            WearAutonomousWorkout.State.RECOVERY_REQUIRED->return Stage.RECOVERY
            else->{}
        }
        if(fault||!storageReady||(driver is WearSensorLaneBridge&&!driver.healthy()))return Stage.RECOVERY
        if(request!=null)return Stage.AUTHORIZING
        if(synced)return Stage.SYNCED
        if(recovered)return Stage.RECOVERED
        if(boundRecoverable)return Stage.RECOVERY
        if(finalRecord!=null)return if(lastSync==null)Stage.SAVED else Stage.SYNC_PENDING
        if(slotPresent||pendingIntent!=null)return Stage.RECOVERY
        val r=ready();return when{!r.pulse||!r.fineLocation||!r.gpsEnabled->Stage.PERMISSIONS;!r.foregroundService->Stage.SERVICE;!r.online->Stage.OFFLINE;else->Stage.READY}
    }
    private fun actions(s:Stage):Set<Action> = if(!visible)emptySet() else when(s){
        Stage.READY->setOf(Action.START)
        Stage.SYNCED,Stage.RECOVERED->if(captureAllowed()&&ready().online)setOf(Action.START) else if(!ready().pulse||!ready().fineLocation||!ready().gpsEnabled)setOf(Action.PERMISSIONS) else setOf(Action.OPEN_PHONE)
        Stage.RUNNING->setOf(Action.PAUSE,Action.FINISH)
        Stage.PAUSED->setOf(Action.RESUME,Action.FINISH)
        Stage.SAVED,Stage.SYNC_PENDING->setOf(Action.SYNC,Action.OPEN_PHONE)
        Stage.PERMISSIONS->setOf(Action.PERMISSIONS)
        Stage.RECOVERY->when{
            pendingIntent!=null&&!slotPresent&&ready().online->setOf(Action.RECOVER,Action.OPEN_PHONE)
            boundRecoverable&&(ready().online||boundAck)->setOf(Action.RECOVER_BOUND,Action.OPEN_PHONE)
            else->setOf(Action.OPEN_PHONE)
        }
        Stage.LOCKED,Stage.SERVICE,Stage.OFFLINE->setOf(Action.OPEN_PHONE)
        else->emptySet()
    }
    fun frame():Frame {lane();return safe(Frame(token,Stage.RECOVERY,if(visible)setOf(Action.OPEN_PHONE)else emptySet(),null,null,null,null,null,false)){
        val s=state();val r=if(current()&&visible){if(s in setOf(Stage.RUNNING,Stage.PAUSED))workout.liveRecord() else if(s in setOf(Stage.SAVED,Stage.SYNC_PENDING,Stage.SYNCED))finalRecord else null}else null
        val p=pulse?.takeIf{s==Stage.RUNNING&&r!=null&&elapsed()-it.second in 0..10_000}?.first
        if(!current())return@safe Frame(token,Stage.LOCKED,actions(Stage.LOCKED),null,null,null,null,null,false)
        Frame(token,s,actions(s),r?.sport,r?.activeMs,r?.meters?.takeIf{r.fixes>=2},p,r?.pulse?.average?.takeIf{s in setOf(Stage.SAVED,Stage.SYNC_PENDING,Stage.SYNCED)},r?.partial?:false,if(s==Stage.RECOVERY&&visible)boundKind else null)
    }}
    /** Caller sends exact request once, off the UI thread, with finite timeout.
     * No response or malformed response is ambiguous, never a free reservation. */
    fun begin(rendered:Long,sport:Core.Sport):WearExclusiveCapture.Request? {lane();return safe(null){
        val f=frame();if(rendered!=f.token||Action.START !in f.actions)return@safe null
        inspect();if(fault||slotPresent||pendingIntent!=null||!captureAllowed()||!ready().online)return@safe null
        finalRecord=null;synced=false;recovered=false;lastSync=null;workout=newWorkout();token++
        val c=WearExclusiveCapture.Challenge(scope,session,device,WearExclusiveCapture.Side.WATCH,UUID.randomUUID().toString(),WearPhoneCommandGate.Sport.valueOf(sport.name),elapsed,::current)
        outbox.stage(c.request);pendingIntent=WearAutonomousOutbox.Intent(c.request)
        request=c;requestedAt=elapsed();requestedToken=token;c.request
    }}
    fun authorized(expected:WearExclusiveCapture.Request,envelope:WearExclusiveCapture.Envelope?,gestureCurrent:()->Boolean={true}):Boolean {lane();return safe(false){
        val c=request?:return@safe false;if(c.request!=expected)return@safe false
        request=null
        if(envelope==null||!current()){fault=true;token++;return@safe false}
        val g=c.accept(envelope,issuer,replay);grant=g
        sync.bindBeforeStart(envelope,g);slotPresent=true;pendingIntent=null;boundRecoverable=replay is WearBoundRecovery.Fence;boundKind=if(boundRecoverable)WearBoundRecovery.Kind.NO_CHECKPOINT else null
        val gesture=visible&&token==requestedToken&&captureAllowed()&&runCatching(gestureCurrent).getOrDefault(false)
        token++
        if(!gesture){g.retire();fault=true;return@safe false}
        val started=sync.start(envelope,g,workout){visible&&captureAllowed()&&runCatching(gestureCurrent).getOrDefault(false)}
        if(!started){g.retire();fault=true}else{boundKind=WearBoundRecovery.Kind.INTERRUPTED_CHECKPOINT};started
    }}
    fun retryNativeCleanup():Boolean {lane();return safe(false){
        if(workout.state()!=WearAutonomousWorkout.State.RECOVERY_REQUIRED)return@safe false
        sensor.reconcileStopped(true)
    }}
    /** Explicit recovery gesture. Persist the cancellation latch before signing.
     * No network on this lane; the caller transports the returned proof. */
    fun prepareUnstartedRecovery(rendered:Long):WearUnstartedRecovery.Proof? {lane();return safe(null){
        val f=frame();if(rendered!=f.token||Action.RECOVER !in f.actions||request!=null||grant!=null)return@safe null
        val i=outbox.state().intent?:return@safe null
        if(driver is WearSensorLaneBridge&&!driver.healthy())return@safe null
        val owner=Any();if(!lease.acquire(owner))return@safe null
        try{
            val j=journal.snapshot();if(j.current!=null||j.history.isNotEmpty()||!idleProof())return@safe null
            outbox.canceling(i.request);pendingIntent=i.copy(canceling=true);token++
            if(!idleProof()||journal.snapshot()!=j||!current())return@safe null
            WearUnstartedRecovery.Proof(i.request,sign(WearUnstartedRecovery.terminal(i.request))).also{it.verify(deviceVerifier)}
        }finally{lease.release(owner)}
    }}
    /** Apply only independently signed post-commit tombstone, not HTTP success.
     * A stale reply cannot clear a newer request or a bound activity. */
    fun recoveredUnstarted(expected:WearExclusiveCapture.Request,response:WearAutonomousTransfer.Signed?):Boolean {lane();return safe(false){
        if(!current()||request!=null||grant!=null||response==null)return@safe false
        val i=outbox.state().intent?:return@safe false
        if(!i.canceling||i.request!=expected||(driver is WearSensorLaneBridge&&!driver.healthy()))return@safe false
        val receipt=runCatching{WearUnstartedRecovery.Receipt.verify(expected,response,receiptVerifier)}.getOrNull()?:return@safe false
        val owner=Any();if(!lease.acquire(owner))return@safe false
        try{
            if(!idleProof())return@safe false
            outbox.clearUnstarted(receipt){val j=journal.snapshot();j.current==null&&j.history.isEmpty()&&idleProof()}
            pendingIntent=null;fault=false;inspect();token++;!fault
        }finally{lease.release(owner)}
    }}
    /** Explicit confirmation closes an interrupted reservation, NOT a completed
     * activity. The exact bytes and signed proof are persisted before transport. */
    fun prepareBoundRecovery(rendered:Long,confirmed:Boolean):WearBoundRecovery.Payload? {lane();return safe(null){
        val f=frame();if(!confirmed||rendered!=f.token||Action.RECOVER_BOUND !in f.actions||request!=null)return@safe null
        if(workout.state() !in setOf(WearAutonomousWorkout.State.READY,WearAutonomousWorkout.State.RECOVERY_REQUIRED,WearAutonomousWorkout.State.FINISHED))return@safe null
        if(driver is WearSensorLaneBridge&&!driver.healthy())return@safe null
        val p=sync.sealBoundRecovery(idleProof,{c->val g=grant;if(g!=null&&g.claims!=c)false else{g?.retire();true}},sign)
        inspect();token++;p
    }}
    fun recoveredBound(expected:WearBoundRecovery.Payload,response:WearAutonomousTransfer.Signed?):Boolean {lane();return safe(false){
        if(!current()||request!=null||(driver is WearSensorLaneBridge&&!driver.healthy()))return@safe false
        if(workout.state() !in setOf(WearAutonomousWorkout.State.READY,WearAutonomousWorkout.State.RECOVERY_REQUIRED,WearAutonomousWorkout.State.FINISHED))return@safe false
        val applied=sync.applyBoundRecovery(expected,response,idleProof)
        if(applied){grant?.retire();grant=null;workout=newWorkout();finalRecord=null;synced=false;lastSync=null;fault=false;recovered=true}
        inspect();token++;applied&&!fault
    }}
    fun control(rendered:Long,action:Action,confirmed:Boolean=false):Boolean {lane();return safe(false){
        val f=frame();if(f.token!=rendered||action !in f.actions)return@safe false
        if(action==Action.FINISH&&!confirmed)return@safe false
        val applied=when(action){
            Action.PAUSE->{stopAction=action;workout.pause()}
            Action.RESUME->{resume=true;workout.resume()}
            Action.FINISH->{stopAction=action;workout.finish().also{if(it&&workout.state()==WearAutonomousWorkout.State.FINISHED)refreshFinished()}}
            else->false
        };if(applied){pulse=null;token++};applied
    }}
    private fun finishedPlan():WearAutonomousSync.Plan {
        if(!current()||request!=null||!storageReady||workout.state() !in setOf(WearAutonomousWorkout.State.READY,WearAutonomousWorkout.State.FINISHED))return WearAutonomousSync.Plan(WearAutonomousSync.Result.BLOCKED)
        if(fault||finalRecord==null)return WearAutonomousSync.Plan(WearAutonomousSync.Result.NEEDS_RECOVERY)
        if(!sync.sealFinished(idleProof,{claims->val g=grant;if(g!=null&&g.claims==claims){g.retire();true}else priorRetired(claims)},sign))return WearAutonomousSync.Plan(WearAutonomousSync.Result.NEEDS_RECOVERY)
        return sync.plan(ready().online)
    }
    private fun syncResult(result:WearAutonomousSync.Result):WearAutonomousSync.Result {
        lastSync=result
        if(result==WearAutonomousSync.Result.CONFIRMED){slotPresent=false;synced=true;grant=null;workout=newWorkout()}
        token++;return result
    }
    /** New service path: seal and plan on disk lane, send independently, then
     * apply the exact signed response on this lane. */
    fun prepareFinishedTransfer():WearAutonomousSync.Plan {lane();return safe(WearAutonomousSync.Plan(WearAutonomousSync.Result.BLOCKED)){
        val p=finishedPlan();syncResult(p.result);p
    }}
    fun applyFinishedTransfer(expected:WearAutonomousTransfer.Payload,response:WearAutonomousTransfer.Signed?):WearAutonomousSync.Result {lane();return safe(WearAutonomousSync.Result.BLOCKED){
        if(!current()||request!=null||workout.state() !in setOf(WearAutonomousWorkout.State.READY,WearAutonomousWorkout.State.FINISHED))return@safe WearAutonomousSync.Result.BLOCKED
        syncResult(sync.settle(expected,response))
    }}
    /** Compatibility only; actual native owner uses split transfer above. */
    fun synchronize(send:(WearAutonomousTransfer.Payload)->WearAutonomousTransfer.Signed?):WearAutonomousSync.Result {lane();return safe(WearAutonomousSync.Result.BLOCKED){
        val p=finishedPlan();val payload=p.payload?:return@safe syncResult(p.result)
        val response=if(p.acknowledged)null else runCatching{send(payload)}.getOrNull()
        syncResult(sync.settle(payload,response))
    }}
    /** Logout/service shutdown is irreversible for this host. Driver cleanup still
     * receives callbacks; owner must retain its lane until positive cleanup. */
    fun revoke(){lane();closed=true;visible=false;request=null;grant?.retire();pulse=null;finalRecord=null;token++;safe(Unit){workout.revoke()}}
}
