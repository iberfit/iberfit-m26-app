package cl.iberfit.m26.wear.experience

import android.content.Context
import android.os.Looper
import com.google.android.gms.wearable.MessageClient
import com.google.android.gms.wearable.MessageEvent
import com.google.android.gms.wearable.Wearable
import org.json.JSONObject
import java.util.concurrent.atomic.AtomicBoolean

/** DEBUG candidate for the original ServiceOwner.Transport. The native
 * account owner provides the current authenticated link; no token crosses
 * this Data Layer lane. A signed server reply is still verified by the host. */
internal class WearCaptureBrokerTransport(context:Context,
    private val binding:()->WearCaptureRelayLane.Binding?,
    private val sign:(String)->WearAutonomousTransfer.Signed,
    private val deviceVerifier:WearAutonomousTransfer.Verifier
):WearAutonomousServiceOwner.Transport,MessageClient.OnMessageReceivedListener {
    private val client=Wearable.getMessageClient(context.applicationContext)
    private val ready=AtomicBoolean(false)
    private val disposed=AtomicBoolean(false)
    private val started=AtomicBoolean(false)
    private val lane=WearCaptureRelayLane({if(ready.get()&&!disposed.get())binding() else null},{peer,path,bytes->
        if(!ready.get()||disposed.get())false else runCatching{client.sendMessage(peer,path,bytes);true}.getOrDefault(false)
    })
    fun start():Boolean {
        if(disposed.get()||!started.compareAndSet(false,true))return false
        return runCatching{
            client.addListener(this).addOnSuccessListener{if(disposed.get())client.removeListener(this)else ready.set(true)}
                .addOnFailureListener{close()}
            true
        }.getOrElse{close();false}
    }
    fun available()=ready.get()&&!disposed.get()&&runCatching{binding()!=null}.getOrDefault(false)
    fun close(){if(disposed.compareAndSet(false,true)){ready.set(false);lane.retire();runCatching{client.removeListener(this)}}}
    override fun onMessageReceived(event:MessageEvent){if(ready.get()&&!disposed.get()&&event.path==WearCaptureRelayLane.REPLY_PATH)lane.receive(event.sourceNodeId,event.path,event.data)}
    private fun request(r:WearExclusiveCapture.Request)=JSONObject()
        .put("project",r.scope.project).put("account",r.scope.account).put("client",r.scope.client).put("session",r.session)
        .put("device",r.device).put("side",r.side.name).put("activity",r.activity).put("sport",r.sport.name).put("nonce",r.nonce)
    private fun envelope(m:String,s:String)=JSONObject().put("message",m).put("signature",s)
    private fun jsonReply(op:String,p:JSONObject,current:()->Boolean):JSONObject?=runCatching{
        check(Looper.myLooper()!=Looper.getMainLooper()&&available()&&current())
        val bytes=checkNotNull(lane.exchange(op,p.toString().toByteArray(Charsets.UTF_8),18000){current()&&available()})
        check(current()&&available());JSONObject(bytes.toString(Charsets.UTF_8))
    }.getOrNull()
    internal fun enrollmentCall(op:String,p:JSONObject,current:()->Boolean):JSONObject? = if(op in setOf("enroll-challenge","enroll-finish"))jsonReply(op,p,current) else null
    private fun reply(op:String,p:JSONObject,current:()->Boolean):WearAutonomousTransfer.Signed?=runCatching{
        val o=checkNotNull(jsonReply(op,p,current))
        require(o.length()==2&&o.opt("message") is String&&o.opt("signature") is String)
        WearAutonomousTransfer.Signed(o.getString("message"),o.getString("signature"))
    }.getOrNull()
    override fun reserve(r:WearExclusiveCapture.Request,stillCurrent:()->Boolean):WearExclusiveCapture.Envelope?=runCatching{
        require(r.side==WearExclusiveCapture.Side.WATCH&&stillCurrent());val duration=WearExclusiveCapture.MAX_DURATION
        val message=(listOf("IBERFIT_CAPTURE_RESERVE_REQUEST_V1")+r.fields()+duration.toString()).joinToString("|")
        val proof=sign(message);deviceVerifier.verify(proof,message)
        val s=reply("reserve",JSONObject().put("request",request(r)).put("duration",duration).put("proof",envelope(proof.message,proof.signature)),stillCurrent)
        s?.let{WearExclusiveCapture.Envelope(it.message,it.signature)}
    }.getOrNull()
    override fun cancelUnstarted(p:WearUnstartedRecovery.Proof,stillCurrent:()->Boolean)=reply("cancel-unstarted",
        JSONObject().put("request",request(p.request)).put("signed",envelope(p.signed.message,p.signed.signature)),stillCurrent)
    override fun recoverBound(p:WearBoundRecovery.Payload,stillCurrent:()->Boolean)=reply("recover-bound",
        JSONObject().put("grant",envelope(p.grant.message,p.grant.signature)).put("journal",p.journal).put("kind",p.kind.name).put("terminal",envelope(p.terminal.message,p.terminal.signature)),stillCurrent)
    override fun importFinished(p:WearAutonomousTransfer.Payload,stillCurrent:()->Boolean)=reply("complete",
        JSONObject().put("grant",envelope(p.grant.message,p.grant.signature)).put("record",p.record).put("terminal",envelope(p.terminal.message,p.terminal.signature)),stillCurrent)
}
