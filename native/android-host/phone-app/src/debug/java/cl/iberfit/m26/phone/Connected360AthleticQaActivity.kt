package cl.iberfit.m26.phone

import cl.iberfit.nativebridge.runtime.IBERFITLegacySportAdmission
import android.Manifest
import android.app.Activity
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.os.*
import android.widget.*
import java.text.DateFormat
import java.util.Date
import java.util.Locale

/** Standalone DEBUG-only route. No account, no remote synchronization and no
 * automatic sensor activation. Journal is private to this test installation. */
class Connected360AthleticQaActivity:Activity(){
    private val handler=Handler(Looper.getMainLooper())
    private lateinit var status:TextView
    private lateinit var metrics:TextView
    private lateinit var history:TextView
    private lateinit var sport:Spinner
    private lateinit var pulse:CheckBox
    private lateinit var withoutWear:CheckBox
    private lateinit var wearStatus:TextView
    private lateinit var linkWear:Button
    private lateinit var start:Button
    private lateinit var pause:Button
    private lateinit var resume:Button
    private lateinit var finish:Button
    private lateinit var recover:Button
    private lateinit var saveRecovered:Button
    private lateinit var retry:Button
    private var journal:Connected360AthleticQaCodec.Journal?=null
    private var loading=false
    private var failure=false
    private var previousBusy=false
    private var destroyed=false
    private val tick=object:Runnable{override fun run(){render();handler.postDelayed(this,500)}}
    private fun dp(value:Int)=(value*resources.displayMetrics.density).toInt()
    private fun label(value:String,size:Float=16f)=TextView(this).apply{text=value;textSize=size;setTextColor(Color.rgb(19,34,28));setPadding(0,dp(8),0,dp(8))}
    private fun button(value:String,action:()->Unit)=Button(this).apply{text=value;minHeight=dp(48);setOnClickListener{action()}}
    override fun onCreate(savedInstanceState:Bundle?){
        super.onCreate(savedInstanceState)
        val body=LinearLayout(this).apply{orientation=LinearLayout.VERTICAL;setPadding(dp(20),dp(32),dp(20),dp(24));setBackgroundColor(Color.rgb(245,245,240))}
        body.addView(label("IBERFIT · MOTOR DEPORTIVO QA",22f))
        body.addView(label("Prueba nativa local. GPS y cronómetro sin navegador. Guarda únicamente resúmenes cifrados en este teléfono; no guarda rutas, no vincula tu cuenta y no envía datos. El pulsómetro Bluetooth preferido es opcional; un reloj de prueba ya vinculado se usará automáticamente. Se guardan solo métricas agregadas."))
        status=label("Cargando historial…",17f);body.addView(status)
        metrics=label("",24f).apply{setBackgroundColor(Color.rgb(19,34,28));setTextColor(Color.rgb(245,245,240));setPadding(dp(16),dp(16),dp(16),dp(16))};body.addView(metrics)
        sport=Spinner(this).apply{adapter=ArrayAdapter(this@Connected360AthleticQaActivity,android.R.layout.simple_spinner_dropdown_item,listOf("Caminata","Carrera","Ciclismo"));setSelection(1)};body.addView(sport)
        pulse=CheckBox(this).apply{text="Usar pulsómetro Bluetooth ya configurado (opcional)";setTextColor(Color.rgb(19,34,28));minHeight=dp(48)};body.addView(pulse)
        wearStatus=label("");body.addView(wearStatus)
        withoutWear=CheckBox(this).apply{text="Entrenar sin el reloj vinculado";setTextColor(Color.rgb(19,34,28));minHeight=dp(48)};body.addView(withoutWear)
        linkWear=button("Gestionar vinculación del reloj QA"){startActivity(Intent(this,PhoneMainActivity::class.java))};body.addView(linkWear)
        start=button("Comenzar entrenamiento"){requestStart(false)};body.addView(start)
        pause=button("Pausar"){command(Connected360AthleticQaService.PAUSE)};body.addView(pause)
        resume=button("Reanudar"){command(Connected360AthleticQaService.RESUME)};body.addView(resume)
        finish=button("Finalizar y guardar"){command(Connected360AthleticQaService.FINISH)};body.addView(finish)
        recover=button("Continuar actividad recuperada"){requestStart(true)};body.addView(recover)
        saveRecovered=button("Guardar actividad recuperada sin continuar"){Connected360AthleticQaService.finishRecovered(this);render()};body.addView(saveRecovered)
        retry=button("Volver a leer historial"){load()};body.addView(retry)
        body.addView(label("Historial local",20f));history=label("");body.addView(history)
        setContentView(ScrollView(this).apply{
            isFillViewport=true;addView(body)
            setOnApplyWindowInsetsListener { v,insets ->
                if(Build.VERSION.SDK_INT>=30){val safe=insets.getInsets(android.view.WindowInsets.Type.systemBars() or android.view.WindowInsets.Type.displayCutout());v.setPadding(safe.left,safe.top,safe.right,safe.bottom)}
                else { @Suppress("DEPRECATION") v.setPadding(insets.systemWindowInsetLeft,insets.systemWindowInsetTop,insets.systemWindowInsetRight,insets.systemWindowInsetBottom) }
                insets
            }
        })
        render()
    }
    private fun load(){
        if(loading||Connected360AthleticQaService.busy)return
        loading=true;failure=false;render()
        Connected360AthleticQaStore.io.execute{
            val result=runCatching{Connected360AthleticQaStore.repository(this).read()}
            handler.post{if(!destroyed){loading=false;failure=result.isFailure;journal=result.getOrNull();render()}}
        }
    }
    private fun requestStart(recovery:Boolean){
        if (!IBERFITLegacySportAdmission.allows(this)) { status.text="Inicia la actividad desde el reloj vinculado.";return }
        if(loading||failure||journal==null||Connected360AthleticQaService.busy)return
        val permissions=mutableListOf<String>()
        if(checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION)!=PackageManager.PERMISSION_GRANTED){permissions.add(Manifest.permission.ACCESS_FINE_LOCATION);permissions.add(Manifest.permission.ACCESS_COARSE_LOCATION)}
        if(Build.VERSION.SDK_INT>=33&&checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)!=PackageManager.PERMISSION_GRANTED)permissions.add(Manifest.permission.POST_NOTIFICATIONS)
        val expectedWear=Connected360WearQaPreference(this).load()?.takeUnless{withoutWear.isChecked}
        val useWear=expectedWear!=null
        if(!useWear&&pulse.isChecked&&Build.VERSION.SDK_INT>=31&&checkSelfPermission(Manifest.permission.BLUETOOTH_CONNECT)!=PackageManager.PERMISSION_GRANTED)permissions.add(Manifest.permission.BLUETOOTH_CONNECT)
        if(permissions.isNotEmpty()){requestPermissions(permissions.toTypedArray(),3626);return}
        val ticket=Connected360AthleticQaService.reserve()?:return
        try{
            startForegroundService(Intent(this,Connected360AthleticQaService::class.java).setAction(Connected360AthleticQaService.START)
                .putExtra("ticket",ticket).putExtra("sport",Connected360AthleticQaCore.Sport.values()[sport.selectedItemPosition].name).putExtra("recover",recovery).putExtra("pulse",!useWear&&pulse.isChecked).putExtra("withoutWear",withoutWear.isChecked).putExtra("expectedWear",expectedWear))
        }catch(_:Exception){Connected360AthleticQaService.cancelReservation(ticket)}
        render()
    }
    private fun command(action:String){
        val ticket=Connected360AthleticQaService.view.ticket?:return
        try{startService(Intent(this,Connected360AthleticQaService::class.java).setAction(action).putExtra("ticket",ticket))}
        catch(_:Exception){status.text="No se pudo enviar la orden. Usa la notificación para finalizar."}
    }
    private fun pulseSummary(r:Connected360AthleticQaCore.Record):String {
        val p=r.pulse
        return if(p.count==0)"" else "\nFC media por muestras: ${String.format(Locale.getDefault(),"%.0f",p.average)} lpm · mín. ${p.min} · máx. ${p.max} · ${p.count} muestras válidas"
    }
    private fun duration(ms:Long)=String.format(Locale.getDefault(),"%02d:%02d:%02d",ms/3600000,ms/60000%60,ms/1000%60)
    private fun name(r:Connected360AthleticQaCore.Record)=when(r.sport){Connected360AthleticQaCore.Sport.WALKING->"Caminata";Connected360AthleticQaCore.Sport.RUNNING->"Carrera";Connected360AthleticQaCore.Sport.CYCLING->"Ciclismo"}
    private fun distance(r:Connected360AthleticQaCore.Record)=String.format(Locale.getDefault(),"%.2f km",r.meters/1000)
    private fun performance(r:Connected360AthleticQaCore.Record):String {
        if(r.meters<10 || r.activeMs<1000)return ""
        return if(r.sport==Connected360AthleticQaCore.Sport.CYCLING)String.format(Locale.getDefault(),"\n%.1f km/h · media orientativa",r.meters*3600/r.activeMs)
        else { val seconds=(r.activeMs/r.meters).toLong();String.format(Locale.getDefault(),"\n%d:%02d min/km · ritmo orientativo",seconds/60,seconds%60) }
    }
    private fun render(){
        val v=Connected360AthleticQaService.view;val busy=v.ticket!=null
        if(previousBusy&&!busy){previousBusy=false;load();return};previousBusy=busy
        val saved=journal?.current;val r=if(busy)v.record else saved?:v.record
        status.text=when{
            loading->"Leyendo archivo protegido…"
            failure->"Archivo no disponible. No se sobrescribirá."
            busy->when(v.status){"starting"->"Preparando captura…";"paused"->"En pausa";"saving"->"Guardando sesión…";else->"Entrenamiento en curso"}
            v.status=="storage-error"->"No se confirmó el guardado. Revisa la actividad recuperada."
            saved!=null->"Actividad recuperable. No se ha añadido tiempo desde el cierre."
            v.status=="saved"->"Entrenamiento guardado"
            v.status in setOf("start-failed","recovery-required","start-cancelled")->"No se pudo iniciar. Revisa permisos e historial."
            else->"Preparado para entrenar"
        }
        metrics.text=if(r==null)"00:00:00\n0,00 km" else "${duration(r.activeMs)}   ${distance(r)}\n${name(r)} · ${r.fixes} muestras GPS\n${r.screenOffFixes} recepciones con pantalla no interactiva"+performance(r)+(if(r.partial)"\nRegistro parcial" else "")+pulseSummary(r)+(if(busy&&v.pulseStatus!="off") "\nPulso en directo: "+(v.livePulse?.let{"$it lpm"}?:when(v.pulseStatus){"paused"->"en pausa";"stop-unconfirmed"->"cierre no confirmado: revisa el reloj";"connecting"->"conectando";else->"sin señal válida"}) else "")
        val available=!busy&&!loading&&!failure&&journal!=null
        val sensorAvailable=!Connected360AthleticQaService.shutdownUncertain&&!Connected360GpsQaService.shutdownUncertain&&!Connected360GpsQaService.active&&!Connected360GpsQaService.bridgeLease.busy
        start.isEnabled=available&&sensorAvailable&&saved==null&&(journal?.history?.size?:0)<Connected360AthleticQaCodec.MAX_HISTORY
        sport.isEnabled=start.isEnabled
        val linked=Connected360WearQaPreference(this).load()!=null
        wearStatus.text=when {
            Connected360WearQaCapture.gate.isUncertain()->"Cierre del reloj no confirmado. Detén la captura en el reloj y reinicia el proceso de prueba antes de volver a usarlo. GPS disponible."
            linked->"Reloj de prueba vinculado · uso automático al comenzar"
            else->"Sin reloj vinculado · GPS disponible"
        }
        withoutWear.visibility=if(linked)android.view.View.VISIBLE else android.view.View.GONE
        withoutWear.isEnabled=available&&sensorAvailable
        linkWear.isEnabled=available&&(Connected360WearQaCapture.gate.available()||Connected360WearQaCapture.gate.isUncertain())
        pulse.isEnabled=available&&sensorAvailable&&(!linked||withoutWear.isChecked)
        recover.isEnabled=available&&sensorAvailable&&saved!=null&&saved.activeMs<Connected360AthleticQaCore.MAX_MS
        saveRecovered.isEnabled=available&&saved!=null
        pause.isEnabled=busy&&!v.writing&&v.record?.state==Connected360AthleticQaCore.State.RUNNING
        resume.isEnabled=busy&&!v.writing&&v.record?.state==Connected360AthleticQaCore.State.PAUSED
        finish.isEnabled=busy&&v.record!=null&&v.status!="saving"
        retry.isEnabled=!busy&&!loading
        history.text=if(failure)"No se ha podido leer." else if(journal?.history.isNullOrEmpty())"Todavía no hay actividades guardadas." else journal!!.history.joinToString("\n\n"){"${name(it)} · ${DateFormat.getDateTimeInstance(DateFormat.SHORT,DateFormat.SHORT).format(Date(it.startedEpochMs))}\n${duration(it.activeMs)} · ${distance(it)}"+(if(it.partial)" · parcial" else "")+pulseSummary(it)}
        if(!busy&&(journal?.history?.size?:0)>=Connected360AthleticQaCodec.MAX_HISTORY)history.append("\n\nLímite de prueba alcanzado. No se eliminarán registros automáticamente.")
    }
    override fun onResume(){super.onResume();load();handler.removeCallbacks(tick);tick.run()}
    override fun onPause(){handler.removeCallbacks(tick);super.onPause()}
    override fun onDestroy(){destroyed=true;handler.removeCallbacksAndMessages(null);super.onDestroy()}
}
