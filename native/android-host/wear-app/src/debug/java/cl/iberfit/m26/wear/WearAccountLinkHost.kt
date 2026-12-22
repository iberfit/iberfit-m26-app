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
import java.io.File
import com.google.android.gms.wearable.MessageClient
import com.google.android.gms.wearable.MessageEvent
import com.google.android.gms.wearable.Wearable

/** Actual QA foreground identity and link owner. Reuses the existing pinned
 * proof and link contracts. Persists only the exact peer/account consent
 * digest, never a receipt, token, channel or sporting authority. */
internal class WearAccountLinkHost(private val activity:Activity, private val selected:()->String?) {
    private val production=cl.iberfit.nativebridge.runtime.IBERFITLegacySportAdmission.productionEnabled(activity)
    private val expectedProject=if(production) WearAccountProofWire.PRODUCTION_PROJECT else WearAccountProofWire.PROJECT
    private val app=activity.applicationContext
    private val main=Handler(Looper.getMainLooper())
    private val worker=Executors.newSingleThreadExecutor()
    private val enrollmentWorker=Executors.newSingleThreadExecutor()
    private val radio=Wearable.getMessageClient(activity.applicationContext)
    private val consentStore=IBERFITWearQaDurableSelection(activity,"iberfit_wear_account_consent_qa_v1")
    private val pin=WearAccountProofWire.Verifier.pinned(activity.getString(R.string.cl360_binding_public_spki),
        activity.getString(R.string.cl360_binding_pin_sha256),expectedProject)
    private val status=TextView(activity)
    private val button=Button(activity).apply{text="Vincular cuenta";setOnClickListener{val a=active;if(a?.linked==true)prepareDevice(a)else begin()}}
    @Volatile private var visible=false
    @Volatile private var active:Attempt?=null
    private var dialog:AlertDialog?=null
    private var destroyed=false
    private inner class Attempt(val peer:String,val started:Long):MessageClient.OnMessageReceivedListener {
        val proof=WearWatchAccountProof(requireNotNull(pin),System::currentTimeMillis,SystemClock::elapsedRealtime,
            selected,{current(this)},{p,a->approved(p,a)})
        val link=WearWatchLink(SystemClock::elapsedRealtime,selected){current(this)&&proof.current()!=null}
        val proofPort=WearSportDataLayerPort(activity,WearSportDataLayerPort.Side.WATCH,worker,
            WearSportDataLayerPort.Lane.ACCOUNT_PROOF){source,path,raw->receiveProof(this,source,path,raw)}
        val linkPort=WearSportDataLayerPort(activity,WearSportDataLayerPort.Side.WATCH,worker,
            WearSportDataLayerPort.Lane.LINK){source,path,raw->receiveLink(this,source,path,raw)}
        var requested=false // worker
        @Volatile var linked=false // worker
        @Volatile var radioReady=false
        @Volatile var candidate:WearDeviceApprovalWire.Candidate?=null
        @Volatile var deviceKey:WearCaptureDeviceKey?=null
        @Volatile var transport:WearCaptureBrokerTransport?=null
        @Volatile var registering=false
        var registrationStarted=false // worker
        fun startRadio(){runCatching{radio.addListener(this).addOnSuccessListener{if(current(this))radioReady=true else radio.removeListener(this)}}}
        override fun onMessageReceived(event:MessageEvent){
            if(!current(this)||event.path!=WearDeviceApprovalWire.REPLY||event.sourceNodeId!=peer)return
            val c=WearDeviceApprovalWire.decode(event.data)?:return
            submit{if(current(this)&&candidate==c&&link.binding()?.channel==c.channel)acceptDevice(this,c)}
        }
        var offerPresented=false // worker
        var activatedAt=0L // worker
        fun close(){radioReady=false;runCatching{radio.removeListener(this)};transport?.let{WearCaptureEnrollmentMount.detachTransport(it);it.close()};proofPort.close();linkPort.close();proof.retire();link.retire()}
    }
    private fun approved(peer:String,a:WearAccountProofWire.Account)=runCatching{
        consentStore.load()==WearAccountConsentFingerprint.of(peer,a)
    }.getOrDefault(false)
    private fun current(a:Attempt)=visible&&active===a&&runCatching{selected()==a.peer}.getOrDefault(false)
    fun mount(root:LinearLayout){if(pin!=null){root.addView(status);root.addView(button)}}
    fun resume(){if(destroyed)return;visible=true;status.text=if(selected()==null)"Autoriza primero tu teléfono." else "Abre IBERFIT en tu teléfono para vincular tu cuenta.";if(selected()!=null&&consentStore.load()!=null)begin()}
    fun pause(){visible=false;stop("Vinculación en pausa.")}
    fun peerChanged(){WearCaptureEnrollmentMount.revokeLocal();stop("Autoriza tu cuenta en el teléfono.");if(!consentStore.clear())status.text="No se pudo retirar la autorización. Inténtalo de nuevo."}
    fun destroy(){if(destroyed)return;destroyed=true;pause();worker.shutdownNow();enrollmentWorker.shutdownNow();
        (status.parent as? android.view.ViewGroup)?.removeView(status)
        (button.parent as? android.view.ViewGroup)?.removeView(button)
    }
    private fun submit(run:()->Unit){runCatching{worker.execute{run()}}}
    private fun stop(message:String){
        val old=active;active=null;main.removeCallbacks(tick);dialog?.dismiss();dialog=null
        old?.close();status.text=message;button.text="Vincular cuenta";button.isEnabled=true
    }
    private fun fail(a:Attempt,message:String){main.post{if(active===a)stop(message)}}
    private fun begin(){
        if(!visible||destroyed||pin==null)return
        val peer=selected()?:run{status.text="Autoriza primero tu teléfono.";return}
        stop("Comprobando tu cuenta…")
        val a=Attempt(peer,SystemClock.elapsedRealtime());active=a;button.isEnabled=false
        if(!a.proofPort.start()||!a.linkPort.start()){stop("No se pudo conectar. Inténtalo de nuevo.");return}
        a.startRadio();main.post(tick)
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
                        if(!a.linked){a.linked=true;main.post{if(current(a)){status.text="Cuenta vinculada de forma segura.";button.text="Registrar reloj";button.isEnabled=true}}}
                        if(a.registering&&!a.registrationStarted&&a.transport?.available()==true)registerDevice(a)
                        a.link.renewIfDue()?.let{sendLink(a,it,account)}
                    }else if(a.linked||a.activatedAt>0&&SystemClock.elapsedRealtime()-a.activatedAt>=15000L){fail(a,"Se perdió la conexión. Vuelve a vincular.");return@submit}
                    a.proof.begin(a.peer,true)?.let{a.proofPort.send(a.peer,it)}
                    if(!a.registrationStarted&&SystemClock.elapsedRealtime()-a.started>=75000L){fail(a,"Vuelve a conectar desde el teléfono.");return@submit}
                }
                main.post{if(current(a))main.postDelayed(this,1000L)}
            }
        }
    }
    private fun prepareDevice(a:Attempt){
        if(!current(a)||!a.linked||!a.radioReady||a.candidate!=null)return
        button.isEnabled=false
        status.text="Preparando vinculación del reloj…"
        submit{
            val account=a.proof.current()
            val binding=a.link.binding()
            if(!current(a)||account==null||binding==null){fail(a,"Vuelve a vincular tu cuenta.");return@submit}
            val scope=account.scope()
            val marker=File(activity.noBackupFilesDir,"wear-sign-v1-"+WearExclusiveCapture.sha(
                listOf(scope.project,scope.account,scope.client).joinToString("|").toByteArray(Charsets.US_ASCII)))
            val authorized={current(a)&&a.proof.current()==account&&a.link.binding()?.channel==binding.channel}
            // A durable first-use marker is written BEFORE generating a key.
            // Uncertain creation or missing previously marked key fails closed.
            val key=WearCaptureDeviceKey.open(scope,WearExclusiveCapture.Side.WATCH,authorized,expectedProject){
                runCatching{marker.createNewFile()}.getOrDefault(false)
            }
            if(key==null||!authorized()){fail(a,"No se pudo preparar el reloj de forma segura.");return@submit}
            if(!marker.exists()&&!runCatching{marker.createNewFile()}.getOrDefault(false)){
                fail(a,"No se pudo guardar la vinculación.");return@submit
            }
            val c=WearDeviceApprovalWire.Candidate(binding.channel,key.pin)
            a.deviceKey=key;a.candidate=c
            main.post{if(current(a)){
                status.text="Comprueba este código en tu teléfono: "+c.code()
                runCatching{radio.sendMessage(a.peer,WearDeviceApprovalWire.REQUEST,c.encode())}
                    .onFailure{fail(a,"No se pudo enviar la solicitud.")}
            }}
        }
    }
    private fun acceptDevice(a:Attempt,c:WearDeviceApprovalWire.Candidate){
        if(a.registering||a.transport!=null||a.candidate!=c)return
        val key=a.deviceKey?:return
        val transport=WearCaptureBrokerTransport(activity,{runCatching{
            val b=a.link.binding()?:return@runCatching null
            if(!current(a)||a.proof.current()?.scope()!=key.scope||b.channel!=c.channel)null
            else WearCaptureRelayLane.Binding(a.peer,b.channel)
        }.getOrNull()},key::signSport,key.verifier)
        if(!transport.start()){fail(a,"No se pudo conectar al servicio.");return}
        a.transport=transport;a.registering=true
        main.post{if(current(a))status.text="Comprobando registro del reloj…"}
    }
    private fun registerDevice(a:Attempt){
        a.registrationStarted=true
        val key=a.deviceKey?:return
        val transport=a.transport?:return
        val account=a.proof.current()?:return
        val c=a.candidate?:return
        val authorized={current(a)&&a.proof.current()==account&&a.link.binding()?.channel==c.channel&&transport.available()}
        runCatching{enrollmentWorker.execute{
            // Keep no Activity, proof heartbeat or transport in the granted
            // owner's independent local-consent closure. They are online-only.
            val peer=a.peer
            val fingerprint=WearAccountConsentFingerprint.of(peer,account)
            val selection=Connected360WearQaPhoneConsent(app)
            val persisted=IBERFITWearQaDurableSelection(app,"iberfit_wear_account_consent_qa_v1")
            val local={selection.load()==peer&&persisted.load()==fingerprint}
            val mount=WearCaptureEnrollmentMount.fromCompiledPins(app,a.proof,key,transport,
                SystemClock::elapsedRealtime,local,local,{authorized()&&local()})
            val receipt=if(!cl.iberfit.nativebridge.runtime.IBERFITLegacySportAdmission.allows(app))mount?.register(authorized) else null
            main.post{if(current(a)){
                if(mount!=null&&receipt!=null&&authorized()&&!cl.iberfit.nativebridge.runtime.IBERFITLegacySportAdmission.allows(app)&&mount.install(receipt)){
                    status.text="Reloj vinculado. Ya puedes preparar tu entrenamiento."
                    button.isEnabled=false
                }else stop("No se pudo completar el registro. Inténtalo de nuevo.")
            }}
        }}.onFailure{fail(a,"No se pudo iniciar el registro.")}
    }
    private fun receiveProof(a:Attempt,source:String,path:String,raw:ByteArray){
        if(!current(a))return
        val offer=a.proof.receive(source,path,raw)?:return
        if(a.proof.current()==offer.account)return // verified same-session renewal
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
