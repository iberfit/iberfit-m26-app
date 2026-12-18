package cl.iberfit.m26.wear.experience

import android.content.Context
import android.content.pm.PackageManager
import android.location.LocationManager
import android.os.Build
import android.os.Handler
import android.os.HandlerThread
import android.os.Looper
import android.os.SystemClock
import androidx.health.services.client.HealthServices
import cl.iberfit.m26.phone.Connected360AthleticQaCore as Core
import cl.iberfit.nativebridge.wear.IBERFITWearCaptureLease
import java.util.concurrent.ArrayBlockingQueue
import java.util.concurrent.Executor
import java.util.concurrent.Future
import java.util.concurrent.RejectedExecutionException
import java.util.concurrent.ThreadPoolExecutor
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicReference

/**
 * Mount INSIDE the original foreground service, not as a second Service or an
 * Activity. The caller must supply its existing process-wide capture lease,
 * actual foreground-service receipt, verified registry/consent and authenticated
 * transport with finite socket timeouts. No Android manifest or endpoint here.
 */
internal class WearAutonomousServiceOwner(context:Context,
    private val lease:IBERFITWearCaptureLease, private val identity:Identity,
    private val authority:()->Boolean, private val foregroundService:()->Boolean,
    private val online:()->Boolean, private val transport:Transport,
    private val firstEnrollment:(()->Boolean)?=null,private val onBlocked:()->Unit={}) {
    data class Identity(val scope:WearPhoneCommandGate.Scope,val session:String,val device:String,
        val issuer:WearExclusiveCapture.Verifier,val deviceVerifier:WearAutonomousTransfer.Verifier,
        val receiptVerifier:WearAutonomousTransfer.Verifier,val sign:(String)->WearAutonomousTransfer.Signed)
    /** Implement on the existing authenticated backend client. Check stillCurrent
     * before each request/response and enforce connect/read/call timeouts. Never
     * derive account identity from a relay or request fields alone. */
    interface Transport {
        fun reserve(r:WearExclusiveCapture.Request,stillCurrent:()->Boolean):WearExclusiveCapture.Envelope?
        fun cancelUnstarted(p:WearUnstartedRecovery.Proof,stillCurrent:()->Boolean):WearAutonomousTransfer.Signed?
        fun recoverBound(p:WearBoundRecovery.Payload,stillCurrent:()->Boolean):WearAutonomousTransfer.Signed?
        fun importFinished(p:WearAutonomousTransfer.Payload,stillCurrent:()->Boolean):WearAutonomousTransfer.Signed?
    }
    private val app=context.applicationContext
    private val main=Handler(Looper.getMainLooper())
    private val epoch=WearServiceEpoch()
    private val idle=WearNativeIdleEvidence({SystemClock.elapsedRealtime()},5000)
    private val thread=HandlerThread("IBERFIT-Wear-Canonical")
    private lateinit var worker:Handler
    private lateinit var driver:WearHealthServicesDriver
    private lateinit var bridge:WearSensorLaneBridge
    private var host:WearAutonomousHost?=null // worker only
    private val network=ThreadPoolExecutor(1,1,0L,TimeUnit.MILLISECONDS,ArrayBlockingQueue<Runnable>(1),
        {r->Thread(r,"IBERFIT-Wear-Transport")},ThreadPoolExecutor.AbortPolicy())
    private val processToken=Any()
    private var started=false // main only
    private var renderer:((WearAutonomousHost.Frame)->Unit)?=null // main only
    private var shutdownPending=false // main only
    private var cancelStage:(()->Unit)?=null // worker only
    private var watchdogPosted=false
    private var automaticAttempted=false
    private val watchdog=Runnable{watchdogPosted=false;step(true)}
    private fun mainLane()=check(Looper.myLooper()==Looper.getMainLooper()){"WX_SERVICE_MAIN"}
    private fun current()=epoch.active()&&runCatching(authority).getOrDefault(false)
    private fun checkedPost(h:Handler,r:Runnable){if(!h.post(r)){idle.poison();throw RejectedExecutionException("WX_SERVICE_HANDLER")}}
    private fun onWorker(action:()->Unit){checkedPost(worker,Runnable{
        try{action()}catch(_:Exception){idle.poison();stopWorker();runCatching{resultMain(onBlocked)}}
    })}
    private fun resultMain(action:()->Unit){checkedPost(main,Runnable{action()})}
    private fun stopWorker(){
        epoch.revoke();cancelStage?.invoke();cancelStage=null
        worker.removeCallbacks(watchdog);watchdogPosted=false;runCatching{host?.revoke()};network.shutdownNow();runCatching{resultMain{renderer=null}}
    }
    private fun readiness():WearAutonomousHost.Readiness=runCatching{
        val p=WearCapturePermissionPolicy.pulsePermission(Build.VERSION.SDK_INT,app.applicationInfo.targetSdkVersion)
        val has:(String)->Boolean={app.checkSelfPermission(it)==PackageManager.PERMISSION_GRANTED}
        val gps=(app.getSystemService(Context.LOCATION_SERVICE) as LocationManager).isProviderEnabled(LocationManager.GPS_PROVIDER)
        WearAutonomousHost.Readiness(has(p),has(WearCapturePermissionPolicy.FINE),gps,foregroundService(),online())
    }.getOrElse{WearAutonomousHost.Readiness(false,false,false,false,false)}
    /** Existing service calls once on main after native context is available.
     * Opening a missing/partial store is a blocker, never new enrollment. */
    fun start(){
        mainLane();check(!started&&current());check(process.compareAndSet(null,processToken)){"WX_SERVICE_OWNER_EXISTS"}
        started=true
        try{
            thread.start();worker=Handler(thread.looper)
            driver=WearHealthServicesDriver(app,HealthServices.getClient(app).exerciseClient,{current()&&idle.healthy()&&readiness().capture()},idle)
            bridge=WearSensorLaneBridge(Executor{checkedPost(main,it)},Executor{checkedPost(worker,it)},driver,idle,{step(false)})
        }catch(e:Exception){
            // No native commands or journal mutations were submitted yet.
            epoch.revoke();network.shutdownNow();runCatching{thread.quitSafely()};process.compareAndSet(processToken,null);started=false;throw e
        }
        onWorker{
            val storage=WearAutonomousAndroidStore(app)
            val b=if(firstEnrollment==null)storage.openBundle(identity.scope,identity.device,::current)
                else storage.enrollBundle(identity.scope,identity.device,::current,firstEnrollment)
            host=WearAutonomousHost(identity.scope,identity.session,identity.device,b.journal,b.outbox,b.replay,lease,
                identity.issuer,identity.deviceVerifier,identity.receiptVerifier,bridge,::current,::readiness,
                {SystemClock.elapsedRealtime()},{System.currentTimeMillis()},{bridge.healthy()&&idle.fresh()},
                {c->b.replay.owns(c)||b.replay.retiredExact(c)},identity.sign)
            host?.open();host?.foreground(epoch.visibleToken()!=null);step(false)
        }
    }
    /** Activity receives an opaque token. Older Activity detach/render/action
     * cannot mutate a replacement, and background does not stop a live workout. */
    fun attach(render:(WearAutonomousHost.Frame)->Unit):Any? {
        mainLane();check(started);if(!current())return null
        val token=epoch.attach()?:return null;renderer=render
        onWorker{if(epoch.visible(token)){host?.foreground(false);host?.foreground(true);step(false)}}
        return token
    }
    fun detach(token:Any){
        mainLane();if(!epoch.detach(token))return;renderer=null
        onWorker{host?.foreground(false);step(false)}
    }
    private fun publish(f:WearAutonomousHost.Frame){
        val view=epoch.visibleToken()?:return
        resultMain{if(current()&&epoch.visible(view))runCatching{renderer?.invoke(f)}.onFailure{detach(view)}}
    }
    private fun step(tick:Boolean){
        val h=host?:return
        if(!current()){stopWorker();return}
        if(tick)h.tick()
        var f=h.frame();if(!tick&&f.stage==WearAutonomousHost.Stage.RECOVERY){h.tick();f=h.frame()};publish(if(epoch.busy())f.copy(actions=f.actions.filter{it==WearAutonomousHost.Action.OPEN_PHONE||it==WearAutonomousHost.Action.PERMISSIONS}.toSet())else f)
        val active=f.stage in setOf(WearAutonomousHost.Stage.AUTHORIZING,WearAutonomousHost.Stage.STARTING,
            WearAutonomousHost.Stage.RUNNING,WearAutonomousHost.Stage.PAUSING,WearAutonomousHost.Stage.PAUSED,
            WearAutonomousHost.Stage.RESUMING,WearAutonomousHost.Stage.FINISHING)
        if(active&&!watchdogPosted){watchdogPosted=true;if(!worker.postDelayed(watchdog,1000)){idle.poison();h.revoke()}}
        if(!active&&watchdogPosted){worker.removeCallbacks(watchdog);watchdogPosted=false}
        // One automatic attempt per locally saved activity, no endless polling.
        if(f.stage==WearAutonomousHost.Stage.SAVED&&!automaticAttempted&&!epoch.busy()&&readiness().online){
            automaticAttempted=true;finishedTransfer()
        }
        if(f.stage==WearAutonomousHost.Stage.READY||f.stage==WearAutonomousHost.Stage.SYNCED||f.stage==WearAutonomousHost.Stage.RECOVERED)automaticAttempted=false
    }
    /** Connectivity/permissions/service-state events from existing service. */
    fun environmentChanged(){
        mainLane();if(!started||!epoch.active())return
        onWorker{step(true);val h=host?:return@onWorker
            if(h.frame().stage==WearAutonomousHost.Stage.SYNC_PENDING&&readiness().online&&!epoch.busy())finishedTransfer()
        }
    }
    /** All user actions revalidate both Activity generation and worker frame. */
    fun action(view:Any,frame:Long,action:WearAutonomousHost.Action,sport:Core.Sport?=null,confirmed:Boolean=false){
        mainLane();if(!current()||!epoch.visible(view))return
        onWorker{
            val h=host?:return@onWorker
            if(!current()||!epoch.visible(view)||epoch.busy())return@onWorker
            val f=h.frame();if(f.token!=frame||action !in f.actions)return@onWorker
            when(action){
                WearAutonomousHost.Action.START->{val s=sport?:return@onWorker;val op=epoch.beginOperation()?:return@onWorker
                    val r=h.begin(frame,s)
                    if(r==null)finish(op) else networkStage(op,{check->transport.reserve(r,check)}){reply->
                        // Persist a valid delayed reservation, but never start from a stale Activity.
                        if(!epoch.visible(view)){h.foreground(false);h.authorized(r,reply){false};h.foreground(epoch.visibleToken()!=null)}
                        else h.authorized(r,reply){epoch.visible(view)}
                        finish(op)
                    }
                }
                WearAutonomousHost.Action.PAUSE,WearAutonomousHost.Action.RESUME,WearAutonomousHost.Action.FINISH->h.control(frame,action,confirmed)
                WearAutonomousHost.Action.SYNC->finishedTransfer()
                WearAutonomousHost.Action.RECOVER->recoverUnstarted(view,frame)
                WearAutonomousHost.Action.RECOVER_BOUND->if(confirmed)recoverBound(view,frame)
                // The original Activity owns permissions and opening the phone.
                else->Unit
            }
            step(false)
        }
    }
    private fun valid(op:Any)=current()&&epoch.pending(op)
    private fun finish(op:Any){if(epoch.finishOperation(op)){cancelStage=null;step(false)}}
    /** A bounded asynchronous stage, completion and timeout serialized on worker.
     * Stale callbacks do not touch host, even after a new operation has begun. */
    private fun <T> stage(op:Any,timeoutMs:Long,start:((T?)->Unit)->(()->Unit),done:(T?)->Unit){
        if(!valid(op))return
        var ended=false;var cancel:(()->Unit)?=null
        val begun=SystemClock.elapsedRealtime()
        lateinit var timeout:Runnable
        fun settle(v:T?,timedOut:Boolean){
            if(ended)return;if(!current()){stopWorker();return};if(!epoch.pending(op))return;ended=true;worker.removeCallbacks(timeout);cancelStage=null
            val now=SystemClock.elapsedRealtime();val expired=timedOut||now<begun||now-begun>=timeoutMs
            if(expired)runCatching{cancel?.invoke()};done(if(expired)null else v)
        }
        timeout=Runnable{settle(null,true)}
        if(!worker.postDelayed(timeout,timeoutMs)){idle.poison();stopWorker();return}
        try{
            cancel=start{v->if(valid(op))onWorker{settle(v,false)}}
            cancelStage={ended=true;worker.removeCallbacks(timeout);runCatching{cancel?.invoke()};Unit}
        }catch(_:Exception){settle(null,true)}
    }
    private fun <T> networkStage(op:Any,send:(()->Boolean)->T?,done:(T?)->Unit)=stage<T>(op,20000,{reply->
        val job:Future<*> = network.submit(Runnable{val value=if(valid(op))runCatching{send{valid(op)}}.getOrNull()else null;reply(value)})
        val cancel:()->Unit={job.cancel(true);Unit}
        cancel
    },done)
    private fun probe(op:Any,done:(Boolean)->Unit)=stage<Boolean>(op,3500,{reply->
        val ticket=idle.beginProbe()
        if(ticket==null)reply(false) else checkedPost(main,Runnable{driver.queryOwnedIdle{positive->reply(idle.resolve(ticket,positive))}})
        val cancel:()->Unit={idle.invalidate()}
        cancel
    },{done(it==true&&idle.fresh())})
    private fun finishedTransfer(){
        val h=host?:return;val op=epoch.beginOperation()?:return
        probe(op){ok->
            if(!ok){finish(op);return@probe}
            val p=h.prepareFinishedTransfer();val payload=p.payload
            if(payload==null){finish(op);return@probe}
            if(p.acknowledged){h.applyFinishedTransfer(payload,null);finish(op)}
            else networkStage(op,{check->transport.importFinished(payload,check)}){reply->h.applyFinishedTransfer(payload,reply);finish(op)}
        }
    }
    private fun recoverUnstarted(view:Any,frame:Long){
        val h=host?:return;if(h.retryNativeCleanup()){step(false);return};val op=epoch.beginOperation()?:return
        probe(op){ok->
            if(!ok||!epoch.visible(view)){finish(op);return@probe}
            val proof=h.prepareUnstartedRecovery(frame)
            if(proof==null){finish(op);return@probe}
            networkStage(op,{check->transport.cancelUnstarted(proof,check)}){reply->
                if(reply==null){finish(op)}else probe(op){fresh->if(fresh)h.recoveredUnstarted(proof.request,reply);finish(op)}
            }
        }
    }
    private fun recoverBound(view:Any,frame:Long){
        val h=host?:return;if(h.retryNativeCleanup()){step(false);return};val op=epoch.beginOperation()?:return
        probe(op){ok->
            if(!ok||!epoch.visible(view)){finish(op);return@probe}
            val p=h.prepareBoundRecovery(frame,true)
            if(p==null){finish(op);return@probe}
            // Local ACK recovery can finish without a network connection.
            if(h.recoveredBound(p,null)){finish(op);return@probe}
            if(!readiness().online){finish(op);return@probe}
            networkStage(op,{check->transport.recoverBound(p,check)}){reply->
                if(reply==null){finish(op)}else probe(op){fresh->if(fresh)h.recoveredBound(p,reply);finish(op)}
            }
        }
    }
    /** Logout/revocation stops new UI/transfers immediately; cleanup lane stays
     * alive. A later explicit release attempt must prove native idle AND lease
     * free; never recreate a poisoned/uncertain sensor owner to bypass it. */
    fun revoke(){
        mainLane();if(!started)return;epoch.revoke();renderer=null;idle.invalidate()
        onWorker{stopWorker()}
    }
    fun tryRelease(done:(Boolean)->Unit){
        mainLane();check(started&&!epoch.active());if(shutdownPending){done(false);return}
        shutdownPending=true
        // Attempt only settled native cleanup even after account revocation.
        onWorker{val submitted=host?.retryNativeCleanup()==true
            resultMain{if(submitted){shutdownPending=false;done(false)}else releaseProbe(done)}
        }
    }
    private fun releaseProbe(done:(Boolean)->Unit){
        val ticket=idle.beginProbe()
        if(ticket==null){shutdownPending=false;done(false);return}
        var delivered=false
        fun delivery(ok:Boolean){if(delivered)return;delivered=true;shutdownPending=false;done(ok)}
        val deadline=Runnable{idle.invalidate();delivery(false)}
        if(!main.postDelayed(deadline,3500)){idle.poison();delivery(false);return}
        driver.queryOwnedIdle{positive->
            if(delivered)return@queryOwnedIdle
            if(!idle.resolve(ticket,positive)){main.removeCallbacks(deadline);delivery(false);return@queryOwnedIdle}
            onWorker{
                val owner=Any();val free=idle.fresh()&&lease.acquire(owner)
                try{resultMain{
                    try{
                        if(!delivered){
                            main.removeCallbacks(deadline)
                            if(free&&idle.fresh()&&process.compareAndSet(processToken,null)){
                                idle.invalidate();worker.removeCallbacksAndMessages(null);thread.quitSafely();delivery(true)
                            }else delivery(false)
                        }
                    }finally{if(free)lease.release(owner)}
                }}catch(e:Exception){if(free)lease.release(owner);throw e}
            }
        }
    }
    companion object {private val process=AtomicReference<Any?>(null)}
}
