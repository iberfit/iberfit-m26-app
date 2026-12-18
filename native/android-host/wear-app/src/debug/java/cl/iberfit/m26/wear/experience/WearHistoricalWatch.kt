package cl.iberfit.m26.wear.experience

import java.util.UUID
import cl.iberfit.m26.wear.experience.WearSportWire as Wire
import cl.iberfit.m26.wear.experience.WearSportWatchLane as Lane

/** Must be assembled with CP06 journal for independently authenticated scope.
 * The selected node/link alone cannot supply scope. This lane never sends SUBMIT. */
class WearHistoricalWatch(private val scope:WearPhoneCommandGate.Scope,
    private val binding:()->Lane.Binding?,private val authorized:(WearPhoneCommandGate.Scope,Lane.Binding)->Boolean,
    private val store:Lane.Store,private val clock:()->Long){
    data class Outbound internal constructor(val peer:String,val query:WearHistoricalWire.Query)
    private data class Attempt(val binding:Lane.Binding,val pending:Lane.Pending,val query:WearHistoricalWire.Query,val began:Long,var issued:Boolean=false)
    private var attempt:Attempt?=null
    private fun current(b:Lane.Binding)=runCatching{binding()==b&&authorized(scope,b)&&binding()==b}.getOrDefault(false)
    private fun active():Attempt? {
        val a=attempt?:return null
        val live=runCatching{val n=clock();n>=a.began&&n-a.began<Lane.TIMEOUT_MS&&current(a.binding)}.getOrDefault(false)
        if(!live){attempt=null;return null};return a
    }
    @Synchronized fun inspect():Outbound?=runCatching {
        if(active()!=null)return@runCatching null
        val b=binding()?:return@runCatching null
        if(!current(b))return@runCatching null
        val p=store.pending()?:return@runCatching null
        if(p.binding.phone!=b.phone||!current(b))return@runCatching null
        val q=WearHistoricalWire.Query(b.channel,p.operation,UUID.randomUUID().toString())
        val now=clock();require(now>=0)
        attempt=Attempt(b,p,q,now);Outbound(b.phone,q)
    }.getOrNull()
    @Synchronized fun payload(o:Outbound):ByteArray?=runCatching {
        val a=active()?:return@runCatching null
        if(a.issued||o.peer!=a.binding.phone||o.query!=a.query||store.pending()!=a.pending||!current(a.binding))return@runCatching null
        a.issued=true;WearHistoricalWire.encode(a.query)
    }.getOrNull()
    @Synchronized fun deliveryUncertain(o:Outbound){if(attempt?.query==o.query&&attempt?.binding?.phone==o.peer)attempt=null}
    @Synchronized fun receive(source:String,path:String,raw:ByteArray):Wire.Result?=runCatching {
        val a=active()?:return@runCatching null
        val r=if(path==WearHistoricalWire.REPLY_PATH)WearHistoricalWire.decodeReply(raw)else null
        if(!a.issued||source!=a.binding.phone||r?.query!=a.query||store.pending()!=a.pending||!current(a.binding))return@runCatching null
        attempt=null
        if(r.result==Wire.Result.UNKNOWN)return@runCatching Wire.Result.UNKNOWN
        if(!store.settle(a.pending,r.result)||store.terminal(a.pending)!=r.result||store.pending()!=null||!current(a.binding))Wire.Result.UNKNOWN else r.result
    }.getOrElse{attempt=null;Wire.Result.UNKNOWN}
}
