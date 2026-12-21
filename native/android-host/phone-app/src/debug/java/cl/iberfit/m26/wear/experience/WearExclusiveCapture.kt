package cl.iberfit.m26.wear.experience

import java.security.AlgorithmParameters
import java.security.KeyFactory
import java.security.MessageDigest
import java.security.SecureRandom
import java.security.Signature
import java.security.interfaces.ECPublicKey
import java.security.spec.ECGenParameterSpec
import java.security.spec.ECParameterSpec
import java.security.spec.X509EncodedKeySpec
import java.util.Base64

/** Shared phone/watch candidate. No Data Layer identity, no wall-clock trust,
 * no persisted live grant, no fallback to legacy authorization. */
internal object WearExclusiveCapture {
    const val MAX_DURATION=6*60*60*1000L
    const val CHALLENGE_TTL=30_000L
    private val uuid=Regex("[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}")
    private val hex=Regex("[0-9a-f]{64}")
    enum class Side { PHONE, WATCH }
    data class Request(val scope:WearPhoneCommandGate.Scope,val session:String,val device:String,val side:Side,val activity:String,val sport:WearPhoneCommandGate.Sport,val nonce:String){
        init{require(uuid.matches(session)&&uuid.matches(activity)&&hex.matches(device)&&hex.matches(nonce))}
        fun fields()=listOf(scope.project,scope.account,scope.client,session,device,side.name,activity,sport.name,nonce)
    }
    data class Claims(val request:Request,val fence:Long,val issued:Long,val expires:Long){
        init{require(fence>0&&issued in 1..8_640_000_000_000_000L-MAX_DURATION&&expires>issued&&expires-issued<=MAX_DURATION)}
        fun message()=(listOf("IBERFIT_EXCLUSIVE_CAPTURE_V1")+request.fields()+listOf(fence.toString(),issued.toString(),expires.toString())).joinToString("|")
    }
    data class Envelope(val message:String,val signature:String)
    fun sha(raw:ByteArray)=MessageDigest.getInstance("SHA-256").digest(raw).joinToString(""){"%02x".format(it.toInt() and 255)}
    private fun parse(message:String):Claims {
        require(message.length in 1..768&&message.all{it.code in 33..126});val f=message.split('|');require(f.size==13&&f[0]=="IBERFIT_EXCLUSIVE_CAPTURE_V1")
        val r=Request(WearPhoneCommandGate.Scope(f[2],f[3],f[1]),f[4],f[5],Side.valueOf(f[6]),f[7],WearPhoneCommandGate.Sport.valueOf(f[8]),f[9])
        return Claims(r,f[10].toLong(),f[11].toLong(),f[12].toLong()).also{require(it.message()==message)}
    }
    class Verifier private constructor(private val key:ECPublicKey){
        companion object {
            fun pinned(spki:ByteArray,pin:String):Verifier {
                require(spki.size in 1..512&&hex.matches(pin)&&sha(spki)==pin)
                val key=KeyFactory.getInstance("EC").generatePublic(X509EncodedKeySpec(spki)) as ECPublicKey
                val p=AlgorithmParameters.getInstance("EC").apply{init(ECGenParameterSpec("secp256r1"))}.getParameterSpec(ECParameterSpec::class.java)
                require(key.params.curve==p.curve&&key.params.generator==p.generator&&key.params.order==p.order&&key.params.cofactor==p.cofactor)
                return Verifier(key)
            }
        }
        fun verify(e:Envelope,expected:Request):Claims {
            val c=parse(e.message);require(c.request==expected&&e.signature.length in 1..100)
            val raw=Base64.getUrlDecoder().decode(e.signature);require(raw.size in 8..72&&Base64.getUrlEncoder().withoutPadding().encodeToString(raw)==e.signature)
            require(Signature.getInstance("SHA256withECDSA").run{initVerify(key);update(e.message.toByteArray(Charsets.US_ASCII));verify(raw)})
            return c
        }
    }
    interface ReplayFence {
        /** Durable atomic monotonic advance; missing/uncertain store must deny. */
        fun consume(c:Claims):Boolean
        fun owns(c:Claims):Boolean
    }
    class Challenge(scope:WearPhoneCommandGate.Scope,session:String,device:String,side:Side,activity:String,sport:WearPhoneCommandGate.Sport,
        private val elapsed:()->Long,private val current:()->Boolean,random:SecureRandom=SecureRandom()) {
        private val start=elapsed()
        init{require(start in 0..Long.MAX_VALUE-MAX_DURATION&&current())}
        val request=Request(scope,session,device,side,activity,sport,ByteArray(32).also(random::nextBytes).joinToString(""){"%02x".format(it.toInt() and 255)})
        private var used=false
        @Synchronized fun accept(e:Envelope,verifier:Verifier,fence:ReplayFence):Grant {
            check(!used);used=true
            val n=elapsed();require(n>=start&&n-start<CHALLENGE_TTL&&current())
            val c=verifier.verify(e,request);val deadline=start+(c.expires-c.issued)
            require(elapsed() in n until deadline&&current())
            return Grant(c,deadline,n,elapsed,current,fence)
        }
    }
    /** Grant is memory-only and may be claimed exactly once before sensor start.
     * Its deadline never increases; process restart cannot reconstruct it. */
    class Grant internal constructor(val claims:Claims,val deadline:Long,private var last:Long,
        private val elapsed:()->Long,private val current:()->Boolean,private val fence:ReplayFence){
        private var retired=false;private var claimed=false
        private fun live():Boolean=runCatching{val n=elapsed();val ok=!retired&&n>=last&&n<deadline&&current();if(ok)last=n;ok}.getOrDefault(false).also{if(!it)retired=true}
        @Synchronized fun consume():Boolean {
            if(claimed||!live())return false
            claimed=true
            if(!runCatching{fence.consume(claims)&&fence.owns(claims)}.getOrDefault(false)||!live()){retired=true;return false};return true
        }
        @Synchronized fun active():Boolean = claimed&&live()&&runCatching{fence.owns(claims)}.getOrDefault(false).also{if(!it)retired=true}
        @Synchronized fun retire(){retired=true}
    }
}
