package cl.iberfit.m26.phone

import cl.iberfit.m26.wear.experience.WearAccountProofWire
import cl.iberfit.m26.wear.experience.WearSportWire
import java.util.concurrent.atomic.AtomicBoolean

/** Dormant native relay, serialized non-main worker. The host's issuer must
 * use the existing authenticated phone-side issuer (exact {clientId,challenge})
 * and return only its signed envelope. No JWT or private key crosses the lane.
 * The callback is not implemented/mounted here. */
internal class WearPhoneAccountProofRelay(private val verifier:Connected360NativeAccountBinding,
    receipt:Connected360NativeAccountBinding.Lease,private val pin:WearAccountProofWire.Verifier,
    private val chosen:()->String?,private val eligible:()->Boolean,private val elapsed:()->Long,private val wall:()->Long,
    private val issue:(clientId:String,challenge:String)->WearAccountProofWire.Envelope?){
    private val seed=receipt
    private val peer=runCatching(chosen).getOrNull()?.takeIf(WearSportWire::peer)
    private val retired=AtomicBoolean(false)
    private val busy=AtomicBoolean(false)
    private val seen=LinkedHashMap<String,Long>() // worker only, bounded
    private var last=-1L
    fun retire(){retired.set(true)}
    private fun live(source:String):Connected360NativeAccountBinding.Lease? {
        if(source!=peer||retired.get())return null
        val result=runCatching{if(eligible()&&chosen()==peer)verifier.currentLinkReceipt(seed)else null}.getOrNull()
        if(result==null){retire();return null}
        return result.takeUnless{retired.get()}
    }
    private fun now():Long?=runCatching{val n=elapsed();require(n>=0&&n>=last&&n<=Long.MAX_VALUE-60_000L);last=n;n}.getOrNull()
    class Reply internal constructor(val peer:String,private val envelope:WearAccountProofWire.Envelope,private val project:String,private val live:()->Boolean){
        private val used=AtomicBoolean(false)
        fun payload():ByteArray?=if(used.compareAndSet(false,true)&&runCatching(live).getOrDefault(false))WearAccountProofWire.encodeReply(envelope,project)else null
    }
    fun receive(source:String,path:String,raw:ByteArray):Reply?{
        if(path!=WearAccountProofWire.REQUEST_PATH||!WearSportWire.peer(source)||!busy.compareAndSet(false,true))return null
        try{
            val nonce=WearAccountProofWire.decodeRequest(raw)?:return null
            val before=live(source)?:return null
            val n=now()?:run{retire();return null}
            seen.entries.removeAll{n-it.value>=60_000L}
            if(nonce in seen||seen.size>=64)return null
            // Reserve before network, even on failure. A fresh challenge is required.
            seen[nonce]=n
            val e=runCatching{issue(before.clientId,nonce)}.getOrNull()?:return null
            val c=pin.verify(e,nonce,runCatching(wall).getOrNull()?:return null)?:return null
            val a=WearAccountProofWire.Account(before.ownerId,before.clientId,before.sessionId,before.projectRef)
            if(c.account!=a||before.projectRef!=pin.project)return null
            val end=now()?:run{retire();return null}
            if(end-n>=15_000L||live(source)==null)return null
            return Reply(source,e,before.projectRef){live(source)!=null&&pin.verify(e,nonce,wall())?.account==a&&elapsed().let{it>=end&&it-n<15_000L}}
        }finally{busy.set(false)}
    }
}
