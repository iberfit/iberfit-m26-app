package cl.iberfit.m26.wear

import android.app.Activity
import android.app.AlertDialog
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextView
import cl.iberfit.m26.wear.experience.*
import cl.iberfit.nativebridge.runtime.IBERFITWearQaDurableSelection
import java.util.concurrent.Executors

/** Actual QA foreground identity and link owner. Reuses the existing pinned
 * proof and link contracts. Persists only the exact peer/account consent
 * digest, never a receipt, token, channel or sporting authority. */
internal class WearAccountLinkHost(private val activity:Activity, private val selected:()->String?) {
    private val main=Handler(Looper.getMainLooper())
    private val worker=Executors.newSingleThreadExecutor()
    private val consentStore=IBERFITWearQaDurableSelection(activity,"iberfit_wear_account_consent_qa_v1")
    private val pin=WearAccountProofWire.Verifier.pinned(activity.getString(R.string.cl360_binding_public_spki),
        activity.getString(R.string.cl360_binding_pin_sha256))
    private val status=TextView(activity)
    private val button=Button(activity).apply{text="Vincular cuenta";setOnClickListener{begin()}}
    @Volatile private var visible=false
    @Volatile private var active:Attempt?=null
    private var dialog:AlertDialog?=null
    private var destroyed=false
    private inner class Attempt(val peer:String,val started:Long) {
        val proof=WearWatchAccountProof(requireNotNull(pin),System::currentTimeMillis,SystemClock::elapsedRealtime,
            selected,{current(this)},{p,a->approved(p,a)})
        val link=WearWatchLink(SystemClock::elapsedRealtime,selected){current(this)&&proof.current()!=null}
        val proofPort=WearSportDataLayerPort(activity,WearSportDataLayerPort.Side.WATCH,worker,
            WearSportDataLayerPort.Lane.ACCOUNT_PROOF){source,path,raw->receiveProof(this,source,path,raw)}
        val linkPort=WearSportDataLayerPort(activity,WearSportDataLayerPort.Side.WATCH,worker,
            WearSportDataLayerPort.Lane.LINK){source,path,raw->receiveLink(this,source,path,raw)}
        var requested=false // worker
        var linked=false // worker
        var offerPresented=false // worker
        var activatedAt=0L // worker
        fun close(){proofPort.close();linkPort.close();proof.retire();link.retire()}
    }
    private fun approved(peer:String,a:WearAccountProofWire.Account)=runCatching{
        consentStore.load()==WearAccountConsentFingerprint.of(peer,a)
    }.getOrDefault(false)
    private fun current(a:Attempt)=visible&&active===a&&runCatching{selected()==a.peer}.getOrDefault(false)
    fun mount(root:LinearLayout){if(pin!=null){root.addView(status);root.addView(button)}}
    fun resume(){if(destroyed)return;visible=true;status.text=if(selected()==null)"Autoriza primero tu teléfono." else "Abre IBERFIT en tu teléfono para vincular tu cuenta."}
    fun pause(){visible=false;stop("Vinculación en pausa.")}
    fun peerChanged(){stop("Autoriza tu cuenta en el teléfono.");if(!consentStore.clear())status.text="No se pudo retirar la autorización. Inténtalo de nuevo."}
    fun destroy(){if(destroyed)return;destroyed=true;pause();worker.shutdownNow();
        (status.parent as? android.view.ViewGroup)?.removeView(status)
        (button.parent as? android.view.ViewGroup)?.removeView(button)
    }
    private fun submit(run:()->Unit){runCatching{worker.execute{run()}}}
    private fun stop(message:String){
        val old=active;active=null;main.removeCallbacks(tick);dialog?.dismiss();dialog=null
        old?.close();status.text=message;button.isEnabled=true
    }
    private fun fail(a:Attempt,message:String){main.post{if(active===a)stop(message)}}
    private fun begin(){
        if(!visible||destroyed||pin==null)return
        val peer=selected()?:run{status.text="Autoriza primero tu teléfono.";return}
        stop("Comprobando tu cuenta…")
        val a=Attempt(peer,SystemClock.elapsedRealtime());active=a;button.isEnabled=false
        if(!a.proofPort.start()||!a.linkPort.start()){stop("No se pudo conectar. Inténtalo de nuevo.");return}
        main.post(tick)
    }
    private val tick=object:Runnable{
        override fun run(){
            val a=active?:return
            if(!current(a)){stop("Conexión finalizada.");return}
            // At most one tick in flight. Do not keep a radio/worker alive
            // after leaving this screen or after an expired signed account.
            submit{
                if(!current(a))return@submit
                if(!a.requested&&a.proofPort.ready()&&a.linkPort.ready()){
                    a.requested=true
                    val send=a.proof.begin(a.peer)
                    if(send==null||!a.proofPort.send(a.peer,send)){fail(a,"No se pudo verificar tu cuenta. Inténtalo de nuevo.");return@submit}
                }
                val account=a.proof.current()
                if(account==null){
                    if(a.linked||SystemClock.elapsedRealtime()-a.started>=20000L&&a.proof.candidate()==null){
                        fail(a,"Abre IBERFIT en el teléfono y vuelve a vincular.");return@submit
                    }
                }else{
                    val b=a.link.binding()
                    if(b!=null){
                        if(!a.linked){a.linked=true;main.post{if(current(a))status.text="Cuenta vinculada de forma segura."}}
                        a.link.renewIfDue()?.let{sendLink(a,it,account)}
                    }else if(a.linked||a.activatedAt>0&&SystemClock.elapsedRealtime()-a.activatedAt>=15000L){fail(a,"Se perdió la conexión. Vuelve a vincular.");return@submit}
                    if(SystemClock.elapsedRealtime()-a.started>=75000L){fail(a,"Vuelve a conectar desde el teléfono.");return@submit}
                }
                main.post{if(current(a))main.postDelayed(this,1000L)}
            }
        }
    }
    private fun receiveProof(a:Attempt,source:String,path:String,raw:ByteArray){
        if(!current(a))return
        val offer=a.proof.receive(source,path,raw)?:return
        if(approved(offer.peer,offer.account)){activate(a,offer);return}
        if(a.offerPresented)return
        a.offerPresented=true
        main.post{
            if(!current(a)||a.proof.candidate()!==offer)return@post
            if(consentStore.load()!=null){
                stop("Esta cuenta es distinta. Retira la autorización anterior para vincularla.");return@post
            }
            dialog=AlertDialog.Builder(activity).setTitle("Vincular tu cuenta")
                .setMessage("Confirma que tienes abierta tu propia cuenta de IBERFIT en el teléfono que has autorizado.")
                .setPositiveButton("Confirmar"){_,_->
                    if(current(a)&&a.proof.candidate()===offer)submit{
                        if(!current(a)||a.proof.candidate()!==offer)return@submit
                        if(!consentStore.save(WearAccountConsentFingerprint.of(offer.peer,offer.account))){
                            fail(a,"No se pudo guardar tu autorización.");return@submit
                        }
                        if(!current(a)){consentStore.clear();return@submit}
                        activate(a,offer)
                    }
                }.setNegativeButton("Ahora no"){_,_->if(current(a))stop("Vinculación cancelada.")}
                .setOnCancelListener{if(current(a))stop("Vinculación cancelada.")}.create()
            dialog?.show()
        }
    }
    private fun activate(a:Attempt,offer:WearWatchAccountProof.Offer){
        if(!current(a)||!a.proof.activate(offer)){fail(a,"La autorización ha caducado.");return}
        a.activatedAt=SystemClock.elapsedRealtime()
        val out=a.link.begin(a.peer)
        if(out==null||!sendLink(a,out,offer.account))fail(a,"No se pudo establecer la conexión.")
    }
    private fun sendLink(a:Attempt,out:WearLinkOutbound,account:WearAccountProofWire.Account)=
        a.linkPort.send(a.peer,{if(current(a)&&a.proof.current()==account)out.payload()?.let{WearBoundLinkWire.wrap(it,account)}else null})
    private fun receiveLink(a:Attempt,source:String,path:String,raw:ByteArray){
        if(!current(a)||path!=WearBoundLinkWire.REPLY_PATH)return
        val account=a.proof.current()?:return
        val body=WearBoundLinkWire.unwrap(raw,account)?:return
        a.link.receive(source,WearLinkWire.REPLY_PATH,body)?.let{sendLink(a,it,account)}
    }
}
