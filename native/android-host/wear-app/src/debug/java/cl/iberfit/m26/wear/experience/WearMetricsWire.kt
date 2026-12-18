package cl.iberfit.m26.wear.experience

import cl.iberfit.m26.wear.experience.WearPhoneCommandGate as G

/** Demand-only, read-only, bounded projection. No credentials, coordinates,
 * history, remote writes or cross-device absolute monotonic timestamps. */
object WearMetricsWire {
    const val REQUEST_PATH="/iberfit/sport-metrics/v1/request"
    const val REPLY_PATH="/iberfit/sport-metrics/v1/reply"
    const val MAX_BYTES=512
    const val MIN_INTERVAL=2_000L
    const val TIMEOUT=3_000L
    const val VIEW_AGE=5_000L
    const val PULSE_AGE=10_000L
    data class Query(val channel:String,val nonce:String){init{require(WearSportWire.uuid(channel)&&WearSportWire.uuid(nonce)&&channel!=nonce)}}
    data class Frame(val execution:String,val sport:G.Sport,val phase:G.Phase,val revision:Long,val activeMs:Long,
        val meters:Double?,val bpm:Int?,val pulseAgeMs:Long?,val partial:Boolean,val pending:Boolean){
        init {
            require(WearSportWire.uuid(execution)&&phase in setOf(G.Phase.RUNNING,G.Phase.PAUSED)&&revision in 1 until Long.MAX_VALUE&&activeMs in 0..21_600_000)
            val speed=when(sport){G.Sport.WALKING->4;G.Sport.RUNNING->12;G.Sport.CYCLING->35}
            require(meters==null||meters.isFinite()&&meters in 0.0..(speed*(activeMs/1000.0+30)))
            require((bpm==null)==(pulseAgeMs==null))
            require(bpm==null||(phase==G.Phase.RUNNING&&bpm in 25..240&&pulseAgeMs!! in 0..PULSE_AGE))
        }
    }
    data class Reply(val query:Query,val frame:Frame?)
    private fun encodeFields(f:List<String>)=f.joinToString("|").toByteArray(Charsets.US_ASCII).also{require(it.size<=MAX_BYTES)}
    private fun fields(raw:ByteArray):List<String>{require(raw.size in 1..MAX_BYTES&&raw.all{it.toInt() in 33..126});return raw.toString(Charsets.US_ASCII).split('|')}
    private fun number(s:String):Long{require(s.matches(Regex("0|[1-9][0-9]{0,18}")));return s.toLong()}
    private fun flag(s:String):Boolean{require(s=="0"||s=="1");return s=="1"}
    private fun Boolean.bit()=if(this) "1" else "0"
    fun encode(q:Query)=encodeFields(listOf("WM1","Q",q.channel,q.nonce))
    fun encode(r:Reply)=encodeFields(listOf("WM1","R",r.query.channel,r.query.nonce)+(r.frame?.let{f->listOf(f.execution,f.sport.name,f.phase.name,f.revision.toString(),f.activeMs.toString(),f.meters?.toString()?:"-",f.bpm?.toString()?:"-",f.pulseAgeMs?.toString()?:"-",f.partial.bit(),f.pending.bit())}?:listOf("-")))
    fun decodeQuery(raw:ByteArray):Query?=runCatching{val f=fields(raw);require(f.size==4&&f[0]=="WM1"&&f[1]=="Q");Query(f[2],f[3])}.getOrNull()
    fun decodeReply(raw:ByteArray):Reply?=runCatching{
        val f=fields(raw);require(f[0]=="WM1"&&f[1]=="R");val q=Query(f[2],f[3]);if(f.size==5&&f[4]=="-")Reply(q,null)else{
            require(f.size==14);val m=f[9].takeUnless{it=="-"}?.toDouble();require(m==null||m.toString()==f[9]);
            val bpm=f[10].takeUnless{it=="-"}?.let{number(it).also{v->require(v<=240)}.toInt()}
            Reply(q,Frame(f[4],G.Sport.valueOf(f[5]),G.Phase.valueOf(f[6]),number(f[7]),number(f[8]),m,bpm,f[11].takeUnless{it=="-"}?.let(::number),flag(f[12]),flag(f[13])))
        }
    }.getOrNull()
}
