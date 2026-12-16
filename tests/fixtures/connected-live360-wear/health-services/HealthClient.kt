package androidx.health.services.client
import android.content.Context
import androidx.health.services.client.data.*
import java.util.concurrent.Executor
interface ExerciseUpdateCallback {
 fun onRegistered(); fun onRegistrationFailed(throwable:Throwable);fun onExerciseUpdateReceived(update:ExerciseUpdate)
 fun onLapSummaryReceived(lapSummary:ExerciseLapSummary);fun onAvailabilityChanged(dataType:DataType<*,*>,availability:Availability)
}
class ControlledFuture<T> {
 private var result:Result<T>?=null
 private val listeners=mutableListOf<Pair<()->Unit,Executor>>()
 fun get():T=requireNotNull(result).getOrThrow()
 fun addListener(block:()->Unit,executor:Executor){if(result!=null)executor.execute(block) else listeners.add(block to executor)}
 fun complete(value:T)=finish(Result.success(value))
 fun fail()=finish(Result.failure(IllegalStateException("controlled failure")))
 private fun finish(value:Result<T>){check(result==null);result=value;listeners.toList().also{listeners.clear()}.forEach{(block,executor)->executor.execute(block)}}
}
class ExerciseClient {
 var callback:ExerciseUpdateCallback?=null
 val info=mutableListOf<ControlledFuture<ExerciseInfo>>();val capabilities=mutableListOf<ControlledFuture<Capabilities>>()
 val starts=mutableListOf<ControlledFuture<Unit>>();val pauses=mutableListOf<ControlledFuture<Unit>>();val resumes=mutableListOf<ControlledFuture<Unit>>();val ends=mutableListOf<ControlledFuture<Unit>>()
 fun setUpdateCallback(cb:ExerciseUpdateCallback){callback=cb}
 fun clearUpdateCallbackAsync(cb:ExerciseUpdateCallback):ControlledFuture<Unit>{if(callback===cb)callback=null;return ControlledFuture<Unit>().also{it.complete(Unit)}}
 fun getCurrentExerciseInfoAsync()=ControlledFuture<ExerciseInfo>().also{info.add(it)}
 fun getCapabilitiesAsync()=ControlledFuture<Capabilities>().also{capabilities.add(it)}
 @Suppress("UNUSED_PARAMETER") fun startExerciseAsync(config:ExerciseConfig)=ControlledFuture<Unit>().also{starts.add(it)}
 fun pauseExerciseAsync()=ControlledFuture<Unit>().also{pauses.add(it)}
 fun resumeExerciseAsync()=ControlledFuture<Unit>().also{resumes.add(it)}
 fun endExerciseAsync()=ControlledFuture<Unit>().also{ends.add(it)}
}
class HealthClient(val exerciseClient:ExerciseClient)
object HealthServices { var next=ExerciseClient(); @Suppress("UNUSED_PARAMETER") fun getClient(context:Context)=HealthClient(next) }
