package cl.iberfit.m26.phone

import cl.iberfit.nativebridge.runtime.IBERFITLegacySportAdmission
import android.Manifest
import android.app.*
import android.content.Intent
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.location.*
import android.os.*
import java.util.UUID
import cl.iberfit.nativebridge.runtime.IBERFITPreferredBleHeartRateRuntime
import cl.iberfit.nativebridge.runtime.IBERFITWearDataLayerRuntime
import cl.iberfit.nativebridge.heartrate.IBERFITHeartRateQuality
import cl.iberfit.nativebridge.heartrate.IBERFITHeartRateContactStatus

/** Independent DEBUG proof. Native owns the session; no JS lease, account or
 * network. Explicit foreground start/resume; never restart capture on boot. */
class Connected360AthleticQaService : Service(), LocationListener {
    companion object {
        const val START="cl.iberfit.qa.athletic.START"
        const val PAUSE="cl.iberfit.qa.athletic.PAUSE"
        const val RESUME="cl.iberfit.qa.athletic.RESUME"
        const val FINISH="cl.iberfit.qa.athletic.FINISH"
        private const val CHANNEL="iberfit_athletic_qa"
        private const val NOTIFICATION=36026
        internal data class View(val ticket:String?,val record:Connected360AthleticQaCore.Record?,val status:String,val writing:Boolean,val livePulse:Int?=null,val pulseStatus:String="off")
        // All reservations and lifecycle changes occur on the main looper.
        internal var view=View(null,null,"idle",false); private set
        internal var shutdownUncertain=false; private set
        private var claimedTicket:String?=null
        internal val busy get()=view.ticket!=null
        internal fun reserve():String? {
            if(Connected360AuthenticatedAthleticService.busy||busy||shutdownUncertain||Connected360GpsQaService.active||Connected360GpsQaService.bridgeLease.busy||Connected360GpsQaService.shutdownUncertain)return null
            return UUID.randomUUID().toString().also{ id ->
                view=View(id,null,"starting",true)
                Handler(Looper.getMainLooper()).postDelayed({cancelReservation(id)},10_000)
            }
        }
        internal fun finishRecovered(context: android.content.Context):Boolean {
            if(busy)return false
            val t=UUID.randomUUID().toString(); view=View(t,null,"saving",true)
            val app=context.applicationContext
            Connected360AthleticQaStore.io.execute {
                val result=runCatching{
                    val repo=Connected360AthleticQaStore.repository(app)
                    val r=requireNotNull(repo.read().current)
                    val final=Connected360AthleticQaCore.recover(r).finish(0,endedEpochMs=System.currentTimeMillis())
                    repo.checkpoint(final); final
                }
                Handler(Looper.getMainLooper()).post {
                    if(view.ticket==t)view=View(null,result.getOrNull(),if(result.isSuccess)"saved" else "storage-error",false)
                }
            }
            return true
        }
        internal fun cancelReservation(ticket:String) { if(view.ticket==ticket && view.status=="starting" && claimedTicket!=ticket)view=View(null,null,"start-failed",false) }
    }
    private val handler=Handler(Looper.getMainLooper())
    private var ticket:String?=null
    private var core:Connected360AthleticQaCore?=null
    private var manager:LocationManager?=null
    private var registered=false
    private var writing=false
    private var closing=false
    private var destroyed=false
    private var lastSaved=0L
    private var serviceStarted=0L
    private var terminalView:View?=null
    private var wearPeer:String?=null
    private var wearSession:Connected360AthleticQaWearSession?=null
    private var wearSelected=false
    private var pulseEnabled=false
    private var pulseStatus="off"
    private var pulseExecution:String?=null
    private var pulseSensor:IBERFITPreferredBleHeartRateRuntime?=null
    private fun pulsePermission()=Build.VERSION.SDK_INT<31||checkSelfPermission(Manifest.permission.BLUETOOTH_CONNECT)==PackageManager.PERMISSION_GRANTED
    private fun startWear(peer:String) {
        val preference=Connected360WearQaPreference(this)
        val existing=wearSession
        if(existing!=null){existing.resume();return}
        val transport=IBERFITWearDataLayerRuntime(applicationContext,onSample={ sample ->
            val execution=sample.opt("executionId") as? String
            val bpm=Connected360AthleticQaWearSample.bpm(sample.opt("provider") as? String,
                sample.opt("quality") as? String,sample.opt("contactStatus") as? String,
                sample.opt("deviceType") as? String,(sample.opt("heartRateBpm") as? Number)?.toDouble())
            val epoch=(sample.opt("recordedAtEpochMs") as? Number)?.toLong()
            if(!destroyed&&!closing&&execution!=null&&wearSession?.permits(execution)==true&&bpm!=null&&epoch!=null){
                val n=now()
                if(core?.acceptPulse(bpm,epoch,System.currentTimeMillis(),n,n,Connected360AthleticQaPulse.Source.WEAR_OS)==true){pulseStatus="active";publish("running")}
            }
        },requiredPeer={ preference.load()?.takeIf{it==peer} })
        val session=Connected360AthleticQaWearSession(Connected360WearQaCapture.gate,
            {preference.load()==peer},{UUID.randomUUID().toString()},
            {action,id,done->transport.sendCommand(action,id,done)},
            {status->
                pulseStatus=status
                if(status!="waiting"&&status!="connecting")core?.invalidatePulse()
                if(!destroyed&&!closing)publish(if(core?.snapshot(now())?.state==Connected360AthleticQaCore.State.PAUSED)"paused" else "running")
            },{transport.stopListening()})
        wearSession=session
        transport.startListening()
        session.resume()
    }
    private fun startPulse(){
        if(wearSelected){try{wearPeer?.let(::startWear)?:run{pulseStatus="unavailable"}}catch(_:Exception){wearSession?.close();pulseStatus="unavailable"};return}
        if(!pulseEnabled||!pulsePermission()){pulseStatus=if(pulseEnabled)"unavailable" else "off";return}
        check(pulseSensor==null&&pulseExecution==null)
        val execution=UUID.randomUUID().toString(); pulseExecution=execution; pulseStatus="connecting"
        try {
            val sensor=IBERFITPreferredBleHeartRateRuntime(this,onSample={ sample ->
                val receipt=now()
                handler.post {
                    if(!destroyed&&!closing&&pulseExecution==execution&&sample.executionId==execution&&pulsePermission()&&
                        sample.quality==IBERFITHeartRateQuality.VALID&&sample.contactStatus!=IBERFITHeartRateContactStatus.NOT_DETECTED&&
                        sample.isPhysiologicallyPlausible&&sample.bpm%1.0==0.0) {
                        val n=now()
                        if(core?.acceptPulse(sample.bpm.toInt(),sample.recordedAtEpochMs?:sample.receivedAtEpochMs,System.currentTimeMillis(),receipt,n,Connected360AthleticQaPulse.Source.BLE_DIRECT)==true){
                            pulseStatus="active"; publish("running")
                        }
                    }
                }
            },onProviderError={ _ -> handler.post { if(pulseExecution==execution){stopPulse();pulseStatus="unavailable";if(!closing)publish("running")} } })
            pulseSensor=sensor
            if(!sensor.hasPreferredDevice()||!sensor.start(execution)){stopPulse();pulseStatus="unavailable"}
        }catch(_:Exception){stopPulse();pulseStatus="unavailable"}
    }
    private fun stopPulse(){
        if(wearSelected){core?.invalidatePulse();if(closing)wearSession?.close() else wearSession?.pause();return}
        pulseExecution=null; core?.invalidatePulse(); val sensor=pulseSensor; pulseSensor=null
        val ok=runCatching{sensor?.stop()}.isSuccess
        if(!ok)pulseEnabled=false
        pulseStatus=if(!ok)"unavailable" else if(pulseEnabled)"paused" else "off"
    }
    private fun now()=SystemClock.elapsedRealtime()
    private fun publish(status:String) { val t=ticket?:return; if(view.ticket==t){val n=now();view=View(t,core?.snapshot(n),status,writing,core?.livePulse(n),pulseStatus)} }
    private fun allowed():Boolean {
        val nm=getSystemService(NotificationManager::class.java)?:return false
        return checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION)==PackageManager.PERMISSION_GRANTED &&
            (Build.VERSION.SDK_INT<33||checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)==PackageManager.PERMISSION_GRANTED) &&
            nm.areNotificationsEnabled() && (nm.getNotificationChannel(CHANNEL)?.importance ?: NotificationManager.IMPORTANCE_NONE)!=NotificationManager.IMPORTANCE_NONE
    }
    private fun foreground(id:String) {
        val nm=requireNotNull(getSystemService(NotificationManager::class.java))
        nm.createNotificationChannel(NotificationChannel(CHANNEL,"Entrenamiento local IBERFIT QA",NotificationManager.IMPORTANCE_LOW))
        check(allowed())
        val stop=Intent(this,Connected360AthleticQaService::class.java).setAction(FINISH).putExtra("ticket",id)
            .setData(android.net.Uri.parse("iberfit-qa://athletic-finish/$id"))
        val stopPi=PendingIntent.getService(this,0,stop,PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        val open=PendingIntent.getActivity(this,0,Intent(this,Connected360AthleticQaActivity::class.java),PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        val notification=Notification.Builder(this,CHANNEL).setSmallIcon(android.R.drawable.ic_menu_mylocation)
            .setContentTitle("IBERFIT · entrenamiento local QA").setContentText("Sesión nativa de prueba · toca para abrir")
            .setContentIntent(open).setOngoing(true).addAction(Notification.Action.Builder(null,"Finalizar",stopPi).build()).build()
        if(Build.VERSION.SDK_INT>=29) {
            val types=ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION or (if(pulseEnabled)ServiceInfo.FOREGROUND_SERVICE_TYPE_CONNECTED_DEVICE else 0)
            startForeground(NOTIFICATION,notification,types)
        } else startForeground(NOTIFICATION,notification)
    }
    override fun onBind(intent:Intent?):IBinder?=null
    override fun onStartCommand(intent:Intent?,flags:Int,startId:Int):Int {
        val id=intent?.getStringExtra("ticket")
        if(intent?.action in setOf(START,RESUME)&&!IBERFITLegacySportAdmission.allows(this)){
            if(ticket==null){if(id!=null)cancelReservation(id);stopSelf(startId)}
            return START_NOT_STICKY
        }
        if(intent?.action==START && ticket==null && id!=null && view.ticket==id && view.status=="starting") {
            ticket=id; claimedTicket=id; serviceStarted=now()
            val expectedWear=intent.getStringExtra("expectedWear")
            wearSelected=expectedWear!=null&&!intent.getBooleanExtra("withoutWear",false)
            wearPeer=if(wearSelected)Connected360WearQaPreference(this).load()?.takeIf{it==expectedWear} else null
            pulseEnabled=!wearSelected&&intent.getBooleanExtra("pulse",false)&&pulsePermission()
            try { foreground(id); load(intent.getStringExtra("sport"),intent.getBooleanExtra("recover",false)) }
            catch(_:Exception){ fail("start-failed") }
        } else if(id!=null && ticket==id && !closing) {
            when(intent?.action){ PAUSE->pause(); RESUME->resume(); FINISH->finish(false) }
        } else if(ticket==null) stopSelf(startId)
        return START_NOT_STICKY
    }
    private fun load(sport:String?,recover:Boolean) {
        writing=true; publish("starting")
        Connected360AthleticQaStore.io.execute {
            val result=runCatching{Connected360AthleticQaStore.repository(this).read()}
            handler.post {
                if(destroyed||closing)return@post
                writing=false
                try {
                    val journal=result.getOrThrow(); val saved=journal.current
                    core=if(recover) {
                        val r=requireNotNull(saved); Connected360AthleticQaCore.recover(r).also{it.resume(now())}
                    } else {
                        check(saved==null && journal.history.size<Connected360AthleticQaCodec.MAX_HISTORY)
                        Connected360AthleticQaCore.start(UUID.randomUUID().toString(),Connected360AthleticQaCore.Sport.valueOf(requireNotNull(sport)),now(),System.currentTimeMillis())
                    }
                    save("starting") { startGps(); startPulse(); publish("running"); handler.post(tick) }
                } catch(_:Exception){fail("recovery-required")}
            }
        }
    }
    private fun startGps() {
        check(allowed()&&!shutdownUncertain)
        val lm=requireNotNull(getSystemService(LocationManager::class.java)); manager=lm
        check(lm.isProviderEnabled(LocationManager.GPS_PROVIDER))
        registered=true // compensate even if registration throws after partial success
        lm.requestLocationUpdates(LocationManager.GPS_PROVIDER,1000L,0f,this,Looper.getMainLooper())
    }
    private fun stopGps():Boolean {
        val ok=try { if(registered)manager?.removeUpdates(this); true } catch(_:Exception){false}
        registered=false; manager=null; if(!ok)shutdownUncertain=true; return ok
    }
    private fun save(status:String,done:()->Unit={}) {
        check(!writing)
        val r=requireNotNull(core).snapshot(now()); writing=true; publish(status)
        Connected360AthleticQaStore.io.execute {
            val result=runCatching{Connected360AthleticQaStore.repository(this).checkpoint(r)}
            handler.post {
                if(destroyed||closing)return@post
                writing=false
                if(result.isFailure){fail("storage-error"); return@post}
                lastSaved=now()
                try { done(); if(!closing)publish(if(core?.snapshot(now())?.state==Connected360AthleticQaCore.State.PAUSED)"paused" else "running") }
                catch(_:Exception){finish(true)}
            }
        }
    }
    private val tick=object:Runnable{override fun run(){
        if(closing||destroyed)return
        val c=core?:return
        if(!allowed()){finish(true);return}
        val n=now(); val r=c.snapshot(n)
        if(wearSelected&&wearPeer!=null&&wearPeer!=Connected360WearQaPreference(this@Connected360AthleticQaService).load()){wearSession?.revoke();core?.invalidatePulse()}
        if(pulseExecution!=null&&!pulsePermission()){stopPulse();pulseEnabled=false;pulseStatus="unavailable"}
        if(n-serviceStarted>=12*60*60*1000L){finish(true);return}
        if(r.activeMs>=Connected360AthleticQaCore.MAX_MS){finish(false);return}
        if(r.state==Connected360AthleticQaCore.State.RUNNING && n-(c.lastFixMs()?:n)>30_000)c.gap(n)
        publish(if(r.state==Connected360AthleticQaCore.State.PAUSED)"paused" else "running")
        if(!writing && r.state==Connected360AthleticQaCore.State.RUNNING && n-lastSaved>=15_000)save("running")
        handler.postDelayed(this,1000)
    }}
    override fun onLocationChanged(location:Location){
        if(!registered||closing||destroyed)return
        if(!allowed()){finish(true);return}
        val c=core?:return; val n=now()
        @Suppress("DEPRECATION") val mock=location.isFromMockProvider
        c.accept(Connected360GpsQaCore.Fix(location.elapsedRealtimeNanos/1_000_000,location.latitude,location.longitude,
            if(location.hasAccuracy())location.accuracy.toDouble() else Double.NaN,mock),n,getSystemService(PowerManager::class.java)?.isInteractive)
        publish("running")
    }
    override fun onProviderDisabled(provider:String){if(registered)finish(true)}
    override fun onProviderEnabled(provider:String)=Unit
    @Deprecated("Legacy callback") override fun onStatusChanged(provider:String?,status:Int,extras:Bundle?)=Unit
    private fun pause(){
        val c=core?:return; if(writing||c.snapshot(now()).state!=Connected360AthleticQaCore.State.RUNNING)return
        if(!stopGps()){finish(true);return}; stopPulse(); c.pause(now()); save("paused")
    }
    private fun resume(){
        val c=core?:return; if(writing||c.snapshot(now()).state!=Connected360AthleticQaCore.State.PAUSED)return
        if(!allowed()){finish(true);return}; c.resume(now()); save("starting"){startGps();startPulse()}
    }
    private fun finish(interrupted:Boolean){
        if(closing)return
        val t=ticket?:return; closing=true; handler.removeCallbacks(tick)
        val stopped=stopGps(); stopPulse(); val c=core
        if(c==null){fail("start-cancelled");return}
        val r=c.finish(now(),interrupted||!stopped,endedEpochMs=System.currentTimeMillis()); writing=true; view=View(t,r,"saving",true)
        // Serial disk lane: an already queued running checkpoint commits before
        // this terminal record. No new capture until the terminal ACK.
        Connected360AthleticQaStore.io.execute {
            val result=runCatching{Connected360AthleticQaStore.repository(this).checkpoint(r)}
            handler.post {
                complete(t,View(null,r,if(result.isSuccess) if(r.state==Connected360AthleticQaCore.State.FINISHED)"saved" else "interrupted" else "storage-error",false))
            }
        }
    }
    private fun fail(status:String){
        closing=true; handler.removeCallbacks(tick); stopGps(); stopPulse(); val t=ticket
        val r=core?.let{runCatching{it.finish(now(),true)}.getOrNull()}
        // A pending IO operation might still commit. Retain reservation until
        // a barrier on the single writer lane has completed.
        Connected360AthleticQaStore.io.execute { handler.post {
            complete(t,View(null,r,status,false))
        }}
    }
    private fun complete(t:String?,result:View){
        if(ticket!=t)return
        terminalView=result
        if(destroyed) releaseReservation() else { stopForeground(STOP_FOREGROUND_REMOVE); stopSelf() }
    }
    private fun releaseReservation(){
        terminalView?.let { if(view.ticket==ticket)view=it; if(claimedTicket==ticket)claimedTicket=null; ticket=null; terminalView=null }
    }
    override fun onDestroy(){ if(!closing && ticket!=null)finish(true); destroyed=true; handler.removeCallbacks(tick); releaseReservation(); super.onDestroy() }
}
