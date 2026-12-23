package cl.iberfit.m26.wear.experience

import android.content.Context
import com.google.android.gms.wearable.MessageClient
import com.google.android.gms.wearable.MessageEvent
import com.google.android.gms.wearable.Wearable
import java.util.concurrent.Executor
import java.util.concurrent.Semaphore

/** Dormant DEBUG adapter, not registered in any manifest or mounted by a host.
 * Use the existing serialized non-main worker, with bounded scheduling. This
 * port cannot establish account authority. A fresh instance is required after
 * close. Delivery is best-effort; only the correlated protocol reply is proof.
 */
class WearSportDataLayerPort(context:Context,private val side:Side,private val worker:Executor,
    private val lane:Lane,private val incoming:(source:String,path:String,data:ByteArray)->Unit):MessageClient.OnMessageReceivedListener {
    constructor(context:Context,side:Side,worker:Executor,incoming:(String,String,ByteArray)->Unit):this(context,side,worker,Lane.SPORT,incoming)
    enum class Side { PHONE, WATCH }
    enum class Lane { SPORT, LINK, HISTORY, ACCOUNT_PROOF, METRICS, START_INTENT, SUMMARY }
    private val client=Wearable.getMessageClient(context.applicationContext)
    private val expectedProject=if(context.packageName=="cl.iberfit.m26")WearAccountProofWire.PRODUCTION_PROJECT else WearAccountProofWire.PROJECT
    private val slots=Semaphore(16)
    private val lock=Any()
    private var state=State.NEW
    private enum class State { NEW, REGISTERING, READY, CLOSED }
    private val requestPath=when(lane){Lane.SPORT->WearSportWire.REQUEST_PATH;Lane.LINK->WearBoundLinkWire.REQUEST_PATH;Lane.HISTORY->WearHistoricalWire.REQUEST_PATH;Lane.ACCOUNT_PROOF->WearAccountProofWire.REQUEST_PATH;Lane.METRICS->WearMetricsWire.REQUEST_PATH;Lane.START_INTENT->WearStartIntent.REQUEST_PATH;Lane.SUMMARY->WearFinalSummary.REQUEST_PATH}
    private val replyPath=when(lane){Lane.SPORT->WearSportWire.REPLY_PATH;Lane.LINK->WearBoundLinkWire.REPLY_PATH;Lane.HISTORY->WearHistoricalWire.REPLY_PATH;Lane.ACCOUNT_PROOF->WearAccountProofWire.REPLY_PATH;Lane.METRICS->WearMetricsWire.REPLY_PATH;Lane.START_INTENT->WearStartIntent.REPLY_PATH;Lane.SUMMARY->WearFinalSummary.REPLY_PATH}
    private val maxBytes=when(lane){Lane.SPORT->WearSportWire.MAX_BYTES;Lane.LINK->WearBoundLinkWire.MAX_BYTES;Lane.HISTORY->WearHistoricalWire.MAX_BYTES;Lane.ACCOUNT_PROOF->WearAccountProofWire.MAX_BYTES;Lane.METRICS->WearMetricsWire.MAX_BYTES;Lane.START_INTENT->WearStartIntent.MAX_BYTES;Lane.SUMMARY->WearFinalSummary.MAX_BYTES}
    private val inbound=if(side==Side.PHONE)requestPath else replyPath
    private val outbound=if(side==Side.PHONE)replyPath else requestPath
    fun ready():Boolean=synchronized(lock){state==State.READY}
    fun closed():Boolean=synchronized(lock){state==State.CLOSED}
    fun start():Boolean=synchronized(lock){
        if(state!=State.NEW)return@synchronized false
        state=State.REGISTERING
        try{
            client.addListener(this).addOnSuccessListener{
                synchronized(lock){if(state==State.REGISTERING)state=State.READY else remove()}
            }.addOnFailureListener{close()}
            true
        }catch(_:Exception){state=State.CLOSED;remove();false}
    }
    private fun remove(){runCatching{client.removeListener(this)}}
    fun close(){synchronized(lock){if(state!=State.CLOSED){state=State.CLOSED;remove()}}}
    override fun onMessageReceived(event:MessageEvent){
        if(!ready()||event.path!=inbound||!WearSportWire.peer(event.sourceNodeId)||event.data.size !in 1..maxBytes||!slots.tryAcquire())return
        val source=event.sourceNodeId;val data=event.data.copyOf()
        try{worker.execute{try{if(ready())incoming(source,inbound,data)}catch(_:Exception){}finally{slots.release()}}}
        catch(_:Exception){slots.release()}
    }
    /** Caller is the host worker. Payload supplier MUST recheck the lane or
     * router's current authority immediately before dispatch. No automatic retry.
     * False means uncertain/no dispatch; never a terminal sporting rejection. */
    fun send(peer:String,payload:()->ByteArray?,uncertain:()->Unit={}):Boolean {
        if(!WearSportWire.peer(peer)||!ready())return false
        val raw=runCatching(payload).getOrNull()?:return false
        if(raw.size !in 1..maxBytes)return false
        val valid=when(lane){Lane.SPORT->{
            if(side==Side.PHONE)WearSportWire.decodeReply(raw)!=null else WearSportWire.decodeRequest(raw)!=null
        }
            Lane.LINK->WearBoundLinkWire.direction(raw)==(side==Side.WATCH)
            Lane.HISTORY->if(side==Side.PHONE)WearHistoricalWire.decodeReply(raw)!=null else WearHistoricalWire.decodeQuery(raw)!=null
            Lane.ACCOUNT_PROOF->if(side==Side.PHONE)WearAccountProofWire.decodeReply(raw,expectedProject)!=null else WearAccountProofWire.decodeRequest(raw)!=null
            Lane.METRICS->if(side==Side.PHONE)WearMetricsWire.decodeReply(raw)!=null else WearMetricsWire.decodeQuery(raw)!=null
            Lane.START_INTENT->if(side==Side.PHONE)WearStartIntent.decodeReply(raw)!=null else WearStartIntent.decodeRequest(raw)!=null
            Lane.SUMMARY->if(side==Side.PHONE)WearFinalSummary.decodeReply(raw)!=null else WearFinalSummary.decodeQuery(raw)!=null
        }
        if(!valid)return false
        return synchronized(lock){
            if(state!=State.READY)return@synchronized false
            try{client.sendMessage(peer,outbound,raw).addOnFailureListener{
                // No main-thread storage calls. If scheduling fails, lane's own
                // timeout still leaves the order reserved and uncertain.
                if(ready())runCatching{worker.execute{if(ready())uncertain()}}
            };true}catch(_:Exception){false}
        }
    }
}
