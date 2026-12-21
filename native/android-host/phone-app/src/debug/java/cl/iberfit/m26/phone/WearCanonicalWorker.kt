package cl.iberfit.m26.phone

import cl.iberfit.m26.wear.experience.WearPhoneCommandGate as G
import cl.iberfit.m26.wear.experience.WearSportPhoneRouter

/** DEBUG candidate. Construct and invoke on the existing athletic service worker.
 * One admitted workout, one revision owner. This does not issue capture grants,
 * start a service or interpret a Data Layer message as native user consent.
 * The account fence must be independent of the capture grant (FINISH retires it).
 * All notification and Wear actions for an opted-in workout go through here. */
internal class WearCanonicalWorker(
    private val scope:G.Scope, private val execution:String, private val sport:G.Sport,
    private val coordinator:Connected360OfflineServiceOrchestrator,
    private val journal:G.RecoveryJournal,
    private val elapsed:()->Long, private val accountCurrent:()->Boolean,
    private val bindingCurrent:()->WearSportPhoneRouter.Binding?,
    private val enqueue:(()->Unit)->Boolean, private val onChanged:()->Unit,
) {
    private val worker=Thread.currentThread()
    private var phase:G.Phase?=null
    private var revision=0L
    private var closed=false
    private var lastTime=-1L
    private fun thread(){check(Thread.currentThread()===worker){"WX_SERVICE_WORKER_REQUIRED"}}
    private fun current()= !closed && runCatching(accountCurrent).getOrDefault(false)
    private fun actual():G.Phase?=when(coordinator.status()){
        Connected360OfflineServiceOrchestrator.State.RUNNING->G.Phase.RUNNING
        Connected360OfflineServiceOrchestrator.State.PAUSED->G.Phase.PAUSED
        Connected360OfflineServiceOrchestrator.State.FINISHED->G.Phase.FINISHED
        else->null
    }
    private fun time():Long? {
        val n=elapsed(); if(n<0 || n<lastTime){invalidate();return null}; lastTime=n;return n
    }
    private fun consistent():Boolean {
        if(!current()){invalidate();return false}
        if(phase==null)return false
        if(actual()!=phase){invalidate();return false}
        return time()!=null
    }
    private fun invalidate(){closed=true;coordinator.revoke()}
    private fun noPending()=runCatching{journal.pending(scope)==null}.getOrDefault(false)
    private fun bound(b:WearSportPhoneRouter.Binding)=current() && b.scope==scope && runCatching{bindingCurrent()==b}.getOrDefault(false)
    private fun allowed(p:G.Phase)=when(p){
        G.Phase.RUNNING->setOf(G.Action.PAUSE,G.Action.FINISH)
        G.Phase.PAUSED->setOf(G.Action.RESUME,G.Action.FINISH)
        else->emptySet()
    }
    /** Must be invoked only after original native signed service admission. */
    fun start():Boolean {
        thread();if(!current()||phase!=null||!coordinator.ownsWorkout(scope,execution)||!noPending()||time()==null)return false
        return try{
            if(!coordinator.start(Connected360AthleticQaCore.Sport.valueOf(sport.name)))return false
            if(!current()||actual()!=G.Phase.RUNNING){invalidate();return false}
            phase=G.Phase.RUNNING;revision=1L;true
        }catch(_:Exception){invalidate();false}finally{onChanged()}
    }
    /** No optimistic changes. A failed or uncertain write keeps the lane closed. */
    private fun commit(expected:Long,target:G.Phase):Long? {
        thread();if(!current()||revision!=expected||expected==Long.MAX_VALUE||actual()!=target){invalidate();return null}
        phase=target;revision=expected+1;return revision
    }
    private fun afterRemote(){thread();if(phase!=actual()||!current())invalidate();onChanged()}
    fun authority(b:WearSportPhoneRouter.Binding):G.Authority? {
        thread();if(!bound(b)||!consistent())return null
        val p=phase?:return null;val n=time()?:return null
        return G.Authority(scope,b.lease,b.peer,revision,p,execution,sport,if(revision==Long.MAX_VALUE)emptySet()else allowed(p),n)
    }
    /** Live metrics are sampled on this same worker, never on main. No disk write. */
    fun metrics(b:WearSportPhoneRouter.Binding):cl.iberfit.m26.wear.experience.WearMetricsWire.Frame? {
        thread();val a=authority(b)?:return null
        if(a.phase !in setOf(G.Phase.RUNNING,G.Phase.PAUSED))return null
        val m=coordinator.liveMetrics()?:return null;val r=m.record
        if(!bound(b)||!consistent()||r.id!=execution||r.sport.name!=sport.name||r.state.name!=a.phase.name)return null
        return cl.iberfit.m26.wear.experience.WearMetricsWire.Frame(execution,sport,a.phase,a.revision,r.activeMs,
            r.meters.takeIf{r.fixes>=2},m.bpm,m.ageMs,r.partial,!noPending())
    }
    /** Revalidate the exact binding on the same worker, including queued calls. */
    fun engine(b:WearSportPhoneRouter.Binding):G.Engine {
        thread()
        return WearServiceCommandEngine(scope,b.lease,b.peer,execution,sport,journal,coordinator,enqueue,
            {thread();bound(b)}, {thread();revision}, ::commit, ::afterRemote)
    }
    /** Notification actions share the remote revision and cannot overwrite
     * unresolved order evidence. No journal reads on Android main/UI thread.
     * If a user must stop an uncertain session, call abortCapture instead. */
    fun local(action:G.Action):Boolean {
        thread();if(!consistent()||!noPending()||revision==Long.MAX_VALUE)return false
        val p=phase?:return false;if(action !in allowed(p))return false
        val expected=revision
        return try{
            val target=when(action){
                G.Action.PAUSE->if(coordinator.pause())G.Phase.PAUSED else null
                G.Action.RESUME->if(coordinator.resume())G.Phase.RUNNING else null
                G.Action.FINISH->if(coordinator.finish()?.let{it.id==execution&&it.sport.name==sport.name}==true)G.Phase.FINISHED else null
                G.Action.START->null
            }
            if(target==null){invalidate();false}else commit(expected,target)!=null
        }catch(_:Exception){invalidate();false}finally{onChanged()}
    }
    /** Safety-only stop. No fabricated FINISH, no receipt or journal deletion. */
    fun abortCapture(){thread();invalidate();onChanged()}
    /** Close from the owning service without recursively notifying its teardown. */
    fun close(){thread();invalidate()}
    fun recoveryPending():Boolean {thread();return !noPending()}
    fun tick():Boolean {thread();if(!consistent())return false;if(phase==G.Phase.FINISHED)return false
        return try{if(!coordinator.tick()){invalidate();onChanged();false}else consistent()}catch(_:Exception){invalidate();onChanged();false}
    }
}
