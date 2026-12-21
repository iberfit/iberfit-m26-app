package cl.iberfit.m26.wear.experience

import cl.iberfit.m26.phone.Connected360AthleticQaCore as Core
import cl.iberfit.m26.phone.Connected360AthleticQaCodec as Codec
import java.security.AlgorithmParameters
import java.security.KeyFactory
import java.security.Signature
import java.security.interfaces.ECPublicKey
import java.security.spec.ECGenParameterSpec
import java.security.spec.ECParameterSpec
import java.security.spec.X509EncodedKeySpec
import java.util.Base64

/** Exact canonical record, original signed grant, device-bound terminal evidence,
 * and independently signed server receipt. No raw routes or credentials. */
internal object WearAutonomousTransfer {
    private val hex=Regex("[0-9a-f]{64}")
    private val b64=Base64.getUrlEncoder().withoutPadding()
    fun encode(raw:ByteArray)=b64.encodeToString(raw)
    fun decode(s:String,max:Int):ByteArray {
        require(s.length in 1..(max*4/3+4));val raw=Base64.getUrlDecoder().decode(s)
        require(raw.size in 1..max&&encode(raw)==s);return raw
    }
    fun digest(s:String)=WearExclusiveCapture.sha(s.toByteArray(Charsets.US_ASCII))
    data class Signed(val message:String,val signature:String) {
        init { require(message.length in 1..4096&&message.all{it.code in 33..126}&&signature.length in 1..100) }
    }
    class Verifier private constructor(private val key:ECPublicKey) {
        companion object {
            fun pinned(spki:ByteArray,pin:String):Verifier {
                require(spki.size in 1..512&&hex.matches(pin)&&WearExclusiveCapture.sha(spki)==pin)
                val key=KeyFactory.getInstance("EC").generatePublic(X509EncodedKeySpec(spki)) as ECPublicKey
                val p=AlgorithmParameters.getInstance("EC").apply{init(ECGenParameterSpec("secp256r1"))}.getParameterSpec(ECParameterSpec::class.java)
                require(key.params.curve==p.curve&&key.params.generator==p.generator&&key.params.order==p.order&&key.params.cofactor==p.cofactor)
                return Verifier(key)
            }
        }
        fun verify(value:Signed,expected:String) {
            require(value.message==expected)
            val raw=decode(value.signature,72);require(raw.size>=8)
            require(Signature.getInstance("SHA256withECDSA").run{initVerify(key);update(expected.toByteArray(Charsets.US_ASCII));verify(raw)})
        }
    }
    fun request(e:WearExclusiveCapture.Envelope):WearExclusiveCapture.Request {
        require(e.message.length in 1..768&&e.message.all{it.code in 33..126});val f=e.message.split('|')
        require(f.size==13&&f[0]=="IBERFIT_EXCLUSIVE_CAPTURE_V1")
        return WearExclusiveCapture.Request(WearPhoneCommandGate.Scope(f[2],f[3],f[1]),f[4],f[5],WearExclusiveCapture.Side.valueOf(f[6]),f[7],WearPhoneCommandGate.Sport.valueOf(f[8]),f[9])
    }
    fun claims(e:WearExclusiveCapture.Envelope,issuer:WearExclusiveCapture.Verifier)=issuer.verify(e,request(e))
    data class Payload(val grant:WearExclusiveCapture.Envelope,val record:String,val terminal:Signed) {
        init { require(record.length in 1..1024) }
        fun recordValue():Core.Record {
            val raw=decode(record,768);val j=Codec.decode(raw)
            require(j.current==null&&j.history.size==1&&Codec.encode(j).contentEquals(raw));return j.history.single()
        }
        fun expectedTerminal():String = "IBERFIT_${request(grant).side.name}_TERMINAL_V1|${digest(grant.message)}|${digest(record)}|STOPPED_RETIRED_FINISHED"
        fun expectedReceipt():String = "IBERFIT_CANONICAL_IMPORT_V1|${digest(grant.message)}|${digest(record)}|${digest(terminal.message)}|COMMITTED_CLOSED"
        fun validate(issuer:WearExclusiveCapture.Verifier,device:Verifier):WearExclusiveCapture.Claims {
            val c=claims(grant,issuer);val r=recordValue();require(r.id==c.request.activity&&r.sport.name==c.request.sport.name)
            require(r.state==Core.State.FINISHED&&r.endedEpochMs!=null&&r.startedEpochMs<=8640000000000000L&&r.endedEpochMs<=8640000000000000L)
            require(r.meters==0.0||r.fixes>=2);if(c.request.side==WearExclusiveCapture.Side.WATCH)require(r.pulse.count==r.pulse.wearCount)
            device.verify(terminal,expectedTerminal());return c
        }
    }
    fun make(e:WearExclusiveCapture.Envelope,r:Core.Record,sign:(String)->Signed):Payload {
        require(r.state==Core.State.FINISHED);val bytes=encode(Codec.encode(Codec.Journal(history=listOf(r))))
        val message="IBERFIT_${request(e).side.name}_TERMINAL_V1|${digest(e.message)}|${digest(bytes)}|STOPPED_RETIRED_FINISHED"
        return Payload(e,bytes,sign(message))
    }
    /** Receipt is meaningful only after the exact canonical row and reservation
     * closure commit in one transaction. An HTTP status / relay ACK is not proof. */
    class Receipt private constructor(val payload:Payload,val signed:Signed) {
        companion object {
            fun verify(p:Payload,s:Signed,v:Verifier):Receipt {v.verify(s,p.expectedReceipt());return Receipt(p,s)}
        }
    }
}
