package cl.iberfit.m26.wear

import android.app.Activity
import android.app.AlertDialog
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.location.LocationManager
import android.provider.Settings
import android.net.ConnectivityManager
import android.net.Network
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.view.View
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextView
import cl.iberfit.m26.phone.Connected360AthleticQaCore as Core
import cl.iberfit.m26.wear.experience.*
import cl.iberfit.nativebridge.wear.IBERFITWearHealthServicesBridge

/** DEBUG composition of the real service. No exported intent route, no
 * synthetic enrollment, no token passed through Activity/Intent. The missing
 * source of a verified device registration must be provided by the actual
 * account authority and backend before this UI is exposed. */
internal class WearAutonomousMount(private val service:IBERFITWearWorkoutService) {
    internal class Enrollment(
        val identity:WearAutonomousServiceOwner.Identity,
        val current:()->Boolean,
        val online:()->Boolean,
        val transport:WearAutonomousServiceOwner.Transport,
        val firstEnrollment:(()->Boolean)?=null,
        val expectedProject:String=WearAccountProofWire.PROJECT
    )
    private var owner:WearAutonomousServiceOwner?=null
    private var attached:Any?=null
    private var attachedView:Any?=null
    private var retiring=false
    private var releasePending=false
    @Volatile private var destroyed=false
    private var connectivity:ConnectivityManager?=null
    private var networkCallback:ConnectivityManager.NetworkCallback?=null
    private var mountedEnrollment:Enrollment?=null
    private lateinit var promote: (String)->Unit
    private lateinit var stop: ()->Unit

    private fun current(e:Enrollment)=!destroyed&&enrollment===e&&valid(e)
    fun handleStart(intent:Intent?,legacyBusy:Boolean,promoteForeground:(String)->Unit,stopService:()->Unit):Boolean {
        main()
        if(intent?.action!=ACTION)return false
        // All malformed/stale start intents are consumed, never interpreted as
        // legacy commands and never trusted for identity or authorization.
        val p=pending ?: return true
        if(intent.getStringExtra(EXTRA)!=p.ticket||visible!==p.view||p.view.activity.isFinishing||p.view.activity.isDestroyed||!p.view.activity.hasWindowFocus()||
            !valid(p.enrollment)||enrollment!==p.enrollment||permissions(p.view.activity).isNotEmpty()||!gpsEnabled(p.view.activity)||legacyBusy)return true
        if(!synchronized(gate){gate.claim(p.view,p.ticket,this,true,legacyBusy,now())})return true
        pending=null;active=this;mountedEnrollment=p.enrollment
        promote=promoteForeground;stop=stopService
        try {
            // The original service receives the successful OS foreground receipt.
            // The callback never starts Health Services from a background intent.
            promote("Preparando captura")
            check(gate.admitNativeOwner(this))
            val e=p.enrollment
            owner=WearAutonomousServiceOwner(service,IBERFITWearHealthServicesBridge.sharedCaptureLease(),
                e.identity,{current(e)},{!destroyed&&service.autonomousForegroundConfirmed()},{current(e)&&runCatching(e.online).getOrDefault(false)},
                e.transport,e.firstEnrollment,{blocked()})
            requireNotNull(owner).start()
            observeConnectivity()
            attach(p.view)
        } catch(_:Exception) {
            // Failed promotion admitted no native owner. Only this case may
            // unwind the claim without a native stop/idle receipt.
            if(gate.abortBeforeNativeOwner(this)){
                active=null;mountedEnrollment=null
                visible?.let{idlePanel(it);it.detail.text="No se pudo preparar el servicio. Revisa los permisos."}
                stopService()
            }else blocked()
        }
        return true
    }
    fun hasOwner():Boolean=gate.owns(this)
    private fun detach(v:Visible?) {
        if(v!=null&&attachedView!==v)return
        val token=attached;attached=null;attachedView=null
        if(token!=null)runCatching{owner?.detach(token)}
    }
    private fun attach(v:Visible) {
        if(destroyed||visible!==v||retiring)return
        if(attachedView===v&&attached!=null)return
        detach(null)
        val e=mountedEnrollment?:return
        if(!current(e)){blocked();return}
        val o=owner?:return
        attachedView=v
        attached=runCatching{o.attach { frame ->
            if(visible===v&&attachedView===v&&current(e)&&!retiring)render(v,frame)
        }}.getOrNull()
        if(attached==null){attachedView=null;blocked()}
    }
    private fun blocked() {
        if(destroyed)return
        retiring=true
        gate.retire(this)
        detach(null)
        visible?.let{show(it,"Captura por comprobar","No se iniciará otra actividad hasta confirmar el cierre.",retry=true)}
        runCatching{owner?.revoke()}
        release()
    }
    private fun release() {
        if(releasePending||destroyed||!retiring||!gate.owns(this))return
        val o=owner?:return // partial mount: keep gate; never invent idle proof.
        releasePending=true
        try{o.tryRelease{confirmed->
            releasePending=false
            if(destroyed||active!==this)return@tryRelease
            if(gate.release(this,confirmed)){
                owner=null;mountedEnrollment=null;active=null
                visible?.let{idlePanel(it)}
                if(::stop.isInitialized)stop()
            }else visible?.let{show(it,"Captura por comprobar","Comprueba el cierre antes de empezar de nuevo.",retry=true)}
        }}catch(_:Exception){releasePending=false}
    }
    private fun observeConnectivity(){
        val manager=service.getSystemService(ConnectivityManager::class.java)?:return
        val handler=Handler(Looper.getMainLooper())
        val callback=object:ConnectivityManager.NetworkCallback(){
            override fun onAvailable(network:Network){handler.post{if(!destroyed)environmentChanged()}}
            override fun onLost(network:Network){handler.post{if(!destroyed)environmentChanged()}}
        }
        // Missing permission or OS registration failure must not fake online.
        if(runCatching{manager.registerDefaultNetworkCallback(callback)}.isSuccess){connectivity=manager;networkCallback=callback}
    }
    fun revokeEnrollment() {main();if(hasOwner())blocked()}
    fun environmentChanged(){main();if(hasOwner()&&!retiring){val e=mountedEnrollment;if(e==null||!current(e))blocked()else owner?.environmentChanged()}}
    fun destroy(){
        main();destroyed=true;detach(null)
        networkCallback?.let{runCatching{connectivity?.unregisterNetworkCallback(it)}};networkCallback=null;connectivity=null
        // Android can destroy a Service without confirming a physical stop.
        // Retain quarantine in this process. A new process must reconcile
        // owned native exercise and server reservation, never blindly end it.
        if(gate.owns(this)){runCatching{owner?.revoke()};gate.destroyed(this)}
        if(active===this)active=null
    }
    private fun perform(v:Visible,f:WearAutonomousHost.Frame,a:WearAutonomousHost.Action,sport:Core.Sport?=null){
        val token=attached?:return
        if(retiring||visible!==v||attachedView!==v||a !in f.actions)return
        if(a==WearAutonomousHost.Action.PERMISSIONS){requestPermissions(v);return}
        if(a==WearAutonomousHost.Action.OPEN_PHONE){v.detail.text="Abre IBERFIT en el teléfono para comprobar la vinculación.";return}
        fun submit(confirmed:Boolean){if(visible===v&&attached===token&&attachedView===v&&!retiring)owner?.action(token,f.token,a,sport,confirmed)}
        if(a==WearAutonomousHost.Action.FINISH||a==WearAutonomousHost.Action.RECOVER_BOUND){
            v.dialog?.dismiss()
            v.dialog=AlertDialog.Builder(v.activity).setTitle(if(a==WearAutonomousHost.Action.FINISH)"¿Finalizar actividad?" else "¿Conservar y cerrar?")
                .setNegativeButton("Volver",null).setPositiveButton("Confirmar"){_,_->submit(true)}.create()
            v.dialog?.show()
        }else submit(false)
    }
    private fun render(v:Visible,f:WearAutonomousHost.Frame){
        val copy=WearAutonomousUi.copy(f);v.title.text=copy.title
        val metrics=listOfNotNull(f.activeMs?.let{val s=it/1000;String.format(java.util.Locale.ROOT,"%02d:%02d:%02d",s/3600,(s/60)%60,s%60)},
            f.meters?.let{String.format(java.util.Locale.forLanguageTag("es-CL"),"%.2f km",it/1000.0)},f.bpm?.let{"$it ppm"})
        v.detail.text=if(metrics.isEmpty())copy.detail else copy.detail+"\n"+metrics.joinToString(" · ")
        // Do not replace the touch targets every tick: control generation is
        // frame token/actions only. Stable buttons read the current frame.
        v.frame=f
        val structural=Pair(f.stage,f.actions)
        if(v.structure==structural)return
        v.structure=structural;v.buttons.removeAllViews();v.dialog?.dismiss();v.dialog=null
        if(WearAutonomousHost.Action.START in f.actions){
            listOf(Core.Sport.WALKING to "Caminar",Core.Sport.RUNNING to "Correr",Core.Sport.CYCLING to "Ciclismo").forEach{(sport,name)->
                button(v,name){v.frame?.let{perform(v,it,WearAutonomousHost.Action.START,sport)}}
            }
        }
        copy.actions.filterKeys{it!=WearAutonomousHost.Action.START}.forEach{(a,label)->button(v,label){v.frame?.let{perform(v,it,a)}}}
        if(f.stage in setOf(WearAutonomousHost.Stage.READY,WearAutonomousHost.Stage.SYNCED,WearAutonomousHost.Stage.RECOVERED)){
            button(v,"Cerrar captura"){if(visible===v&&v.frame?.stage in setOf(WearAutonomousHost.Stage.READY,WearAutonomousHost.Stage.SYNCED,WearAutonomousHost.Stage.RECOVERED))blocked()}
        }
    }

    private class Visible(val activity:Activity,val panel:LinearLayout,val title:TextView,val detail:TextView,val buttons:LinearLayout) {
        var dialog:AlertDialog?=null
        var frame:WearAutonomousHost.Frame?=null
        var structure:Pair<WearAutonomousHost.Stage,Set<WearAutonomousHost.Action>>?=null
    }
    private data class Pending(val view:Visible,val ticket:String,val enrollment:Enrollment)
    companion object {
        private const val ACTION="cl.iberfit.m26.wear.AUTONOMOUS_START_INTERNAL"
        private const val EXTRA="cl.iberfit.m26.wear.AUTONOMOUS_GESTURE"
        private const val PERMISSION_REQUEST=5771
        private val gate=WearCaptureMountGate()
        private var visible:Visible?=null
        private var pending:Pending?=null
        private var active:WearAutonomousMount?=null
        @Volatile private var enrollment:Enrollment?=null
        private fun now()=SystemClock.elapsedRealtime()
        private fun main()=check(Looper.myLooper()==Looper.getMainLooper()){"WEAR_MOUNT_MAIN"}
        private fun valid(e:Enrollment)=WearAccountProofWire.supported(e.expectedProject)&&e.identity.scope.project==e.expectedProject&&e.identity.device.matches(Regex("[a-f0-9]{64}"))&&runCatching(e.current).getOrDefault(false)
        /** Only the native account owner may supply verified canonical device
         * authority. No caller from WebView/Intent/Data Layer. Must be valid
         * for offline capture independently of phone-link heartbeat, and must
         * fail on local revocation. No production route or fake setter. */
        internal fun installFromVerifiedNativeOwner(next:Enrollment):Boolean {
            main()
            if(!synchronized(gate){gate.legacyAllowed(now())}||IBERFITWearWorkoutService.isLegacyServiceRunning()||!valid(next))return false
            enrollment=next;visible?.let{idlePanel(it)};return true
        }
        internal fun retireEnrollment(expected:Enrollment) {
            main();if(enrollment!==expected)return
            enrollment=null
            pending?.let{synchronized(gate){gate.cancel(it.view,it.ticket,now())}};pending=null
            active?.revokeEnrollment()
            if(active==null)visible?.let{idlePanel(it)}
        }
        internal fun transportChanged(){main();active?.environmentChanged()}
        fun legacyAllowed():Boolean=synchronized(gate){gate.legacyAllowed(now())}
        fun activityResumed(activity:Activity,root:LinearLayout) {
            main();visible?.let{activityPaused(it.activity)}
            val panel=LinearLayout(activity).apply{orientation=LinearLayout.VERTICAL}
            val title=TextView(activity).apply{textSize=18f;setTextColor(activity.getColor(R.color.iberfit_color_text_primary))}
            val detail=TextView(activity).apply{textSize=14f;setTextColor(activity.getColor(R.color.iberfit_color_text_secondary))}
            val buttons=LinearLayout(activity).apply{orientation=LinearLayout.VERTICAL}
            panel.addView(title);panel.addView(detail);panel.addView(buttons);root.addView(panel,minOf(1,root.childCount))
            val v=Visible(activity,panel,title,detail,buttons);visible=v
            if(enrollment==null&&active==null&&legacyAllowed()){panel.visibility=View.GONE;return}
            val m=active
            if(m!=null){if(m.retiring)show(v,"Captura por comprobar","Confirma el cierre de la captura anterior.",retry=true)else{show(v,"Preparando…","Comprobando el registro.");m.attach(v);m.environmentChanged()}}
            else idlePanel(v)
        }
        fun activityPaused(activity:Activity){
            main();val v=visible?:return
            if(v.activity!==activity)return
            visible=null
            pending?.takeIf{it.view===v}?.let{synchronized(gate){gate.cancel(v,it.ticket,now())};pending=null}
            active?.detach(v)
            v.dialog?.dismiss();v.dialog=null
            (v.panel.parent as? android.view.ViewGroup)?.removeView(v.panel)
        }
        fun permissionsChanged(activity:Activity,code:Int){
            main();if(code!=PERMISSION_REQUEST||visible?.activity!==activity)return
            active?.environmentChanged()
            if(active==null)visible?.let{idlePanel(it)}
        }
        private fun permissions(a:Activity)=WearCapturePermissionPolicy.missing(Build.VERSION.SDK_INT,a.applicationInfo.targetSdkVersion){a.checkSelfPermission(it)==PackageManager.PERMISSION_GRANTED}
        private fun gpsEnabled(a:Activity)=runCatching{a.getSystemService(LocationManager::class.java)?.isProviderEnabled(LocationManager.GPS_PROVIDER)==true}.getOrDefault(false)
        private fun requestPermissions(v:Visible){
            if(visible!==v||v.activity.isFinishing||v.activity.isDestroyed)return
            val missing=permissions(v.activity)
            if(missing.isNotEmpty())v.activity.requestPermissions(missing.toTypedArray(),PERMISSION_REQUEST)
            else if(!gpsEnabled(v.activity)) {
                if(runCatching{v.activity.startActivity(Intent(Settings.ACTION_LOCATION_SOURCE_SETTINGS))}.isFailure)v.detail.text="Activa la ubicación desde los ajustes del reloj."
            } else v.detail.text="Los permisos están concedidos. Comprueba el estado de captura."
        }
        private fun idlePanel(v:Visible){
            val e=enrollment
            if(e==null&&active==null&&legacyAllowed()){v.panel.visibility=View.GONE;return}
            v.panel.visibility=View.VISIBLE
            if(!synchronized(gate){gate.legacyAllowed(now())}){show(v,"Captura por comprobar","El cierre anterior no está confirmado.");return}
            if(e==null||!valid(e)){show(v,"Vincula tu reloj","Abre IBERFIT en el teléfono.");return}
            show(v,"Entrenamiento autónomo","Captura desde el reloj. La actividad se conserva hasta su sincronización.")
            if(permissions(v.activity).isNotEmpty()||!gpsEnabled(v.activity))button(v,"Revisar permisos y ubicación"){requestPermissions(v)}
            else button(v,"Preparar entrenamiento"){
                // Explicit gesture. Permission return, link renewals and boot
                // NEVER trigger startForegroundService automatically.
                if(visible!==v||enrollment!==e||!valid(e)||!v.activity.hasWindowFocus()||permissions(v.activity).isNotEmpty()||!gpsEnabled(v.activity))return@button
                val r=synchronized(gate){gate.request(v,IBERFITWearWorkoutService.isLegacyServiceRunning(),now())}
                if(r==null){v.detail.text="Finaliza la captura actual antes de continuar.";return@button}
                pending=Pending(v,r,e)
                show(v,"Preparando…","Comprobando disponibilidad.")
                if(runCatching{v.activity.startForegroundService(Intent(v.activity,IBERFITWearWorkoutService::class.java).setAction(ACTION).putExtra(EXTRA,r))}.isFailure){
                    synchronized(gate){gate.cancel(v,r,now())};pending=null;idlePanel(v);v.detail.text="No se pudo preparar el servicio. Inténtalo de nuevo."
                }else v.panel.postDelayed({
                    if(pending?.ticket==r){synchronized(gate){gate.cancel(v,r,now())};pending=null;if(visible===v)idlePanel(v)}
                },5000)
            }
        }
        private fun show(v:Visible,title:String,detail:String,retry:Boolean=false){
            v.title.text=title;v.detail.text=detail;v.frame=null;v.structure=null;v.buttons.removeAllViews()
            if(retry)button(v,"Comprobar cierre"){if(visible===v)active?.release()}
        }
        private fun button(v:Visible,label:String,run:()->Unit){
            v.buttons.addView(Button(v.activity).apply{text=label;minHeight=(48*resources.displayMetrics.density).toInt();setOnClickListener{if(visible===v)run()}})
        }
    }
}
