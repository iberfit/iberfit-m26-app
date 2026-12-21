package cl.iberfit.m26.phone

import android.content.Context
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
        private const val CHANNEL = "IBERFIT_WEAR_ACCOUNT_PROOF_QA"
        private const val SCHEMA = "iberfit.wear.account-proof.host.v1"
    }
    private val app = context.applicationContext
    private val selected = Connected360WearQaPreference(app)
    private val radio = Wearable.getMessageClient(app)
    private val main = Handler(Looper.getMainLooper())
    private val worker = ThreadPoolExecutor(1,1,0,TimeUnit.MILLISECONDS,SynchronousQueue<Runnable>(),
        { r -> Thread(r,"IBERFIT-Wear-Account-Proof") },ThreadPoolExecutor.AbortPolicy())
    private val pin = WearAccountProofWire.Verifier.pinned(context.getString(R.string.cl360_binding_public_spki),
        context.getString(R.string.cl360_binding_pin_sha256))
    private data class Pending(val id:String,val latch:CountDownLatch=CountDownLatch(1),
        @Volatile var result:WearAccountProofWire.Envelope?=null)
    private data class Live(val peer:String,val receipt:Connected360NativeAccountBinding.Lease,
        val proxy:JavaScriptReplyProxy,val relay:WearPhoneAccountProofRelay,
        val proof:WearRenewingAccountProof,val link:WearPhoneLink,
        val account:WearAccountProofWire.Account) {
        @Volatile var issued=false
    }
    @Volatile private var live:Live?=null
    @Volatile private var pending:Pending?=null
    private var armedUntil=0L
    private var armedPeer:String?=null
    @Volatile private var destroyed=false
    @Volatile private var radioReady=false
    private var registered=false
    init {
        WebViewCompat.addWebMessageListener(view,CHANNEL,setOf(Connected360OriginGate.QA_ORIGIN),
            object:WebViewCompat.WebMessageListener {
                override fun onPostMessage(target:WebView,message:WebMessageCompat,sourceOrigin:Uri,
                    isMainFrame:Boolean,replyProxy:JavaScriptReplyProxy) {
                    if(destroyed||!visible()){retire();return}
                    if(target!==view||!Connected360OriginGate.trusted(sourceOrigin.scheme,sourceOrigin.host,
                        sourceOrigin.port,sourceOrigin.userInfo,isMainFrame,false))return
                    val raw=message.data?:return
                    if(raw.length>1024)return
                    val m=runCatching{JSONObject(raw)}.getOrNull()?:return
                    if(m.optString("schema")!=SCHEMA)return
                    when(m.optString("action")){
                        "retire" -> if(m.length()==2)retire()
                        "ready" -> if(m.length()==2)ready(replyProxy)
                        "result" -> {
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
    fun arm():Boolean {
        if(destroyed||!radioReady||pin==null||!visible())return false
        val peer=selected.load()?:return false
        retire()
        armedPeer=peer;armedUntil=SystemClock.elapsedRealtime()+20_000L
        return runCatching{view.evaluateJavascript("window.dispatchEvent(new Event('m26:wear-proof-qa-gesture'))",null);true}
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
            WearAccountProofWire.Account(receipt.ownerId,receipt.clientId,receipt.sessionId))
        instance=bound;live=bound
    }
    private fun current(b:Live)=live===b&&selected.load()==b.peer&&verifier.currentLinkReceipt(b.receipt)!=null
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
            else->return
        }
        if(event.sourceNodeId!=b.peer||event.data.size !in 1..limit)return
        val bytes=event.data.copyOf()
        runCatching{worker.execute{
            if(!current(b))return@execute
            if(path==WearAccountProofWire.REQUEST_PATH){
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
        val old=live;live=null;old?.let{it.relay.retire();it.link.retire();it.proof.retire()}
        pending?.latch?.countDown();pending=null
    }
    fun destroy(){retire();destroyed=true;radioReady=false;runCatching{radio.removeListener(this)};worker.shutdownNow();if(registered){WebViewCompat.removeWebMessageListener(view,CHANNEL);registered=false}}
}
