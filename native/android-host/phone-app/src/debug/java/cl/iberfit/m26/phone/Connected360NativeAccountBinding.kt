package cl.iberfit.m26.phone

import java.security.MessageDigest
import java.security.KeyFactory
import java.security.spec.X509EncodedKeySpec
import java.util.Base64
import java.security.PublicKey
import java.security.SecureRandom
import java.security.Signature
import java.security.interfaces.ECPublicKey
import java.security.AlgorithmParameters
import java.security.spec.ECGenParameterSpec
import java.security.spec.ECParameterSpec

/** QA candidate. Key must come from a trusted native build configuration,
 * never from a WebView message. Does not register a bridge or start a sensor. */
internal class Connected360NativeAccountBinding(
    private val trustedKey: PublicKey,
    private val wallMs: () -> Long,
    private val elapsedMs: () -> Long,
    private val random: SecureRandom = SecureRandom(),
    private val projectRef: String = PROJECT,
) {
    companion object {
        private const val PROJECT = "gjztkdwfmunnzhtvxrsu"
        private const val PRODUCTION_PROJECT = "pjhmrhejsoofmouedavw"
        private const val TTL = 60_000L
        private const val CHALLENGE_TTL = 90_000L
        private val uuid = Regex("[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}")
        private val hex64 = Regex("[0-9a-f]{64}")
        private val hex128 = Regex("[0-9a-f]{128}")
        private val lab = setOf("00000000-0000-4000-8000-000000000026", "00000000-0000-4000-8000-000000000027")
        private fun hex(bytes: ByteArray) = bytes.joinToString("") { "%02x".format(it.toInt() and 255) }
        private fun unhex(s: String) = ByteArray(s.length/2) { s.substring(it*2,it*2+2).toInt(16).toByte() }
        fun pinnedKey(spki: String, sha256: String): PublicKey? = runCatching {
            require(spki.length in 1..512 && hex64.matches(sha256))
            val encoded = Base64.getDecoder().decode(spki)
            require(hex(MessageDigest.getInstance("SHA-256").digest(encoded)) == sha256)
            KeyFactory.getInstance("EC").generatePublic(X509EncodedKeySpec(encoded))
        }.getOrNull()
        // WebCrypto ES256 returns fixed-width r||s. Android/JCA verifies DER.
        private fun der(raw: ByteArray): ByteArray {
            fun integer(v: ByteArray): ByteArray {
                val b=v.dropWhile { it==0.toByte() }.toByteArray().let { if(it.isEmpty()) byteArrayOf(0) else it }
                val positive=if(b[0]<0) byteArrayOf(0)+b else b
                return byteArrayOf(2,positive.size.toByte())+positive
            }
            val body=integer(raw.copyOfRange(0,32))+integer(raw.copyOfRange(32,64))
            return byteArrayOf(0x30,body.size.toByte())+body
        }
    }
    init {
        require(projectRef == PROJECT || projectRef == PRODUCTION_PROJECT)
        val key=trustedKey as? ECPublicKey ?: error("CL360_BINDING_KEY")
        val p=AlgorithmParameters.getInstance("EC").apply { init(ECGenParameterSpec("secp256r1")) }.getParameterSpec(ECParameterSpec::class.java)
        require(key.params.curve==p.curve&&key.params.generator==p.generator&&key.params.order==p.order&&key.params.cofactor==p.cofactor)
    }
    internal class Lease internal constructor(val projectRef:String,val ownerId:String,val clientId:String,val sessionId:String,internal val untilElapsed:Long,internal val fromElapsed:Long, internal val continuity:Any=Any()) {
        // Session renewal must not create a new journal or a second copy.
        val namespace:String = "athletic-account-v1-"+hex(MessageDigest.getInstance("SHA-256").digest("IBERFIT|athletic-account|v1|$projectRef|$ownerId|$clientId".toByteArray(Charsets.UTF_8)))
    }
    private data class Pending(val nonce:String,val started:Long,val previous:Lease?=null)
    private var pending:Pending?=null
    private var lease:Lease?=null
    @Synchronized fun begin():String {
        retire()
        val n=elapsedMs();require(n in 0..Long.MAX_VALUE-CHALLENGE_TTL)
        return hex(ByteArray(32).also(random::nextBytes)).also { pending=Pending(it,n) }
    }
    /** An explicit overlapping challenge does not revoke the old proof. The
     * old monotonic deadline is unchanged; it is never an offline grant. */
    @Synchronized fun beginRenewal(previous:Lease):String {
        check(isCurrent(previous)) { "CL360_BINDING_RENEWAL_EXPIRED" }
        val n=elapsedMs();require(n in previous.fromElapsed until previous.untilElapsed)
        return hex(ByteArray(32).also(random::nextBytes)).also { pending=Pending(it,n,previous) }
    }
    @Synchronized fun accept(message:String,signature:String):Lease = acceptInternal(null,message,signature)
    @Synchronized fun acceptRenewal(previous:Lease,message:String,signature:String):Lease = acceptInternal(previous,message,signature)
    private fun acceptInternal(previous:Lease?,message:String,signature:String):Lease {
        val challenge=pending ?: error("CL360_BINDING_NO_CHALLENGE")
        pending=null
        try {
        check(challenge.previous === previous) { "CL360_BINDING_RENEWAL_MISMATCH" }
        if(previous!=null) check(isCurrent(previous))
        else lease=null
        val e=elapsedMs();val w=wallMs()
        require(e>=challenge.started&&e-challenge.started<CHALLENGE_TTL&&e<=Long.MAX_VALUE-TTL)
        require(w in 0..8_640_000_000_000_000L&&message.length in 1..512&&hex128.matches(signature))
        val fields=message.split('|');require(fields.size==8)
        val (version,project,owner,client,session)=fields; val nonce=fields[5]
        require(version=="IBERFIT_NATIVE_BINDING_V1"&&project==projectRef&&listOf(owner,client,session).all { uuid.matches(it)&&it !in lab }&&hex64.matches(nonce)&&nonce==challenge.nonce)
        val issued=fields[6].toLong();val expires=fields[7].toLong()
        require(issued in 0..8_640_000_000_000_000L-TTL&&expires==issued+TTL&&fields[6]==issued.toString()&&fields[7]==expires.toString())
        // No future-dated ticket; monotonic deadline prevents wall-clock rollback extending access.
        require(issued<=w&&w<expires)
        val verified=Signature.getInstance("SHA256withECDSA").run { initVerify(trustedKey);update(message.toByteArray(Charsets.UTF_8));verify(der(unhex(signature))) }
        require(verified) { "CL360_BINDING_SIGNATURE" }
        if(previous!=null) {
            require(project==previous.projectRef&&owner==previous.ownerId&&client==previous.clientId&&session==previous.sessionId)
            check(isCurrent(previous)) { "CL360_BINDING_RENEWAL_GAP" }
        }
        val next=Lease(project,owner,client,session,e+(expires-w),e,previous?.continuity ?: Any())
        val end=elapsedMs()
        require(end in next.fromElapsed until next.untilElapsed)
        if(previous!=null) require(end in previous.fromElapsed until previous.untilElapsed)
        lease=next
        return next
        } catch (failure:Exception) {
            retire() // Invalid or discontinuous responses never preserve authority.
            throw failure
        }
    }
    /** Separate domain: never issues or extends a normal account receipt. */
    @Synchronized internal fun verifyOfflineCaptureSignature(value:Lease,message:String,signature:String):Boolean {
        if (projectRef != PROJECT || !isCurrent(value) || !message.startsWith("IBERFIT_OFFLINE_CAPTURE_V1|") ||
            message.length !in 1..512 || !hex128.matches(signature)) return false
        val verified=runCatching { Signature.getInstance("SHA256withECDSA").run {
            initVerify(trustedKey);update(message.toByteArray(Charsets.UTF_8));verify(der(unhex(signature)))
        } }.getOrDefault(false)
        return verified && isCurrent(value)
    }
    @Synchronized fun isCurrent(value:Lease):Boolean {
        val now=elapsedMs()
        if(lease!==value)return false
        if(now<value.fromElapsed||now>=value.untilElapsed){retire();return false}
        return true
    }
    /** Capture-only continuity across overlapping signed renewals. History,
     * cipher and new admission still require the exact current receipt. A fresh
     * begin(), expiry, or retirement destroys this lineage even for same IDs. */
    @Synchronized internal fun isContinuous(value:Lease):Boolean {
        val current=lease ?: return false
        return current.continuity === value.continuity && isCurrent(current)
    }
    /** Native link-only receipt lookup. This is not a capture grant or a
     * credential source. Each replacement must have passed acceptRenewal,
     * which verifies signature, scope, overlap and monotonic deadline. */
    @Synchronized internal fun currentLinkReceipt(previous:Lease):Lease? {
        val current=lease ?: return null
        if(current.continuity !== previous.continuity || current.projectRef!=previous.projectRef ||
            current.ownerId!=previous.ownerId || current.clientId!=previous.clientId || current.sessionId!=previous.sessionId) return null
        return current.takeIf { isCurrent(it) }
    }
    @Synchronized fun retire(){pending=null;lease=null}
    // Exposed only to account-scoped storage. No fallback to the fixed QA journal.
    fun cipher(value:Lease,keys:Connected360FreeActivityNativeCipher.Keys, authority:()->Boolean={true}):Connected360FreeActivityNativeCipher {
        check(isCurrent(value) && authority())
        return Connected360FreeActivityNativeCipher(value.projectRef,value.ownerId,value.clientId,keys){isCurrent(value) && authority()}
    }
}
