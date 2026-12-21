package cl.iberfit.m26.wear.experience

import org.json.JSONObject
/** One explicit enrollment/rebind gesture on worker. A registration receipt
 * proves a committed device association, NOT a capture grant or a live sensor.
 * The caller retains the independently verified account/consent and mounts
 * only after it has checked the encrypted journal bundle. */
internal class WearCaptureEnrollment(private val key:WearCaptureDeviceKey,
    private val receiptVerifier:WearAutonomousTransfer.Verifier,
    private val elapsed:()->Long,private val current:()->Boolean,
    private val call:(String,JSONObject,()->Boolean)->JSONObject?){
    private var used=false
    @Synchronized fun register(session:String,gestureConfirmed:()->Boolean):Boolean {
        if(used||!current()||!gestureConfirmed())return false
        used=true
        return runCatching{
            val start=elapsed();require(start>=0&&start<=Long.MAX_VALUE-60_000)
            fun fresh()=current()&&elapsed().let{it>=start&&it-start<60_000}
            val s=JSONObject().put("project",key.scope.project).put("account",key.scope.account).put("client",key.scope.client)
                .put("session",session).put("device",key.pin).put("side",key.side.name)
            val challenge=checkNotNull(call("enroll-challenge",JSONObject().put("scope",s).put("spki",key.publicWire),::fresh))
            check(fresh()&&challenge.length()==3&&challenge.opt("nonce") is String&&challenge.opt("message") is String&&challenge.opt("expires") is Number)
            val nonce=challenge.getString("nonce");val expires=challenge.getLong("expires")
            val proof=key.signEnrollment(session,nonce,expires,challenge.getString("message"))
            val receipt=checkNotNull(call("enroll-finish",JSONObject().put("scope",s).put("spki",key.publicWire).put("nonce",nonce).put("expires",expires)
                .put("proof",JSONObject().put("message",proof.message).put("signature",proof.signature)),::fresh))
            check(fresh()&&receipt.length()==2&&receipt.opt("message") is String&&receipt.opt("signature") is String)
            key.verifyRegistered(session,nonce,expires,WearAutonomousTransfer.Signed(receipt.getString("message"),receipt.getString("signature")),receiptVerifier)
            check(fresh());true
        }.getOrDefault(false)
    }
}
