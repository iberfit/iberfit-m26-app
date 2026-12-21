package cl.iberfit.m26.wear.experience

import java.util.UUID

/** A request to PRESENT a native start confirmation, never a sporting command,
 * permission or receipt. No GPS/service launch is reachable from receive(). */
object WearStartIntent {
    const val REQUEST_PATH="/iberfit/sport-start-intent/v1/request"
    const val REPLY_PATH="/iberfit/sport-start-intent/v1/reply"
    const val MAX_BYTES=256
    const val TTL=30_000L
    const val MIN_INTERVAL=2_000L
    data class Link(val channel:String,val peer:String){init{require(WearSportWire.uuid(channel)&&WearSportWire.peer(peer))}}
    data class Request(val channel:String,val workout:String,val sport:WearSportWire.Sport){init{require(WearSportWire.uuid(channel)&&WearSportWire.uuid(workout)&&channel!=workout)}}
    enum class Status { OFFERED, UNAVAILABLE }
    data class Reply(val request:Request,val status:Status)
    private fun fields(raw:ByteArray):List<String>{require(raw.size in 1..MAX_BYTES&&raw.all{it.toInt() in 33..126});return raw.toString(Charsets.US_ASCII).split('|')}
    private fun bytes(vararg fields:String)=fields.joinToString("|").toByteArray(Charsets.US_ASCII).also{require(it.size<=MAX_BYTES)}
    fun encode(q:Request)=bytes("WSI1","Q",q.channel,q.workout,q.sport.name)
    fun encode(r:Reply)=with(r.request){bytes("WSI1","R",channel,workout,sport.name,r.status.name)}
    fun decodeRequest(raw:ByteArray):Request?=runCatching{val f=fields(raw);require(f.size==5&&f[0]=="WSI1"&&f[1]=="Q");Request(f[2],f[3],WearSportWire.Sport.valueOf(f[4]))}.getOrNull()
    fun decodeReply(raw:ByteArray):Reply?=runCatching{val f=fields(raw);require(f.size==6&&f[0]=="WSI1"&&f[1]=="R");Reply(Request(f[2],f[3],WearSportWire.Sport.valueOf(f[4])),Status.valueOf(f[5]))}.getOrNull()
    data class Offer internal constructor(val link:Link,val request:Request,internal val began:Long)
    class Outbound internal constructor(val peer:String,private val content:ByteArray,private val live:()->Boolean){
        fun payload():ByteArray?=if(runCatching(live).getOrDefault(false))content.copyOf()else null
    }
    /** Serialized session worker only. Only a separate native user gesture may
     * consume an offer. The host must independently revalidate signed identity,
     * visible Activity, selected device and permissions before issuing a grant.
     * No automatic retry. Restart drops offers, never restarts capture. */
    class Phone(private val binding:()->Link?,private val idle:()->Boolean,private val clock:()->Long){
        private var offer:Offer?=null
        private val seen=mutableSetOf<String>()
        private var last=-1L
        private var lastAccepted=-1L
        private var closed=false
        private fun now():Long? {if(closed)return null;val n=clock();if(n<0||n<last){close();return null};last=n;return n}
        private fun available()=runCatching(idle).getOrDefault(false)
        private fun live(o:Offer):Boolean {val n=now()?:return false;return n>=o.began&&n-o.began<TTL&&runCatching{binding()==o.link}.getOrDefault(false)&&available()}
        fun current():Offer? {val o=offer?:return null;if(!live(o)){offer=null;return null};return o}
        fun receive(source:String,path:String,raw:ByteArray):Outbound? {
            if(path!=REQUEST_PATH)return null
            val q=decodeRequest(raw)?:return null
            val b=runCatching(binding).getOrNull()?:return null
            val n=now()?:return null
            if(source!=b.peer||q.channel!=b.channel)return null
            val existing=current()
            // Replay, busy or rate-limited offers cannot replace a visible offer.
            if(existing?.request==q)return Outbound(source,encode(Reply(q,Status.OFFERED))){current()===existing}
            if(existing!=null||q.workout in seen||seen.size>=64||!available()||(lastAccepted>=0&&n-lastAccepted<MIN_INTERVAL))
                return Outbound(source,encode(Reply(q,Status.UNAVAILABLE))){!closed&&runCatching{binding()==b}.getOrDefault(false)}
            seen.add(q.workout);lastAccepted=n
            val next=Offer(b,q,n);offer=next
            return Outbound(source,encode(Reply(q,Status.OFFERED))){current()===next}
        }
        /** Must be called on the session worker only after an actual native UI
         * confirmation of THIS immutable offer. Does not launch anything. */
        fun consumeForNativeGesture(expected:Offer):Request? {
            if(current()!==expected)return null
            offer=null // consume before handoff, even if host subsequently fails
            return expected.request
        }
        fun decline(expected:Offer):Boolean {if(current()!==expected)return false;offer=null;return true}
        fun close(){closed=true;offer=null;seen.clear()}
    }
    /** No durable command is reserved: this is only a proposal, not START.
     * OFFERED never means recording. Only canonical live metrics prove capture. */
    class Watch(private val binding:()->Link?,private val idle:()->Boolean,private val clock:()->Long){
        enum class Phase { WAITING_REPLY, WAITING_PHONE }
        data class View(val request:Request,val phase:Phase)
        private data class Pending(val offer:Offer,var phase:Phase,var issued:Boolean=false)
        private var pending:Pending?=null
        private var last=-1L
        private var lastRequest=-1L
        private var closed=false
        private fun now():Long? {if(closed)return null;val n=clock();if(n<0||n<last){close();return null};last=n;return n}
        private fun active():Pending? {val p=pending?:return null;val n=now()?:return null
            if(n-p.offer.began>=TTL||!runCatching{binding()==p.offer.link&&idle()}.getOrDefault(false)){pending=null;return null};return p}
        fun begin(sport:WearSportWire.Sport):Outbound? {
            val b=runCatching(binding).getOrNull()?:return null;val n=now()?:return null
            if(active()!=null||!runCatching(idle).getOrDefault(false)||(lastRequest>=0&&n-lastRequest<MIN_INTERVAL))return null
            val q=Request(b.channel,UUID.randomUUID().toString(),sport);val p=Pending(Offer(b,q,n),Phase.WAITING_REPLY);pending=p;lastRequest=n
            return Outbound(b.peer,encode(q)){if(active()!==p||p.issued)false else {p.issued=true;true}}
        }
        fun receive(source:String,path:String,raw:ByteArray):Boolean {
            val p=active()?:return false;val r=if(path==REPLY_PATH)decodeReply(raw)else null
            if(!p.issued||source!=p.offer.link.peer||r?.request!=p.offer.request)return false
            if(r.status==Status.OFFERED)p.phase=Phase.WAITING_PHONE else pending=null
            return true
        }
        fun view():View?=active()?.let{View(it.offer.request,it.phase)}
        fun clear(){pending=null}
        fun close(){closed=true;clear()}
    }
}
