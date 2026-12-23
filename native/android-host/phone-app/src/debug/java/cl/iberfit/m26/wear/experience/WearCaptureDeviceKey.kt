package cl.iberfit.m26.wear.experience

import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import java.security.KeyPairGenerator
import java.security.KeyStore
import java.security.PrivateKey
import java.security.Signature
import java.security.spec.ECGenParameterSpec
import java.util.Base64

/** Separate non-exportable device signing key. Scope uses stable account,
 * never a rotating session ID. No key regeneration for a missing existing
 * enrollment. Android Keystore protection is not remote attestation. */
internal class WearCaptureDeviceKey private constructor(
    val scope:WearPhoneCommandGate.Scope,val side:WearExclusiveCapture.Side,
    private val alias:String,private val spki:ByteArray
){
    val pin=WearExclusiveCapture.sha(spki)
    val publicWire=Base64.getUrlEncoder().withoutPadding().encodeToString(spki)
    val verifier=WearAutonomousTransfer.Verifier.pinned(spki,pin)
    private fun store()=KeyStore.getInstance("AndroidKeyStore").apply{load(null)}
    private fun sign(message:String):WearAutonomousTransfer.Signed {
        require(message.length in 1..768&&message.all{it.code in 33..126})
        val ks=store()
        check(ks.getCertificate(alias)?.publicKey?.encoded?.contentEquals(spki)==true)
        val key=ks.getKey(alias,null) as PrivateKey
        val raw=Signature.getInstance("SHA256withECDSA").run{initSign(key);update(message.toByteArray(Charsets.US_ASCII));sign()}
        val result=WearAutonomousTransfer.Signed(message,WearAutonomousTransfer.encode(raw));verifier.verify(result,message);return result
    }
    /** Only the local canonical workout host, never a relay, can call these
     * domain-specific signing methods. All terminal state checks stay there. */
    fun signSport(message:String):WearAutonomousTransfer.Signed {
        val f=message.split('|')
        when(f.firstOrNull()){
            "IBERFIT_CAPTURE_RESERVE_REQUEST_V1"->{require(f.size==11&&f[1]==scope.project&&f[2]==scope.account&&f[3]==scope.client&&f[5]==pin&&f[6]==side.name)}
            "IBERFIT_${side.name}_TERMINAL_V1"->{require(f.size==4&&f[3]=="STOPPED_RETIRED_FINISHED")}
            "IBERFIT_${side.name}_UNSTARTED_V1"->{require(f.size==3&&f[2]=="CANCEL_LATCHED_NO_BIND")}
            "IBERFIT_${side.name}_BOUND_RECOVERY_V1"->{require(f.size==5&&f[4]=="IDLE_FENCE_RETIRED")}
            else->error("CAPTURE_KEY_DOMAIN")
        }
        return sign(message)
    }
    fun enrollmentMessage(session:String,nonce:String,expires:Long):String{
        require(session.matches(Regex("[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}"))&&nonce.matches(Regex("[0-9a-f]{64}"))&&expires in 1..8_640_000_000_000_000L)
        return listOf("IBERFIT_CAPTURE_DEVICE_ENROLL_V1",scope.project,scope.account,scope.client,session,pin,side.name,nonce,expires).joinToString("|")
    }
    fun signEnrollment(session:String,nonce:String,expires:Long,expected:String):WearAutonomousTransfer.Signed {
        val message=enrollmentMessage(session,nonce,expires);require(message==expected);return sign(message)
    }
    fun verifyRegistered(session:String,nonce:String,expires:Long,receipt:WearAutonomousTransfer.Signed,receiptVerifier:WearAutonomousTransfer.Verifier){
        val message=enrollmentMessage(session,nonce,expires).replaceFirst("IBERFIT_CAPTURE_DEVICE_ENROLL_V1|","IBERFIT_CAPTURE_DEVICE_REGISTERED_V1|")
        receiptVerifier.verify(receipt,message)
    }
    companion object {
        /** first may be true only from the native verified-owner first
         * enrollment gesture with no existing bundle/key marker. No fallback
         * after missing key, process death or invalid identity. */
        @Synchronized fun open(scope:WearPhoneCommandGate.Scope,side:WearExclusiveCapture.Side,current:()->Boolean,expectedProject:String=WearAccountProofWire.PROJECT,first:()->Boolean):WearCaptureDeviceKey?=runCatching{
            check(current()&&WearAccountProofWire.supported(expectedProject)&&scope.project==expectedProject)
            val alias="iberfit.capture.sign.v1."+WearExclusiveCapture.sha(listOf(scope.project,scope.account,scope.client,side.name).joinToString("|").toByteArray(Charsets.US_ASCII))
            val ks=KeyStore.getInstance("AndroidKeyStore").apply{load(null)}
            if(!ks.containsAlias(alias)){
                check(first()&&current())
                KeyPairGenerator.getInstance(KeyProperties.KEY_ALGORITHM_EC,"AndroidKeyStore").apply{
                    initialize(KeyGenParameterSpec.Builder(alias,KeyProperties.PURPOSE_SIGN or KeyProperties.PURPOSE_VERIFY)
                        .setAlgorithmParameterSpec(ECGenParameterSpec("secp256r1")).setDigests(KeyProperties.DIGEST_SHA256).build())
                }.generateKeyPair()
            }
            val opened=KeyStore.getInstance("AndroidKeyStore").apply{load(null)}
            val spki=checkNotNull(opened.getCertificate(alias)).publicKey.encoded
            check(opened.getKey(alias,null) is PrivateKey&&current())
            WearCaptureDeviceKey(scope,side,alias,spki)
        }.getOrNull()
    }
}
