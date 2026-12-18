package cl.iberfit.m26.wear.experience

import java.util.UUID
import cl.iberfit.m26.wear.experience.WearPhoneCommandGate as G
import cl.iberfit.m26.wear.experience.WearSportWire as W

/** Exact FINISH receipt lookup; never uses a live sample as a final total. */
object WearFinalSummary {
    const val REQUEST_PATH="/iberfit/sport-summary/v1/request"
    const val REPLY_PATH="/iberfit/sport-summary/v1/reply"
    const val MAX_BYTES=1024
    const val TIMEOUT=5_000L
    data class Totals(val activeMs:Long,val meters:Double?,val meanBpm:Double?,val partial:Boolean){
        init{require(activeMs in 0..21_600_000 && (meters==null||meters.isFinite()&&meters in 0.0..757_050.0) && (meanBpm==null||meanBpm.isFinite()&&meanBpm in 25.0..240.0))}
    }
    data class Query(val key:WearHistoricalWire.Query){init{require(key.old.action==W.Action.FINISH)}}
    data class Reply(val query:Query,val totals:Totals?){init{val s=query.key.old.sport;val speed=when(s){W.Sport.WALKING->4;W.Sport.RUNNING->12;W.Sport.CYCLING->35};require(totals?.meters?.let{it<=speed*(totals.activeMs/1000.0+30)}!=false)}}
    private fun raw(b:ByteArray):String{require(b.size in 1..MAX_BYTES&&b.all{it.toInt() in 33..126});return b.toString(Charsets.US_ASCII)}
    private fun bytes(s:String)=s.toByteArray(Charsets.US_ASCII).also{require(it.size<=MAX_BYTES)}
    fun encode(q:Query)=bytes("WS1|"+raw(WearHistoricalWire.encode(q.key)))
    fun encode(r:Reply)=bytes(raw(encode(r.query))+"|"+(r.totals?.let{listOf(it.activeMs,it.meters?:"-",it.meanBpm?:"-",if(it.partial)1 else 0).joinToString("|") }?:"-"))
    fun decodeQuery(b:ByteArray):Query?=runCatching{val s=raw(b);require(s.startsWith("WS1|"));Query(requireNotNull(WearHistoricalWire.decodeQuery(bytes(s.substring(4)))))}.getOrNull()
    fun decodeReply(b:ByteArray):Reply?=runCatching{
        val f=raw(b).split('|');require(f.size==12||f.size==15)
        val q=requireNotNull(decodeQuery(bytes(f.take(11).joinToString("|"))))
        fun decimal(s:String)=if(s=="-")null else s.toDouble().also{require(it.toString()==s)}
        if(f.size==12){require(f[11]=="-");Reply(q,null)}else{require(f[11].matches(Regex("0|[1-9][0-9]{0,7}"))&&f[14] in setOf("0","1"));Reply(q,Totals(f[11].toLong(),decimal(f[12]),decimal(f[13]),f[14]=="1"))}
    }.getOrNull()
    /** Terminal receipt from the same account, same physical peer and exact operation. */
    data class PhoneBinding(val channel:String,val scope:G.Scope,val peer:String)
    fun matches(entry:G.Entry,b:PhoneBinding,q:Query):Boolean{
        val c=entry.command;val r=entry.receipt?:return false;val o=q.key.old
        return q.key.channel==b.channel&&c.scope==b.scope&&entry.peer==b.peer&&c.operationId==o.id&&c.expectedRevision==o.revision&&c.execution==o.execution&&c.sport.name==o.sport.name&&c.action==G.Action.FINISH&&G.validTerminal(r,c,b.peer)&&r.outcome==G.Outcome.APPLIED&&c.expectedRevision<Long.MAX_VALUE&&r.revision==c.expectedRevision+1
    }
    class Phone(private val binding:()->PhoneBinding?,private val clock:()->Long,private val lookup:(G.Scope,String)->G.Entry?,private val read:(G.Entry,()->Boolean)->Totals?){
        private var last:Long?=null
        fun receive(source:String,path:String,raw:ByteArray):Pair<String,()->ByteArray?>?{
            val q=if(path==REQUEST_PATH)decodeQuery(raw)else null;val b=binding()?:return null;val n=clock()
            if(q==null||source!=b.peer||q.key.channel!=b.channel||n<0||last?.let{n-it in 0 until 2000||n<it}==true)return null
            last=n;var used=false
            fun live()=binding()==b&&clock()-n in 0 until TIMEOUT
            return source to payload@{if(used||!live())return@payload null;used=true
                val totals=runCatching{val e=lookup(b.scope,q.key.old.id)?:return@runCatching null;if(!matches(e,b,q)||!live())null else read(e,::live)}.getOrNull()
                if(!live())null else encode(Reply(q,totals))}
        }
    }
    data class Link(val channel:String,val phone:String)
    class Watch(private val binding:()->Link?,private val clock:()->Long){
        private data class Attempt(val query:Query,val peer:String,val at:Long)
        private var pending:Attempt?=null;private var value:Pair<Query,Totals>?=null;private var last:Long?=null;private var tries=0
        fun clear(){pending=null;value=null;last=null;tries=0}
        fun request(op:W.Operation):Pair<String,()->ByteArray?>?{
            val b=binding()?:return null;val n=clock();if(n<0||op.action!=W.Action.FINISH||value?.first?.key?.let{it.old==op&&it.channel==b.channel}==true||tries>=3||last?.let{n-it<TIMEOUT}==true)return null
            val a=Attempt(Query(WearHistoricalWire.Query(b.channel,op,UUID.randomUUID().toString())),b.phone,n);pending=a;last=n;tries++
            return b.phone to {if(pending===a&&binding()==b&&clock()-n in 0 until TIMEOUT)encode(a.query)else null}
        }
        fun receive(source:String,path:String,raw:ByteArray):Boolean{
            val a=pending?:return false;val b=binding()?:return false;val r=if(path==REPLY_PATH)decodeReply(raw)else null
            if(r==null||r.query!=a.query||source!=a.peer||b.phone!=source||b.channel!=a.query.key.channel||clock()-a.at !in 0 until TIMEOUT)return false
            pending=null;value=r.totals?.let{r.query to it};return true
        }
        fun view(op:W.Operation):Totals?{val b=binding()?:return null;return value?.takeIf{it.first.key.channel==b.channel&&it.first.key.old==op}?.second}
    }
}
