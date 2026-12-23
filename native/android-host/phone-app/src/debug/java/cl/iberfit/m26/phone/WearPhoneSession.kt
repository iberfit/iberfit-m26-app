package cl.iberfit.m26.phone

import cl.iberfit.m26.wear.experience.*
import cl.iberfit.m26.wear.experience.WearSportDataLayerPort.Lane
import cl.iberfit.m26.wear.experience.WearPhoneCommandGate as Gate

/** Native-only composition on a serialized worker. The host supplies a
 * verified receipt, owner/peer consent, real journal and canonical service
 * adapter. This never starts sensors or grants a capture capability itself. */
internal class WearPhoneSession(private val peer:String,private val verifier:Connected360NativeAccountBinding,
    receipt:Connected360NativeAccountBinding.Lease,pin:WearAccountProofWire.Verifier,
    private val wall:()->Long,private val elapsed:()->Long,private val selected:()->String?,
    private val eligible:()->Boolean,private val consent:(String,WearAccountProofWire.Account)->Boolean,
    issue:(String,String)->WearAccountProofWire.Envelope?,
    private val openJournal:(Gate.Scope,()->Boolean)->Gate.RecoveryJournal,
    private val authority:(WearSportPhoneRouter.Binding)->Gate.Authority?,
    private val engine:(WearSportPhoneRouter.Binding)->Gate.Engine,
    private val transport:WearSessionTransport,
    sampleMetrics:(WearSportPhoneRouter.Binding)->WearMetricsWire.Frame?={null},
    private val canOfferStart:()->Boolean={false},
    readSummary:(Gate.Entry,()->Boolean)->WearFinalSummary.Totals?={_,_->null}){
    private val seed=receipt
    private val account=WearAccountProofWire.Account(receipt.ownerId,receipt.clientId,receipt.sessionId,receipt.projectRef)
    @Volatile private var closed=false
    private var journal:Gate.RecoveryJournal?=null
    private fun live():Boolean {
        if(closed)return false
        if(!runCatching{selected()==peer&&eligible()&&consent(peer,account)&&verifier.currentLinkReceipt(seed)!=null}.getOrDefault(false)){closed=true;return false}
        return true
    }
    private val proof=WearRenewingAccountProof(verifier,receipt,::live)
    private val relay=WearPhoneAccountProofRelay(verifier,receipt,pin,selected,::live,elapsed,wall,issue)
    private val link=WearPhoneLink(elapsed,{proof.current()},selected,::live)
    private fun binding()=if(live()&&journal!=null)link.binding()else null
    private val router=WearSportPhoneRouter(::binding,{binding()?.let(authority)},{requireNotNull(journal)},engine,elapsed)
    private val history=WearHistoricalPhone(::binding,{b->live()&&b.scope==account.scope()},{scope,id->requireNotNull(journal).find(scope,id)})
    private val metrics=WearPhoneMetrics(::binding,elapsed,sampleMetrics)
    private val summary=WearFinalSummary.Phone({binding()?.let{WearFinalSummary.PhoneBinding(it.channel,it.scope,it.peer)}},elapsed,{s,id->requireNotNull(journal).find(s,id)},readSummary)
    private val startIntent=WearStartIntent.Phone({binding()?.let{WearStartIntent.Link(it.channel,it.peer)}},
        {checkLive()&&journal?.pending(account.scope())==null&&journal!=null&&canOfferStart()},elapsed)
    internal fun startOffer()=if(checkLive())startIntent.current()else null
    private var startApproval:WearNativeStartApproval?=null
    internal fun consumeStartOffer(offer:WearStartIntent.Offer):WearNativeStartApproval? {
        if(!checkLive()||startIntent.consumeForNativeGesture(offer)==null)return null
        startApproval?.revoke()
        return WearNativeStartApproval(account,offer).also{startApproval=it}
    }
    internal fun declineStartOffer(offer:WearStartIntent.Offer)=checkLive()&&startIntent.decline(offer)
    fun close(){startApproval?.revoke();startApproval=null;startIntent.close();closed=true;relay.retire();proof.retire();link.retire();journal=null}
    private fun checkLive():Boolean {
        if(!live()){close();return false}
        startApproval?.let{if(link.binding()?.channel!=it.channel){it.revoke();startApproval=null}}
        return true
    }
    /** Explicit host admission, after opening existing encrypted journal. */
    fun start():Boolean {
        if(!checkLive()||journal!=null)return false
        return try{val j=openJournal(account.scope(),::live);j.pending(account.scope());if(!checkLive())false else {journal=j;true}}catch(_:Exception){close();false}
    }
    fun receive(source:String,path:String,raw:ByteArray){
        if(source!=peer||!checkLive()||journal==null)return
        when(path){
            WearAccountProofWire.REQUEST_PATH->relay.receive(source,path,raw)?.let{out->transport.send(Lane.ACCOUNT_PROOF,out.peer,{if(checkLive())out.payload()else null},{})}
            WearBoundLinkWire.REQUEST_PATH->{
                val body=WearBoundLinkWire.unwrap(raw,account)?:return
                val f=WearLinkWire.decode(body)?:return
                if(f.kind==WearLinkWire.Kind.HELLO)link.arm(peer)
                link.receive(source,WearLinkWire.REQUEST_PATH,body)?.let{out->transport.send(Lane.LINK,out.peer,{if(checkLive())out.payload()?.let{WearBoundLinkWire.wrap(it,account)}else null},{})}
            }
            WearSportWire.REQUEST_PATH->{
                val request=WearSportWire.decodeRequest(raw)?:return
                // START is a native admission, never a remote journal reservation.
                if(request.mode==WearSportWire.Mode.SUBMIT&&request.operation.action==WearSportWire.Action.START)return
                router.receive(source,path,raw)?.let{out->transport.send(Lane.SPORT,out.peer,{if(checkLive())out.payload()else null},{})}
            }
            WearStartIntent.REQUEST_PATH->startIntent.receive(source,path,raw)?.let{out->transport.send(Lane.START_INTENT,out.peer,{if(checkLive())out.payload()else null},{})}
            WearMetricsWire.REQUEST_PATH->metrics.receive(source,path,raw)?.let{out->transport.send(Lane.METRICS,out.peer,{if(checkLive())out.payload()else null},{})}
            WearFinalSummary.REQUEST_PATH->summary.receive(source,path,raw)?.let{out->transport.send(Lane.SUMMARY,out.first,{if(checkLive())out.second()else null},{})}
            WearHistoricalWire.REQUEST_PATH->history.receive(source,path,raw)?.let{out->transport.send(Lane.HISTORY,out.peer,{if(checkLive())out.payload()else null},{})}
        };checkLive()
    }
    internal fun activeBinding():WearSportPhoneRouter.Binding?=if(checkLive())binding()else null
    fun ready():Boolean=checkLive()&&binding()!=null
}
