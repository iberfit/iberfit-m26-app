package cl.iberfit.m26.wear.experience

import org.junit.Assert.*
import org.junit.Test
import java.security.KeyPairGenerator
import java.security.MessageDigest
import java.security.Signature
import java.security.spec.ECGenParameterSpec
import java.util.Base64

class WearProductionProofIsolationTest {
    private val owner = "11111111-1111-4111-8111-111111111111"
    private val client = "22222222-2222-4222-8222-222222222222"
    private val session = "33333333-3333-4333-8333-333333333333"
    private val nonce = "a".repeat(64)
    private val now = 1700000000000L
    private fun key() = KeyPairGenerator.getInstance("EC").apply { initialize(ECGenParameterSpec("secp256r1")) }.generateKeyPair()
    private fun hex(b:ByteArray)=b.joinToString("") { "%02x".format(it.toInt() and 255) }
    private fun signed(pair:java.security.KeyPair,project:String):WearAccountProofWire.Envelope {
        val message="IBERFIT_NATIVE_BINDING_V1|$project|$owner|$client|$session|$nonce|$now|${now+60000}"
        val der=Signature.getInstance("SHA256withECDSA").run{initSign(pair.private);update(message.toByteArray());sign()}
        var offset=2
        fun integer():ByteArray {
            check(der[offset++].toInt()==2);val length=der[offset++].toInt() and 255
            val part=der.copyOfRange(offset,offset+length);offset+=length
            val magnitude=part.dropWhile{it==0.toByte()}.toByteArray()
            check(magnitude.size<=32)
            return ByteArray(32-magnitude.size)+magnitude
        }
        return WearAccountProofWire.Envelope(message,hex(integer()+integer()))
    }
    private fun verifier(pair:java.security.KeyPair,project:String)=WearAccountProofWire.Verifier.pinned(
        Base64.getEncoder().encodeToString(pair.public.encoded),
        hex(MessageDigest.getInstance("SHA-256").digest(pair.public.encoded)),project)!!
    @Test fun independentProjectAndSignature() {
        val qa=WearAccountProofWire.PROJECT;val prod=WearAccountProofWire.PRODUCTION_PROJECT
        val q=key();val p=key()
        val qv=verifier(q,qa);val pv=verifier(p,prod)
        val qs=signed(q,qa);val ps=signed(p,prod)
        assertEquals(qa,qv.verify(qs,nonce,now)?.account?.scope()?.project)
        assertEquals(prod,pv.verify(ps,nonce,now)?.account?.scope()?.project)
        assertNull(pv.verify(qs,nonce,now))
        assertNull(qv.verify(ps,nonce,now))
        assertNull(pv.verify(signed(q,prod),nonce,now))
        assertNull(pv.verify(ps,"b".repeat(64),now))
        assertNull(pv.verify(ps,nonce,now+60000))
        val frame=WearAccountProofWire.encodeReply(ps,prod)
        assertNull(WearAccountProofWire.decodeReply(frame))
        assertEquals(ps,WearAccountProofWire.decodeReply(frame,prod))
        assertNotEquals(qv.verify(qs,nonce,now)?.account,pv.verify(ps,nonce,now)?.account)
    }
}
