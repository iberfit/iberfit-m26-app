package cl.iberfit.m26.wear.experience

import java.util.UUID
import cl.iberfit.m26.wear.experience.WearExperience as E
import cl.iberfit.m26.wear.experience.WearSportWire as W

/** CP13 concrete worker-side presentation of the authenticated watch session.
 * The session and encrypted journal remain the only command authority. UI
 * revisions are independent of canonical revisions. No inferred completion. */
class WearWatchPresentation(private val session:WearWatchSession,private val elapsed:()->Long){
    data class Ack(val id:Long,val outcome:WearHostFence.Outcome)
    data class Render(val authority:WearHostFence.Authority,val input:WearNavigator.Input,val at:Long,val ack:Ack?)
    private data class Known(val execution:String,val sport:E.Sport)
    private data class Command(val request:WearNavigator.Request,val execution:String,val operation:String?,val began:Long)
    private var authority:WearHostFence.Authority?=null
    private var known:Known?=null
    private var summary:Known?=null
    private var command:Command?=null
    private var ack:Ack?=null
    private var seenReceipt:String?=null
    private var sequence=0L
    private var lastInspection:Long?=null
    private var last=-1L
    private fun reset(){authority=null;known=null;summary=null;command=null;ack=null;seenReceipt=null;lastInspection=null}
    private fun scope(s:WearPhoneCommandGate.Scope)="${s.project}|${s.account}|${s.client}"
    private fun identity(s:WearWatchSession.ScreenState)=WearHostFence.Authority(scope(s.scope),s.channel)
    private fun state():WearWatchSession.ScreenState? {
        val n=elapsed();if(n<0||n<last){reset();session.close();return null};last=n
        val s=session.screenState()?:run{reset();return null}
        val a=identity(s);if(a!=authority){reset();authority=a};return s
    }
    private fun outcome(c:Command,r:WearHostFence.Outcome){ack=Ack(c.request.id,r);command=null}
    private fun observe(s:WearWatchSession.ScreenState){
        val m=s.metrics;val p=s.pending?.operation;val r=s.settled;val c=command
        if(r!=null&&r.operation.id!=seenReceipt){
            seenReceipt=r.operation.id
            if(r.result==W.Result.APPLIED&&r.operation.action==W.Action.FINISH){
                summary=Known(r.operation.execution,E.Sport.valueOf(r.operation.sport.name));known=null
            }
        }
        if(m!=null){known=Known(m.execution,E.Sport.valueOf(m.sport.name));summary=null}
        else if(p!=null)known=Known(p.execution,E.Sport.valueOf(p.sport.name))
        if(c!=null){
            if(c.operation==null){
                // An offer/transport ACK is NOT evidence of a running service.
                if(m!=null&&m.execution==c.execution&&m.sport.name==c.request.sport?.name&&m.snapshot.phase==E.Phase.RUNNING&&!m.snapshot.pending)
                    outcome(c,WearHostFence.Outcome.APPLIED)
                else if(s.start==null&&elapsed()-c.began>=WearStartIntent.TTL&&p==null&&(m!=null||s.emptyReply))
                    outcome(c,WearHostFence.Outcome.REJECTED)
            }else if(p==null&&r?.operation?.id==c.operation&&r.operation.execution==c.execution){
                if(r.result==W.Result.REJECTED)outcome(c,WearHostFence.Outcome.REJECTED)
                else if(r.result==W.Result.APPLIED){
                    val confirmed=when(c.request.action){
                        E.Action.FINISH -> summary?.execution==c.execution&&m==null
                        E.Action.PAUSE -> m?.execution==c.execution&&m.snapshot.phase==E.Phase.PAUSED&&!m.snapshot.pending
                        E.Action.RESUME -> m?.execution==c.execution&&m.snapshot.phase==E.Phase.RUNNING&&!m.snapshot.pending
                        else -> false
                    }
                    if(confirmed)outcome(c,WearHostFence.Outcome.APPLIED)
                    // A later canonical revision may have superseded the operation.
                    // Report not confirmed in current view, never manufacture its phase.
                    else if(m!=null&&!m.snapshot.pending&&m.commandRevision>(c.request.commandRevision?:Long.MAX_VALUE))
                        outcome(c,WearHostFence.Outcome.REJECTED)
                }
            }
        }
    }
    fun render():Render? {
        val s=state()?:return null;observe(s)
        val m=s.metrics;val p=s.pending;val k=known;val end=summary;val a=requireNotNull(authority)
        val waiting=s.start!=null||command?.operation==null&&command!=null
        val snapshot=when{
            m!=null -> m.snapshot.copy(recovery=p!=null,partial=m.partial)
            p!=null||k!=null -> E.Snapshot(E.Phase.INTERRUPTED,E.Link.AUTHORIZED,sport=k?.sport,permissionsReady=true,pending=p!=null,recovery=p!=null,checking=p==null)
            end!=null -> E.Snapshot(E.Phase.FINISHED,E.Link.AUTHORIZED,sport=end.sport,permissionsReady=true,sync=E.Sync.LOCAL_ONLY,activeMs=s.finalTotals?.activeMs,meters=s.finalTotals?.meters,partial=s.finalTotals?.partial?:false,meanBpm=s.finalTotals?.meanBpm)
            else -> E.Snapshot(link=E.Link.AUTHORIZED,capabilities=E.Capabilities(start=s.emptyReply&&!waiting),permissionsReady=true,
                pending=waiting,checking=!s.emptyReply&&!waiting,awaitingPhone=waiting)
        }
        val execution=m?.execution?:k?.execution?:end?.execution
        return Render(a,WearNavigator.Input(++sequence,a.scope,execution,snapshot,commandRevision=m?.commandRevision),elapsed(),ack)
    }
    /** Main host must send this exact rendered request. Re-read live state on
     * worker and never replace the rendered revision with a newer revision. */
    fun dispatch(r:WearNavigator.Request,expected:WearHostFence.Authority):Boolean {
        val s=state()?:return false;observe(s)
        if(expected!=authority||r.scope!=authority?.scope||command!=null)return false
        ack=null
        fun reject():Boolean {ack=Ack(r.id,WearHostFence.Outcome.REJECTED);return false}
        if(s.pending!=null)return reject()
        if(r.action==E.Action.START){
            if(r.execution!=null||r.sport==null||known!=null||summary!=null||s.metrics!=null||!s.emptyReply||s.start!=null)return reject()
            val sent=session.requestStart(W.Sport.valueOf(r.sport.name));val proposal=session.startRequest()?.request
            if(proposal!=null){command=Command(r,proposal.workout,null,elapsed());return sent}
            ack=Ack(r.id,WearHostFence.Outcome.REJECTED);return false
        }
        val m=s.metrics?:return reject()
        if(r.execution!=m.execution||r.sport?.name!=m.sport.name||r.commandRevision!=m.commandRevision||m.snapshot.pending)return reject()
        val action=when(r.action){
            E.Action.PAUSE -> W.Action.PAUSE.takeIf{m.snapshot.capabilities.pause}
            E.Action.RESUME -> W.Action.RESUME.takeIf{m.snapshot.capabilities.resume}
            E.Action.FINISH -> W.Action.FINISH.takeIf{m.snapshot.capabilities.finish}
            else -> null
        }?:return reject()
        val op=W.Operation(s.channel,UUID.randomUUID().toString(),m.commandRevision,action,m.execution,W.Sport.valueOf(m.sport.name))
        command=Command(r,op.execution,op.id,elapsed())
        val sent=session.submit(op)
        if(!sent){
            val after=session.screenState()
            // A send failure can occur AFTER durable reservation. Never unlatch
            // based on its boolean; allow a definite rejection only if exact
            // current journal read proves there is no pending reservation.
            if(after!=null&&identity(after)==authority&&after.pending==null&&after.settled?.operation?.id!=op.id){command=null;ack=Ack(r.id,WearHostFence.Outcome.REJECTED)}
        }
        return sent
    }
    /** Only query a receipt, never resend. Explicit user gesture. */
    fun recover():Boolean {
        val s=state()?:return false;val n=elapsed();if(s.pending==null||lastInspection?.let{n-it<WearSportWatchLane.TIMEOUT_MS}==true)return false
        lastInspection=n;return session.inspect()
    }
    fun leaveSummary(){summary=null}
    fun tick(demand:Boolean){session.tick(demand);session.requestMetrics(demand);if(demand&&summary!=null)session.requestSummary()}
    fun retire(){reset();session.close()}
}
