package cl.iberfit.m26.phone

import android.content.Context
import android.app.Activity
import android.app.AlertDialog
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.webkit.WebView
import androidx.webkit.JavaScriptReplyProxy
import androidx.webkit.WebMessageCompat
import androidx.webkit.WebViewCompat
import cl.iberfit.m26.wear.experience.WearAccountProofWire
import cl.iberfit.m26.wear.experience.WearBoundLinkWire
import cl.iberfit.m26.wear.experience.WearLinkWire
import cl.iberfit.m26.wear.experience.WearPhoneLink
import cl.iberfit.m26.wear.experience.WearDeviceApprovalWire
import cl.iberfit.m26.wear.experience.WearCaptureRelayLane
import cl.iberfit.m26.wear.experience.WearCaptureSignerPins
import cl.iberfit.m26.wear.experience.WearAutonomousTransfer
import cl.iberfit.nativebridge.runtime.IBERFITLegacySportAdmission
import com.google.android.gms.wearable.MessageClient
import com.google.android.gms.wearable.MessageEvent
import com.google.android.gms.wearable.Wearable
import org.json.JSONObject
import java.util.UUID
import java.util.concurrent.CountDownLatch
import java.util.concurrent.SynchronousQueue
import java.util.concurrent.ThreadPoolExecutor
import java.util.concurrent.TimeUnit

/** Foreground QA adapter for the existing signed account-proof relay.
 * A native gesture, selected peer and signed native lease are mandatory.
 * Only signed envelopes cross the WebView/radio boundary. No capture starts here. */
internal class WearAccountProofHost(context: Context, private val view: WebView,
    private val verifier: Connected360NativeAccountBinding,
    private val lease: () -> Connected360NativeAccountBinding.Lease,
    private val visible: () -> Boolean) : MessageClient.OnMessageReceivedListener {
    companion object {
        private const val QA_CHANNEL = "IBERFIT_WEAR_ACCOUNT_PROOF_QA"
        private const val SCHEMA = "iberfit.wear.account-proof.host.v1"
    }
    private val production=IBERFITLegacySportAdmission.productionEnabled(context)
    private val CHANNEL=if(production) "IBERFIT_WEAR_ACCOUNT_PROOF" else QA_CHANNEL
    private val expectedProject=if(production) WearAccountProofWire.PRODUCTION_PROJECT else WearAccountProofWire.PROJECT
    private val app = context.applicationContext
    private val activity=context as? Activity
    private var approvalDialog:AlertDialog?=null
    private val selected = Connected360WearQaPreference(app)
    private val radio = Wearable.getMessageClient(app)
    private val main = Handler(Looper.getMainLooper())
    private val worker = ThreadPoolExecutor(1,1,0,TimeUnit.MILLISECONDS,SynchronousQueue<Runnable>(),
        { r -> Thread(r,"IBERFIT-Wear-Account-Proof") },ThreadPoolExecutor.AbortPolicy())
    private val pin = WearAccountProofWire.Verifier.pinned(context.getString(R.string.cl360_binding_public_spki),
        context.getString(R.string.cl360_binding_pin_sha256),expectedProject)
    private val capturePins=WearCaptureSignerPins.load(context.getString(R.string.cl360_capture_grant_spki),
        context.getString(R.string.cl360_capture_grant_pin_sha256),context.getString(R.string.cl360_capture_receipt_spki),
        context.getString(R.string.cl360_capture_receipt_pin_sha256))
    private data class Pending(val id:String,val latch:CountDownLatch=CountDownLatch(1),
        @Volatile var result:WearAccountProofWire.Envelope?=null)
    private data class Live(val peer:String,val receipt:Connected360NativeAccountBinding.Lease,
        val proxy:JavaScriptReplyProxy,val relay:WearPhoneAccountProofRelay,
        val proof:WearRenewingAccountProof,val link:WearPhoneLink,
        val account:WearAccountProofWire.Account) {
        @Volatile var issued=false
        @Volatile var approved:WearDeviceApprovalWire.Candidate?=null
        @Volatile var requested:WearDeviceApprovalWire.Candidate?=null
        @Volatile var registered:WearDeviceApprovalWire.Candidate?=null
        var broker:WearCapturePhoneRelay?=null
    }
    @Volatile private var live:Live?=null
    @Volatile private var pending:Pending?=null
    private data class BrokerPending(val id:String,val latch:CountDownLatch=CountDownLatch(1),@Volatile var result:ByteArray?=null)
    @Volatile private var brokerPending:BrokerPending?=null
    private var armedUntil=0L
    private var armedPeer:String?=null
    @Volatile private var destroyed=false
    @Volatile private var radioReady=false
    private var registered=false
    init {
        WebViewCompat.addWebMessageListener(view,CHANNEL,setOf(Connected360OriginGate.origin(production)),
            object:WebViewCompat.WebMessageListener {
                override fun onPostMessage(target:WebView,message:WebMessageCompat,sourceOrigin:Uri,
                    isMainFrame:Boolean,replyProxy:JavaScriptReplyProxy) {
                    if(destroyed||!visible()){retire();return}
                    if(target!==view||!Connected360OriginGate.trusted(sourceOrigin.scheme,sourceOrigin.host,
                        sourceOrigin.port,sourceOrigin.userInfo,isMainFrame,production))return
                    val raw=message.data?:return
                    if(raw.length>8192)return
                    val m=runCatching{JSONObject(raw)}.getOrNull()?:return
                    if(m.optString("schema")!=SCHEMA)return
                    when(m.optString("action")){
                        "retire" -> if(m.length()==2)retire()
                        "ready" -> if(m.length()==2)ready(replyProxy)
                        "broker-result" -> {
                            val p=brokerPending?:return
                            if(m.length()!=4||m.optString("id")!=p.id)return
                            val result=m.optJSONObject("result")?.toString()?.toByteArray(Charsets.UTF_8)
                            if(result!=null&&result.size in 2..4096)p.result=result
                            p.latch.countDown()
                        }
                        "broker-error" -> {if(m.length()==3&&m.optString("id")==brokerPending?.id)brokerPending?.latch?.countDown()}
                        "result" -> {
                            if(raw.length>1024)return
                            val p=pending?:return
                            if(m.optString("id")!=p.id||m.length()!=5)return
                            val envelope=runCatching{WearAccountProofWire.Envelope(m.getString("message"),m.getString("signature"))}.getOrNull()
                            if(envelope!=null){p.result=envelope;p.latch.countDown()}
                        }
                    }
                }
            })
        registered=true
        runCatching{radio.addListener(this).addOnSuccessListener{if(destroyed)radio.removeListener(this)else radioReady=true}
            .addOnFailureListener{radioReady=false}}
    }
    fun hasOwnApprovalDialog():Boolean=approvalDialog?.isShowing==true
    fun arm():Boolean {
        if(destroyed||!radioReady||pin==null||!visible())return false
        val peer=selected.load()?:return false
        retire()
        armedPeer=peer;armedUntil=SystemClock.elapsedRealtime()+20_000L
        return runCatching{view.evaluateJavascript("window.dispatchEvent(new Event('"+(if(production) "m26:wear-proof-gesture" else "m26:wear-proof-qa-gesture")+"'))",null);true}
            .getOrElse{retire();false}
    }
    private fun ready(proxy:JavaScriptReplyProxy){
        val key=pin?:return
        val peer=armedPeer?:return
        if(SystemClock.elapsedRealtime()>=armedUntil||selected.load()!=peer){retire();return}
        armedPeer=null;armedUntil=0
        val receipt=runCatching(lease).getOrNull()?:return
        var instance:Live?=null
        val relay=WearPhoneAccountProofRelay(verifier,receipt,key,selected::load,
            {live===instance},SystemClock::elapsedRealtime,System::currentTimeMillis,
            {client,nonce->issue(instance,client,nonce)})
        val proof=WearRenewingAccountProof(verifier,receipt){instance?.let(::current)==true}
        val link=WearPhoneLink(SystemClock::elapsedRealtime,proof::current,selected::load,
            {instance?.let(::current)==true},{instance?.issued==true})
        val bound=Live(peer,receipt,proxy,relay,proof,link,
            WearAccountProofWire.Account(receipt.ownerId,receipt.clientId,receipt.sessionId,receipt.projectRef))
        instance=bound;live=bound
        bound.broker=WearCapturePhoneRelay(app,{brokerBinding(bound)},{current(bound)}){peer,channel,op,json,guard->
            brokerExchange(bound,peer,channel,op,json,guard)
        }.also{it.start()}
    }
    private fun current(b:Live)=live===b&&selected.load()==b.peer&&verifier.currentLinkReceipt(b.receipt)!=null
    private fun brokerBinding(b:Live):WearCaptureRelayLane.Binding?=runCatching{
        val approved=b.approved?:return null
        val link=b.link.binding()?:return null
        if(!current(b)||link.peer!=b.peer||link.channel!=approved.channel)return null
        WearCaptureRelayLane.Binding(link.peer,link.channel)
    }.getOrNull()
    private fun approveDevice(b:Live,c:WearDeviceApprovalWire.Candidate){
        if(!current(b)||!visible()||b.link.binding()?.channel!=c.channel||b.requested!=null)return
        val a=activity?:return
        if(a.isFinishing||a.isDestroyed)return
        b.requested=c
        approvalDialog=AlertDialog.Builder(a).setTitle("Vincular reloj")
            .setMessage("Comprueba que el código coincide con el mostrado en tu reloj: "+c.code())
            .setPositiveButton("Coincide"){_,_->
                if(current(b)&&visible()&&b.link.binding()?.channel==c.channel&&b.requested==c){
                    b.approved=c
                    runCatching{radio.sendMessage(b.peer,WearDeviceApprovalWire.REPLY,c.encode())}
                }
            }.setNegativeButton("Cancelar"){_,_->b.requested=null}
            .setOnCancelListener{b.requested=null}.create()
        approvalDialog?.show()
    }
    /** Sporting relay requires the exclusive QA build AND a verified broker registration receipt. */
    private fun brokerExchange(b:Live,peer:String,channel:String,op:String,json:ByteArray,guard:()->Boolean):ByteArray? {
        val enrollment=op in setOf("enroll-challenge","enroll-finish")
        if(op !in setOf("enroll-challenge","enroll-finish","reserve","cancel-unstarted","recover-bound","complete")||
            !guard()||!current(b)||brokerPending!=null)return null
        val candidate=b.approved?:return null
        if(!enrollment&&(IBERFITLegacySportAdmission.allows(app)||b.registered!=candidate))return null
        val payload=runCatching{JSONObject(json.toString(Charsets.UTF_8))}.getOrNull()?:return null
        val keys=listOf("project","account","client","session","device","side")
        val scope=when(op){
            "enroll-challenge","enroll-finish"->payload.optJSONObject("scope")?.takeIf{it.length()==6}
            "reserve","cancel-unstarted"->payload.optJSONObject("request")?.takeIf{it.length()==9}
            else->payload.optJSONObject("grant")?.optString("message")?.split('|')?.takeIf{it.size==13&&it[0]=="IBERFIT_EXCLUSIVE_CAPTURE_V1"}
                ?.let{f->JSONObject().apply{keys.forEachIndexed{i,k->put(k,f[i+1])}}}
        }?:return null
        if(scope.optString("project")!=b.account.project||scope.optString("account")!=b.account.owner||
            scope.optString("client")!=b.account.client||scope.optString("session")!=b.account.session||
            scope.optString("side")!="WATCH"||scope.optString("device")!=candidate.pin||candidate.channel!=channel||peer!=b.peer)return null
        val p=BrokerPending(UUID.randomUUID().toString());brokerPending=p
        val authority=JSONObject().put("peer",peer).put("channel",channel).put("device",candidate.pin).put("side","WATCH")
            .put("account",b.account.owner).put("client",b.account.client).put("session",b.account.session).put("registered",b.registered==candidate)
        try{
            if(!main.post{
                if(guard()&&current(b)&&visible()&&brokerPending===p)runCatching{
                    b.proxy.postMessage(JSONObject().put("schema",SCHEMA).put("action","broker")
                        .put("id",p.id).put("authority",authority).put("operation",op).put("payload",payload).toString())
                }.onFailure{p.latch.countDown()}else p.latch.countDown()
            })return null
            if(!p.latch.await(15,TimeUnit.SECONDS)||!guard()||!current(b))return null
            val result=p.result?:return null
            if(op=="enroll-finish"){
                val verified=runCatching{
                    val response=JSONObject(result.toString(Charsets.UTF_8))
                    check(response.length()==2)
                    val nonce=payload.getString("nonce");check(nonce.matches(Regex("[a-f0-9]{64}")))
                    val expires=payload.getLong("expires")
                    val expected=(listOf("IBERFIT_CAPTURE_DEVICE_REGISTERED_V1")+keys.map{scope.getString(it)}+listOf(nonce,expires.toString())).joinToString("|")
                    checkNotNull(capturePins).receipt.verify(WearAutonomousTransfer.Signed(response.getString("message"),response.getString("signature")),expected)
                    check(guard()&&current(b));true
                }.getOrDefault(false)
                if(!verified)return null
                b.registered=candidate
            }
            return result
        }catch(_:InterruptedException){Thread.currentThread().interrupt();return null}
        finally{if(brokerPending===p)brokerPending=null}
    }
    private fun issue(b:Live?,client:String,nonce:String):WearAccountProofWire.Envelope? {
        if(b==null||!current(b)||pending!=null)return null
        val p=Pending(UUID.randomUUID().toString());pending=p
        try {
            if(!main.post{
                if(current(b)&&visible()&&pending===p)runCatching{
                    b.proxy.postMessage(JSONObject().put("schema",SCHEMA).put("action","issue")
                        .put("id",p.id).put("clientId",client).put("challenge",nonce).toString())
                }.onFailure{p.latch.countDown()} else p.latch.countDown()
            })return null
            if(!p.latch.await(10,TimeUnit.SECONDS)||!current(b))return null
            return p.result
        }catch(_:InterruptedException){Thread.currentThread().interrupt();return null}
        finally{if(pending===p)pending=null}
    }
    override fun onMessageReceived(event:MessageEvent){
        val b=live?:return
        val path=event.path
        val limit=when(path){
            WearAccountProofWire.REQUEST_PATH->WearAccountProofWire.MAX_BYTES
            WearBoundLinkWire.REQUEST_PATH->WearBoundLinkWire.MAX_BYTES
            WearDeviceApprovalWire.REQUEST->WearDeviceApprovalWire.MAX_BYTES
            else->return
        }
        if(event.sourceNodeId!=b.peer||event.data.size !in 1..limit)return
        val bytes=event.data.copyOf()
        runCatching{worker.execute{
            if(!current(b))return@execute
            if(path==WearDeviceApprovalWire.REQUEST){
                val candidate=WearDeviceApprovalWire.decode(bytes)?:return@execute
                main.post{approveDevice(b,candidate)}
            }else if(path==WearAccountProofWire.REQUEST_PATH){
                val reply=b.relay.receive(b.peer,path,bytes)?:return@execute
                main.post{if(current(b)&&visible())reply.payload()?.let{raw->
                    b.issued=true
                    runCatching{radio.sendMessage(b.peer,WearAccountProofWire.REPLY_PATH,raw)}
                        .onFailure{b.issued=false}
                }}
            }else{
                if(!b.issued)return@execute
                val body=WearBoundLinkWire.unwrap(bytes,b.account)?:return@execute
                val frame=WearLinkWire.decode(body)?:return@execute
                if(frame.kind==WearLinkWire.Kind.HELLO&&!b.link.arm(b.peer))return@execute
                val reply=b.link.receive(b.peer,WearLinkWire.REQUEST_PATH,body)?:return@execute
                main.post{if(current(b)&&visible())reply.payload()?.let{payload->
                    WearBoundLinkWire.wrap(payload,b.account)?.let{raw->
                        runCatching{radio.sendMessage(b.peer,WearBoundLinkWire.REPLY_PATH,raw)}
                    }
                }}
            }
        }}
    }
    fun retire(){
        armedPeer=null;armedUntil=0
        val old=live;live=null;old?.let{it.broker?.close();it.relay.retire();it.link.retire();it.proof.retire()}
        approvalDialog?.dismiss();approvalDialog=null
        brokerPending?.latch?.countDown();brokerPending=null
        pending?.latch?.countDown();pending=null
    }
    fun destroy(){retire();destroyed=true;radioReady=false;runCatching{radio.removeListener(this)};worker.shutdownNow();if(registered){WebViewCompat.removeWebMessageListener(view,CHANNEL);registered=false}}
}
