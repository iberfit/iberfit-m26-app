package cl.iberfit.m26.wear.experience

import cl.iberfit.m26.wear.experience.WearPhoneCommandGate as Gate
import cl.iberfit.m26.wear.experience.WearSportWire as Wire

/** No Engine, reserve, settle or mutation dependency. Only a previously
 * persisted terminal receipt is publishable. Trusted phone recovery remains
 * the only way to settle an unresolved historical phone entry. */
class WearHistoricalPhone(private val binding:()->WearSportPhoneRouter.Binding?,
    private val authorized:(WearSportPhoneRouter.Binding)->Boolean,
    private val readReceipt:(Gate.Scope,String)->Gate.Entry?) {
    class Outbound internal constructor(val peer:String,private val reply:WearHistoricalWire.Reply,private val live:()->Boolean){
        fun payload():ByteArray?=if(live())WearHistoricalWire.encode(reply)else null
    }
    private fun current(b:WearSportPhoneRouter.Binding)=runCatching{binding()==b&&authorized(b)&&binding()==b}.getOrDefault(false)
    @Synchronized fun receive(source:String,path:String,raw:ByteArray):Outbound? {
        if(path!=WearHistoricalWire.REQUEST_PATH||!Wire.peer(source))return null
        val q=WearHistoricalWire.decodeQuery(raw)?:return null
        val b=runCatching(binding).getOrNull()?:return null
        if(source!=b.peer||q.channel!=b.channel||!current(b))return null
        val o=q.old
        val result=runCatching {
            val e=readReceipt(b.scope,o.id)?:return@runCatching Wire.Result.UNKNOWN
            val c=e.command;val r=e.receipt?:return@runCatching Wire.Result.UNKNOWN
            // Old lease/channel are never substituted into a new command.
            if(c.scope!=b.scope||e.peer!=source||c.operationId!=o.id||c.expectedRevision!=o.revision||
                c.action.name!=o.action.name||c.execution!=o.execution||c.sport.name!=o.sport.name||
                !Gate.validTerminal(r,c,source))return@runCatching Wire.Result.UNKNOWN
            when(r.outcome){Gate.Outcome.APPLIED->Wire.Result.APPLIED;Gate.Outcome.REJECTED->Wire.Result.REJECTED;else->Wire.Result.UNKNOWN}
        }.getOrDefault(Wire.Result.UNKNOWN)
        if(!current(b))return null
        return Outbound(source,WearHistoricalWire.Reply(q,result)){current(b)}
    }
}
