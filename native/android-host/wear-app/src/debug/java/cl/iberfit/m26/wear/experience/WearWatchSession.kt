package cl.iberfit.m26.wear.experience

import cl.iberfit.m26.wear.experience.WearSportDataLayerPort.Lane
import cl.iberfit.m26.wear.experience.WearSportWatchLane as Orders
import cl.iberfit.m26.wear.experience.WearSportWire as Wire

/** One native worker, one selected peer, one signed account/session. No
 * automatic enrollment: openStore must open existing authorized storage;
 * a separate explicit native enrollment flow is required before first use.
 * Closing destroys this instance's live authority, never pending records. */
class WearWatchSession(private val peer:String,pin:WearAccountProofWire.Verifier,
    private val wall:()->Long,private val elapsed:()->Long,private val selected:()->String?,
    private val eligible:()->Boolean,private val consent:(String,WearAccountProofWire.Account)->Boolean,
    private val openStore:(WearPhoneCommandGate.Scope,()->Boolean)->Orders.Store,
    private val transport:WearSessionTransport){
    @Volatile private var closed=false
    data class Settled(val operation:Wire.Operation,val result:Wire.Result)
    data class ScreenState(val scope:WearPhoneCommandGate.Scope,val channel:String,val pending:Orders.Pending?,
        val metrics:WearWatchMetrics.View?,val emptyReply:Boolean,val start:WearStartIntent.Watch.View?,val settled:Settled?,val finalTotals:WearFinalSummary.Totals?=null)
    private var settled:Settled?=null
    private var account:WearAccountProofWire.Account?=null
    private var store:Orders.Store?=null
    private var orders:Orders?=null
    private var history:WearHistoricalWatch?=null
    private val proof=WearWatchAccountProof(pin,wall,elapsed,selected,{base()},consent)
    private val link=WearWatchLink(elapsed,selected){liveAccount()!=null}
    private fun base():Boolean {
        if(closed)return false
        if(!runCatching{selected()==peer&&eligible()}.getOrDefault(false)){closed=true;return false}
        return true
    }
    private fun liveAccount():WearAccountProofWire.Account? {
        if(!base())return null
        val a=account?:return null
        if(proof.current()!=a||!runCatching{consent(peer,a)}.getOrDefault(false)){closed=true;return null}
        return a
    }
    private fun binding()=if(liveAccount()!=null&&store!=null)link.binding()else null
    private val metrics=WearWatchMetrics(::binding,elapsed)
    private val summary=WearFinalSummary.Watch({binding()?.let{WearFinalSummary.Link(it.channel,it.phone)}},elapsed)
    private val startIntent=WearStartIntent.Watch({binding()?.let{WearStartIntent.Link(it.channel,it.phone)}},
        {checkLive()&&store!=null&&runCatching{pending()==null}.getOrDefault(false)&&metrics.view(false)==null},elapsed)
    fun requestStart(sport:Wire.Sport):Boolean {
        if(!ready())return false
        val out=startIntent.begin(sport)?:return false
        return transport.send(Lane.START_INTENT,out.peer,{if(checkLive())out.payload()else null},{})
    }
    fun startRequest()=if(checkLive())startIntent.view()else null
    fun close(){summary.clear();settled=null;startIntent.close();metrics.clear();closed=true;link.retire();proof.retire();account=null;store=null;orders=null;history=null}
    private fun checkLive():Boolean {
        if(!base()||(account!=null&&liveAccount()==null)){close();return false};return true
    }
    fun candidate()=if(checkLive())proof.candidate()else null
    /** Start only on user demand. Previously consented exact account can be
     * activated on receipt; an unknown account requires native confirmation. */
    fun requestIdentity():Boolean {
        if(!checkLive()||account!=null)return false
        val p=proof.begin(peer)?:return false
        return transport.send(Lane.ACCOUNT_PROOF,peer,{if(checkLive())p()else null},{})
    }
    fun activate(offer:WearWatchAccountProof.Offer):Boolean {
        if(!checkLive()||account!=null||!proof.activate(offer))return false
        account=offer.account
        try{
            val a=offer.account;val s=openStore(a.scope()){liveAccount()==a}
            s.pending() // readback, never provision on error
            if(liveAccount()!=a){close();return false}
            store=s;orders=Orders(::binding,s,elapsed)
            history=WearHistoricalWatch(a.scope(),::binding,{scope,b->liveAccount()?.scope()==scope&&binding()==b},s,elapsed)
            return true
        }catch(_:Exception){close();return false}
    }
    private fun sendLink(out:WearLinkOutbound):Boolean=transport.send(Lane.LINK,out.peer,{
        val a=liveAccount();if(a==null)null else out.payload()?.let{WearBoundLinkWire.wrap(it,a)}
    },{})
    /** Called only during an explicitly demanded foreground/training session.
     * No scheduler here; the host must call at bounded cadence and stop on
     * inactivity. Expired account requires a new authorized session instance. */
    fun tick(demand:Boolean):Boolean {
        if(!demand)metrics.clear()
        if(!checkLive()||!demand||liveAccount()==null||store==null)return false
        proof.begin(peer,true)?.let{p->transport.send(Lane.ACCOUNT_PROOF,peer,{if(liveAccount()!=null)p()else null},{})}
        val out=link.renewIfDue()?:if(binding()==null)link.begin(peer)else null
        return out?.let(::sendLink)?:false
    }
    fun receive(source:String,path:String,raw:ByteArray):Wire.Result? {
        if(source!=peer||!checkLive())return null
        when(path){
            WearAccountProofWire.REPLY_PATH->{val o=proof.receive(source,path,raw);if(o!=null&&account==null&&runCatching{consent(peer,o.account)}.getOrDefault(false))activate(o)}
            WearBoundLinkWire.REPLY_PATH->{val a=liveAccount()?:return null;if(store==null)return null;val frame=WearBoundLinkWire.unwrap(raw,a)?:return null;link.receive(source,WearLinkWire.REPLY_PATH,frame)?.let(::sendLink)}
            WearStartIntent.REPLY_PATH->startIntent.receive(source,path,raw)
            WearMetricsWire.REPLY_PATH->metrics.receive(source,path,raw)
            WearFinalSummary.REPLY_PATH->summary.receive(source,path,raw)
            Wire.REPLY_PATH->return receiveOrder { orders?.receive(source,path,raw) }
            WearHistoricalWire.REPLY_PATH->return receiveOrder { history?.receive(source,path,raw) }
        };checkLive();return null
    }
    private fun receiveOrder(receive:()->Wire.Result?):Wire.Result? {
        val before=runCatching{pending()}.getOrNull()
        val result=receive()
        if(result!=null)metrics.clear()
        if(before!=null&&result in setOf(Wire.Result.APPLIED,Wire.Result.REJECTED)&&checkLive()&&
            runCatching{store?.terminal(before)==result&&store?.pending()==null}.getOrDefault(false)){
            summary.clear();settled=Settled(before.operation,requireNotNull(result))
        }
        return result
    }
    /** Worker-only snapshot. A storage read error is never treated as idle. */
    fun screenState():ScreenState? {
        if(!ready())return null
        return try {
            val a=liveAccount()?:return null;val b=binding()?:return null;val p=pending()
            val m=metrics.view(p!=null);val e=metrics.answeredEmpty();val start=startIntent.view()
            if(liveAccount()!=a||binding()!=b)return null
            ScreenState(a.scope(),b.channel,p,m,e,start,settled,settled?.takeIf{it.result==Wire.Result.APPLIED&&it.operation.action==Wire.Action.FINISH}?.let{summary.view(it.operation)})
        }catch(_:Exception){null}
    }
    fun ready():Boolean=checkLive()&&binding()!=null
    fun pending():Orders.Pending? {check(checkLive()&&store!=null);return requireNotNull(store).pending()}
    /** A UI command must provide exact canonical execution/revision from a
     * fresh projection; this class never manufactures them. */
    fun submit(operation:Wire.Operation):Boolean {
        if(operation.action==Wire.Action.START||!ready())return false
        val lane=orders?:return false;val out=lane.begin(operation)?:return false
        metrics.clear()
        return transport.send(Lane.SPORT,out.peer,{if(checkLive())lane.payload(out)else null},{lane.deliveryUncertain(out)}).also{if(!it)lane.deliveryUncertain(out)}
    }
    fun inspect():Boolean {
        if(!ready())return false
        // Always query durable receipt on the independent read-only lane. The
        // athletic service may have terminated before its final ACK arrives.
        if(runCatching{pending()}.getOrNull()==null)return false
        val lane=history?:return false;val out=lane.inspect()?:return false
        return transport.send(Lane.HISTORY,out.peer,{if(checkLive())lane.payload(out)else null},{lane.deliveryUncertain(out)}).also{if(!it)lane.deliveryUncertain(out)}
    }
    /** Host calls only while the workout display is demanded, at bounded cadence. */
    fun requestMetrics(demand:Boolean):Boolean {
        if(!demand){metrics.clear();return false};if(!ready())return false
        val out=metrics.request(true)?:return false
        return transport.send(Lane.METRICS,out.peer,{if(checkLive())out.payload()else null},{})
    }
    fun liveMetrics():WearWatchMetrics.View? {
        if(!ready())return null
        val localPending=runCatching{pending()!=null}.getOrDefault(true)
        return metrics.view(localPending)
    }
    fun requestSummary():Boolean {
        if(!ready())return false
        val r=settled?.takeIf{it.result==Wire.Result.APPLIED&&it.operation.action==Wire.Action.FINISH}?:return false
        val out=summary.request(r.operation)?:return false
        return transport.send(Lane.SUMMARY,out.first,{if(checkLive())out.second()else null},{})
    }
    fun channel():String?=if(ready())binding()?.channel else null
}
