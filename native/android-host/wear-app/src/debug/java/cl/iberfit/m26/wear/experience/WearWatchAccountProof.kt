package cl.iberfit.m26.wear.experience

import java.security.SecureRandom

/** Watch-side QA gate. The host supplies independent local device consent and
 * lifecycle state. Initial verified offer is NOT active until a native gesture
 * approves its exact account. No receipt, nonce or session persisted. */
class WearWatchAccountProof(private val verifier:WearAccountProofWire.Verifier,private val wall:()->Long,
    private val elapsed:()->Long,private val chosen:()->String?,private val eligible:()->Boolean,
    private val consented: (String,WearAccountProofWire.Account)->Boolean,
    private val random:SecureRandom=SecureRandom()){
    class Offer internal constructor(val peer:String,val account:WearAccountProofWire.Account,internal val start:Long,internal val until:Long)
    private data class Pending(val peer:String,val nonce:String,val began:Long,val previous:Offer?,var issued:Boolean=false)
    private var pending:Pending?=null
    private var offer:Offer?=null
    private var active:Offer?=null
    private var last=-1L
    private fun clock():Long?=runCatching{val now=elapsed();require(now>=0&&now>=last&&now<=Long.MAX_VALUE-WearAccountProofWire.TTL);last=now;now}.getOrNull()
    private fun permitted(peer:String)=runCatching{eligible()&&chosen()==peer}.getOrDefault(false)
    private fun approved(o:Offer)=runCatching{consented(o.peer,o.account)}.getOrDefault(false)
    private fun live(o:Offer,n:Long)=n in o.start until o.until&&permitted(o.peer)
    @Synchronized fun retire(){pending=null;offer=null;active=null}
    private fun clean():Long?{
        val n=clock()?:run{retire();return null}
        val a=active;if(a!=null&&(!live(a,n)||!approved(a))){retire();return null}
        val o=offer;if(o!=null&&!live(o,n))offer=null
        val p=pending;if(p!=null&&(!permitted(p.peer)||n-p.began>=15_000L||p.previous!=null&&active!==p.previous))pending=null
        return n
    }
    /** Returns a single-use supplier, checked again at dispatch. Renewal only
     * while prior proof and local consent are live; no silent identity switch. */
    @Synchronized fun begin(peer:String,renew:Boolean=false): (()->ByteArray?)?{
        val n=clean()?:return null
        if(!WearSportWire.peer(peer)||!permitted(peer)||pending!=null||offer!=null)return null
        val previous=active
        if(renew!=(previous!=null)||previous!=null&&(previous.peer!=peer||previous.until-n>30_000L))return null
        val p=Pending(peer,WearAccountProofWire.hex(ByteArray(32).also(random::nextBytes)),n,previous);pending=p
        return {synchronized(this){if(clean()==null||pending!==p||p.issued)null else{p.issued=true;WearAccountProofWire.encodeRequest(p.nonce)}}}
    }
    @Synchronized fun receive(source:String,path:String,raw:ByteArray):Offer?{
        val n=clean()?:return null;val p=pending?:return null
        if(source!=p.peer||path!=WearAccountProofWire.REPLY_PATH||!p.issued)return null
        val e=WearAccountProofWire.decodeReply(raw,verifier.project)?:return null
        val w=runCatching(wall).getOrNull()?:return null
        val c=verifier.verify(e,p.nonce,w)?:return null
        val after=clean()?:return null
        if(pending!==p||after-p.began>=15_000L)return null
        // Subtract local verification latency. Wall-clock changes cannot extend
        // the resulting monotonic deadline. No acceptance across expiry gaps.
        val remaining=c.expires-w-(after-n);if(remaining<=0)return null
        pending=null
        val next=Offer(p.peer,c.account,after,after+remaining)
        if(p.previous!=null){
            if(active!==p.previous||c.account!=p.previous.account||!approved(next)){retire();return null}
            active=next;return next
        }
        offer=next;return next
    }
    /** Native host must first establish independently trusted local consent for
     * exactly this peer/account. A received packet alone cannot call this. */
    @Synchronized fun activate(value:Offer):Boolean{
        val n=clean()?:return false
        if(offer!==value||!live(value,n)||!approved(value))return false
        offer=null;active=value;return true
    }
    @Synchronized fun current():WearAccountProofWire.Account?{clean();return active?.account}
    @Synchronized fun candidate():Offer?{clean();return offer}
}
