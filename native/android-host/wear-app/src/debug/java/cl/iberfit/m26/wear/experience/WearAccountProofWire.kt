package cl.iberfit.m26.wear.experience

import java.security.AlgorithmParameters
import java.security.KeyFactory
import java.security.MessageDigest
import java.security.PublicKey
import java.security.Signature
import java.security.interfaces.ECPublicKey
import java.security.spec.ECGenParameterSpec
import java.security.spec.ECParameterSpec
import java.security.spec.X509EncodedKeySpec
import java.util.Base64

/** Environment-scoped signed account proof relay. A proof is not a token, capture grant,
 * or consent. No arbitrary client, credential, or URL in the request. */
object WearAccountProofWire {
    const val REQUEST_PATH="/iberfit/account-proof/v1/request"
    const val REPLY_PATH="/iberfit/account-proof/v1/reply"
    const val MAX_BYTES=1024
    const val PROJECT="gjztkdwfmunnzhtvxrsu"
    const val PRODUCTION_PROJECT="pjhmrhejsoofmouedavw"
    fun supported(project:String)=project==PROJECT||project==PRODUCTION_PROJECT
    const val TTL=60_000L
    private val id=Regex("[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}")
    private val lab=setOf("00000000-0000-4000-8000-000000000026","00000000-0000-4000-8000-000000000027")
    internal val hex64=Regex("[0-9a-f]{64}")
    private val hex128=Regex("[0-9a-f]{128}")
    data class Account(val owner:String,val client:String,val session:String,val project:String=PROJECT){
        init{require(supported(project));require(listOf(owner,client,session).all{id.matches(it)&&it !in lab})}
        fun scope()=WearPhoneCommandGate.Scope(owner,client,project)
    }
    data class Envelope(val message:String,val signature:String)
    internal data class Claims(val account:Account,val nonce:String,val issued:Long,val expires:Long)
    private fun fields(raw:ByteArray):List<String>{require(raw.size in 1..MAX_BYTES&&raw.all{it.toInt() in 33..126});return raw.toString(Charsets.US_ASCII).split('|')}
    fun encodeRequest(nonce:String):ByteArray{require(hex64.matches(nonce));return "WA1|Q|$nonce".toByteArray(Charsets.US_ASCII)}
    fun decodeRequest(raw:ByteArray):String?=runCatching{val p=fields(raw);require(p.size==3&&p[0]=="WA1"&&p[1]=="Q"&&hex64.matches(p[2]));p[2]}.getOrNull()
    internal fun parse(e:Envelope,project:String=PROJECT):Claims{
        require(supported(project))
        require(e.message.length in 1..512&&hex128.matches(e.signature))
        val p=e.message.split('|');require(p.size==8&&p[0]=="IBERFIT_NATIVE_BINDING_V1"&&p[1]==project&&hex64.matches(p[5]))
        val issued=p[6].toLong();val expires=p[7].toLong()
        require(issued in 0..8_640_000_000_000_000L-TTL&&expires==issued+TTL&&p[6]==issued.toString()&&p[7]==expires.toString())
        return Claims(Account(p[2],p[3],p[4],project),p[5],issued,expires)
    }
    fun encodeReply(e:Envelope,project:String=PROJECT):ByteArray{parse(e,project);return "WA1|R|${e.message}|${e.signature}".toByteArray(Charsets.US_ASCII).also{require(it.size<=MAX_BYTES)}}
    fun decodeReply(raw:ByteArray,project:String=PROJECT):Envelope?=runCatching{val p=fields(raw);require(p.size==11&&p[0]=="WA1"&&p[1]=="R");Envelope(p.subList(2,10).joinToString("|"),p[10]).also{parse(it,project)}}.getOrNull()
    internal fun hex(b:ByteArray)=b.joinToString(""){"%02x".format(it.toInt() and 255)}
    private fun unhex(s:String)=ByteArray(s.length/2){s.substring(it*2,it*2+2).toInt(16).toByte()}
    /** Build-time pinned key only. No key supplied by peer or WebView. */
    class Verifier private constructor(private val key:PublicKey,val project:String){
        companion object {
            fun pinned(spki:String,pin:String,project:String=PROJECT):Verifier?=runCatching{
                require(supported(project))
                require(spki.length in 1..512&&hex64.matches(pin))
                val raw=Base64.getDecoder().decode(spki);require(hex(MessageDigest.getInstance("SHA-256").digest(raw))==pin)
                val key=KeyFactory.getInstance("EC").generatePublic(X509EncodedKeySpec(raw)) as ECPublicKey
                val p=AlgorithmParameters.getInstance("EC").apply{init(ECGenParameterSpec("secp256r1"))}.getParameterSpec(ECParameterSpec::class.java)
                require(key.params.curve==p.curve&&key.params.generator==p.generator&&key.params.order==p.order&&key.params.cofactor==p.cofactor)
                Verifier(key,project)
            }.getOrNull()
        }
        private fun der(raw:ByteArray):ByteArray{
            fun integer(v:ByteArray):ByteArray{val b=v.dropWhile{it==0.toByte()}.toByteArray().let{if(it.isEmpty())byteArrayOf(0)else it};val n=if(b[0]<0)byteArrayOf(0)+b else b;return byteArrayOf(2,n.size.toByte())+n}
            val body=integer(raw.copyOfRange(0,32))+integer(raw.copyOfRange(32,64));return byteArrayOf(48,body.size.toByte())+body
        }
        internal fun verify(e:Envelope,nonce:String,wall:Long):Claims?=runCatching{
            val c=parse(e,project);require(c.nonce==nonce&&wall>=c.issued&&wall<c.expires)
            require(Signature.getInstance("SHA256withECDSA").run{initVerify(key);update(e.message.toByteArray(Charsets.UTF_8));verify(der(unhex(e.signature)))})
            c
        }.getOrNull()
    }
}
