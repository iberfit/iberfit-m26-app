package cl.iberfit.m26.wear.experience

import java.util.UUID
import cl.iberfit.m26.wear.experience.WearSportWire as Wire

/** Watch-side one-operation lane. Store is a host port, NOT an implemented
 * Android journal. Must be atomic, private and scoped to the authorized account;
 * never return an empty pending slot on corruption or loss. No automatic retry. */
class WearSportWatchLane(private val binding:()->Binding?,private val store:Store,private val clock:()->Long){
    data class Binding(val channel:String,val phone:String){init{require(Wire.uuid(channel)&&Wire.peer(phone))}}
    data class Pending(val binding:Binding,val operation:Wire.Operation){init{require(binding.channel==operation.channel)}}
    interface Store {
        fun pending():Pending?
        /** Atomic: reserve only if no unresolved operation and id never used. */
        fun reserve(pending:Pending):Boolean
        /** Atomically record terminal evidence and clear exact pending entry. */
        fun settle(pending:Pending,result:Wire.Result):Boolean
        fun terminal(pending:Pending):Wire.Result?
    }
    data class Outbound internal constructor(val peer:String,val request:Wire.Request)
    private data class Attempt(val pending:Pending,val request:Wire.Request,val began:Long,var issued:Boolean=false)
    private var attempt:Attempt?=null
    private fun current(b:Binding)=runCatching{binding()==b}.getOrDefault(false)
    private fun alive(a:Attempt):Boolean=runCatching{val now=clock();current(a.pending.binding)&&now>=a.began&&now-a.began<TIMEOUT_MS}.getOrDefault(false)
    private fun active():Attempt? {val a=attempt?:return null;if(!alive(a)||!runCatching{store.pending()==a.pending}.getOrDefault(false)){attempt=null;return null};return a}
    private fun make(p:Pending,mode:Wire.Mode):Outbound? {
        if(!current(p.binding)||store.pending()!=p)return null
        val now=clock();require(now>=0)
        val r=Wire.Request(p.operation,UUID.randomUUID().toString(),mode)
        attempt=Attempt(p,r,now);return Outbound(p.binding.phone,r)
    }
    @Synchronized fun begin(op:Wire.Operation):Outbound?=try{
        val b=binding()
        if(b==null||op.channel!=b.channel||active()!=null||store.pending()!=null)null
        else {val p=Pending(b,op);if(!store.reserve(p))null else make(p,Wire.Mode.SUBMIT)}
    }catch(_:Exception){null}
    /** Explicit read-only recovery; no mutation is retransmitted after timeout. */
    @Synchronized fun inspect():Outbound?=try{
        if(active()!=null)null else store.pending()?.let{make(it,Wire.Mode.INSPECT)}
    }catch(_:Exception){null}
    /** Adapter must call immediately before sending. No send on old authority. */
    @Synchronized fun payload(o:Outbound):ByteArray?=try{
        val a=active();if(a!=null&&o.peer==a.pending.binding.phone&&o.request==a.request&&store.pending()==a.pending&&!a.issued){a.issued=true;Wire.encode(o.request)}else null
    }catch(_:Exception){null}
    /** Explicit send failure or timeout frees only the attempt, never the order. */
    @Synchronized fun deliveryUncertain(o:Outbound){if(attempt?.request==o.request&&attempt?.pending?.binding?.phone==o.peer)attempt=null}
    @Synchronized fun receive(source:String,path:String,data:ByteArray):Wire.Result?=try{
        val a=active();val r=if(path==Wire.REPLY_PATH)Wire.decodeReply(data)else null
        if(a==null||!a.issued||source!=a.pending.binding.phone||r?.request!=a.request||store.pending()!=a.pending)null
        else {
            attempt=null
            if(r.result==Wire.Result.UNKNOWN)Wire.Result.UNKNOWN
            else if(!current(a.pending.binding)||!store.settle(a.pending,r.result)||store.terminal(a.pending)!=r.result||store.pending()!=null||!current(a.pending.binding))Wire.Result.UNKNOWN
            else r.result
        }
    }catch(_:Exception){attempt=null;Wire.Result.UNKNOWN}
    companion object{const val TIMEOUT_MS=5_000L}
}
