package cl.iberfit.m26.wear.experience

import cl.iberfit.m26.wear.experience.WearPhoneCommandGate as Gate
import cl.iberfit.m26.wear.experience.WearSportWire as Wire

/** Call only from a bounded serialized phone worker. The host supplies the
 * independently verified current bilateral binding and canonical engine.
 * source must be MessageEvent.sourceNodeId, never a payload field. */
class WearSportPhoneRouter(private val binding:()->Binding?,private val authority:()->Gate.Authority?,
    private val journal:(Binding)->Gate.Journal,private val engine:(Binding)->Gate.Engine,private val clock:()->Long){
    data class Binding(val channel:String,val scope:Gate.Scope,val lease:String,val peer:String){
        init{require(Wire.uuid(channel)&&Wire.peer(peer)&&lease.isNotBlank()&&lease.length<=200&&lease.none(Char::isISOControl))}
    }
    class Outbound internal constructor(val peer:String,private val reply:Wire.Reply,private val live:()->Boolean){
        /** Recheck immediately before the adapter calls sendMessage. */
        fun payload():ByteArray?=if(live())Wire.encode(reply)else null
    }
    private fun current(b:Binding):Gate.Authority?=runCatching{
        val a=authority();val now=clock()
        a?.takeIf{binding()==b&&it.scope==b.scope&&it.lease==b.lease&&it.peer==b.peer&&now>=it.observedAt&&now-it.observedAt<=Gate.MAX_AGE_MS}
    }.getOrNull()
    @Synchronized fun receive(source:String,path:String,data:ByteArray):Outbound? {
        if(path!=Wire.REQUEST_PATH||!Wire.peer(source))return null
        val request=Wire.decodeRequest(data)?:return null
        val b=runCatching{binding()}.getOrNull()?:return null
        val op=request.operation
        if(source!=b.peer||op.channel!=b.channel||current(b)==null)return null
        val c=Gate.Command(op.id,b.scope,b.lease,op.revision,Gate.Action.valueOf(op.action.name),op.execution,Gate.Sport.valueOf(op.sport.name))
        val outcome=try{
            val gate=Gate({current(b)},journal(b),engine(b),clock)
            when(request.mode){Wire.Mode.SUBMIT->gate.submit(c,source);Wire.Mode.INSPECT->gate.reconcile(c,source)}
        }catch(_:Exception){Gate.Outcome.UNKNOWN}
        if(current(b)==null)return null
        // A transport-level block is not a durable rejection: never unlock on it.
        val result=when(outcome){Gate.Outcome.APPLIED->Wire.Result.APPLIED;Gate.Outcome.REJECTED->Wire.Result.REJECTED;else->Wire.Result.UNKNOWN}
        return Outbound(source,Wire.Reply(request,result)){current(b)!=null}
    }
}
