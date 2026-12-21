package cl.iberfit.m26.wear.experience

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.location.Location
import android.location.LocationListener
import android.location.LocationManager
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.os.Bundle
import androidx.health.services.client.ExerciseClient
import androidx.health.services.client.ExerciseUpdateCallback
import androidx.health.services.client.data.*
import com.google.common.util.concurrent.ListenableFuture
import cl.iberfit.m26.phone.Connected360AthleticQaCore as Core
import cl.iberfit.m26.phone.Connected360GpsQaCore as GPS
import cl.iberfit.nativebridge.wear.isWearExerciseDefinitelyIdle
import cl.iberfit.nativebridge.wear.isWearExerciseDefinitelyOwned
import cl.iberfit.nativebridge.wear.isWearExerciseDefinitelyNotOwned
import cl.iberfit.nativebridge.wear.isWearExerciseUserEnded
import java.util.concurrent.Executor

/** Android adapter candidate. Must be owned by the existing foreground host on
 * the main lane, with the original shared capture lease. No service/permissions
 * or activation are installed here. GPS uses the watch GPS provider so the
 * canonical core retains accuracy and mock-location filtering. */
internal class WearHealthServicesDriver(context:Context, private val client:ExerciseClient,
    private val permitted:()->Boolean,private val evidence:WearNativeIdleEvidence?=null):WearAutonomousSensorPort.Driver {
    private val app=context.applicationContext
    private val handler=Handler(Looper.getMainLooper())
    private val executor=Executor { task -> if(!handler.post(task)){evidence?.poison();throw java.util.concurrent.RejectedExecutionException("WX_NATIVE_HANDLER")} }
    private val gps=app.getSystemService(Context.LOCATION_SERVICE) as LocationManager
    private val power=app.getSystemService(Context.POWER_SERVICE) as PowerManager
    private class Run(val sport:Core.Sport,val events:WearAutonomousSensorPort.Driver.Events){
        var cancelled=false;var registered=false;var registering=false;var submitted=false;var gpsRequested=false;var accepting=false
        var callback:ExerciseUpdateCallback?=null;var location:LocationListener?=null
    }
    private var run:Run?=null
    private fun lane(){check(Looper.myLooper()==Looper.getMainLooper())}
    private fun <T> future(make:()->ListenableFuture<T>,done:(Result<T>)->Unit){
        val f=try{make()}catch(e:Exception){done(Result.failure(e));return}
        try{f.addListener({try{done(runCatching{f.get()})}catch(_:Exception){evidence?.poison()}},executor)}
        catch(_:Exception){evidence?.poison();done(Result.failure(IllegalStateException("WX_NATIVE_FUTURE_UNCERTAIN")))}
    }
    private fun allowed()=runCatching{permitted()&&gps.isProviderEnabled(LocationManager.GPS_PROVIDER)}.getOrDefault(false)
    private fun type(s:Core.Sport)=when(s){Core.Sport.WALKING->ExerciseType.WALKING;Core.Sport.RUNNING->ExerciseType.RUNNING;Core.Sport.CYCLING->ExerciseType.BIKING}
    private fun idle(done:(Boolean)->Unit)=future({client.getCurrentExerciseInfoAsync()}){done(isWearExerciseDefinitelyIdle(it.getOrNull()?.exerciseTrackedStatus))}
    /** Probe only when the driver has no run/pending registration/start/end.
     * OWNED_EXERCISE after process death is NOT idle. OTHER_APP is not ours;
     * neither query result authorizes a new capture. */
    fun queryOwnedIdle(done:(Boolean)->Unit){
        lane();if(run!=null||evidence?.healthy()==false){done(false);return}
        future({client.getCurrentExerciseInfoAsync()}){r->
            val status=r.getOrNull()?.exerciseTrackedStatus
            done(run==null&&isWearExerciseDefinitelyNotOwned(status))
        }
    }
    override fun prepare(sport:Core.Sport,events:WearAutonomousSensorPort.Driver.Events,done:(Boolean)->Unit){
        lane();check(run==null);val r=Run(sport,events);run=r
        if(!allowed()){done(false);return}
        future({client.getCapabilitiesAsync()}){result->
            val supported=runCatching{val cap=result.getOrThrow();val t=type(sport);t in cap.supportedExerciseTypes&&DataType.HEART_RATE_BPM in cap.getExerciseTypeCapabilities(t).supportedDataTypes}.getOrDefault(false)
            if(run!==r||r.cancelled||!supported||!allowed()){done(false);return@future}
            idle { free -> if(run!==r||r.cancelled||!free||!allowed())done(false) else register(r,done) }
        }
    }
    private fun register(r:Run,done:(Boolean)->Unit){
        val cb=object:ExerciseUpdateCallback{
            override fun onRegistered(){if(run===r&&r.registering){r.registering=false;r.registered=true;done(true)}}
            override fun onRegistrationFailed(throwable:Throwable){if(run===r){if(r.registering){r.registering=false;done(false)}else r.events.interrupted()}}
            override fun onExerciseUpdateReceived(update:ExerciseUpdate){
                if(run!==r||!r.submitted)return
                val info=update.exerciseStateInfo;val state=info.state
                if(state.isEnded){r.accepting=false;r.events.ended(isWearExerciseUserEnded(info.endReason));return}
                if(!allowed()){r.events.interrupted();return}
                if(state==ExerciseState.ACTIVE&&!r.cancelled){
                    if(!r.gpsRequested){r.events.interrupted();return}
                    r.accepting=true;r.events.active()
                    for(p in update.latestMetrics.getData(DataType.HEART_RATE_BPM)) if(r.accepting)r.events.pulse(p.value,p.timeDurationFromBoot.toMillis())
                }else if(r.accepting){r.accepting=false;r.events.interrupted()}
            }
            override fun onLapSummaryReceived(lapSummary:ExerciseLapSummary){}
            override fun onAvailabilityChanged(dataType:DataType<*,*>,availability:Availability){}
        }
        r.callback=cb;r.registering=true
        try{client.setUpdateCallback(executor,cb)}catch(e:Exception){r.registering=false;done(false)}
    }
    override fun launch(done:(Boolean)->Unit){
        lane();val r=checkNotNull(run);check(r.registered&&!r.submitted)
        idle { free ->
            if(run!==r||r.cancelled||!free||!allowed()){done(false);return@idle}
            val listener=object:LocationListener{
                override fun onLocationChanged(location:Location){
                    if(run!==r||!r.accepting)return
                    if(!allowed()){r.events.interrupted();return}
                    if(location.provider!=LocationManager.GPS_PROVIDER||!location.hasAccuracy()){r.events.gap();return}
                    r.events.fix(GPS.Fix(location.elapsedRealtimeNanos/1_000_000,location.latitude,location.longitude,location.accuracy.toDouble(),location.isFromMockProvider),power.isInteractive)
                }
                override fun onProviderDisabled(provider:String){if(run===r)r.events.interrupted()}
                override fun onProviderEnabled(provider:String){}
                override fun onStatusChanged(provider:String?,status:Int,extras:Bundle?){}
            }
            // The capture policy requires precise location. Check it immediately
            // before requesting GPS as permission may change after readiness.
            if(app.checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION)!=PackageManager.PERMISSION_GRANTED){done(false);return@idle}
            r.location=listener;r.gpsRequested=true // cleanup even on ambiguous request exception
            try{gps.requestLocationUpdates(LocationManager.GPS_PROVIDER,1000L,0f,listener,Looper.getMainLooper())}
            catch(e:SecurityException){done(false);return@idle}
            catch(e:Exception){done(false);return@idle}
            if(r.cancelled||!allowed()){done(false);return@idle}
            r.submitted=true
            future({client.startExerciseAsync(ExerciseConfig(exerciseType=type(r.sport),dataTypes=setOf(DataType.HEART_RATE_BPM),isAutoPauseAndResumeEnabled=false,isGpsEnabled=false))}){done(it.isSuccess)}
        }
    }
    override fun cancelPending(){lane();run?.let{it.cancelled=true;it.accepting=false}}
    override fun end(done:(Boolean)->Unit){
        lane();val r=checkNotNull(run);r.accepting=false
        runCatching{r.location?.let{gps.removeUpdates(it)}}
        if(!r.submitted){done(false);return}
        future({client.getCurrentExerciseInfoAsync()}){result->
            if(run!==r||!isWearExerciseDefinitelyOwned(result.getOrNull()?.exerciseTrackedStatus)){done(false);return@future}
            future({client.endExerciseAsync()}){done(it.isSuccess)}
        }
    }
    override fun cleanup(done:(Boolean)->Unit){
        lane();val r=checkNotNull(run);r.accepting=false
        val removed=runCatching{r.location?.let{gps.removeUpdates(it)}}.isSuccess
        if(!removed||r.registering){done(false);return}
        fun detach(){
            val cb=r.callback
            if(cb==null){run=null;done(true);return}
            future({client.clearUpdateCallbackAsync(cb)}){if(it.isSuccess&&run===r){run=null;done(true)}else done(false)}
        }
        if(!r.submitted){detach();return}
        future({client.getCurrentExerciseInfoAsync()}){result->
            val status=result.getOrNull()?.exerciseTrackedStatus
            if(isWearExerciseDefinitelyNotOwned(status))detach() else done(false)
        }
    }
}
