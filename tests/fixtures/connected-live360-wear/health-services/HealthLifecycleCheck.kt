package cl.iberfit.nativebridge.wear
import android.content.Context
import android.os.SystemClock
import androidx.health.services.client.*
import androidx.health.services.client.data.*
import cl.iberfit.nativebridge.heartrate.*
import java.time.Duration
private var count=0
private fun verify(v:Boolean,label:String){check(v){label};count++;println("PASS $label")}
private class Probe:IBERFITHeartRateProviderListener {
 val samples=mutableListOf<IBERFITHeartRateSample>();val errors=mutableListOf<String>()
 override fun onProviderStateChanged(snapshot:IBERFITHeartRateProviderSnapshot){}
 override fun onHeartRateSample(sample:IBERFITHeartRateSample){samples.add(sample)}
 override fun onProviderError(error:IBERFITHeartRateProviderError){errors.add(error.code)}
}
private data class Fixture(val bridge:IBERFITWearHealthServicesBridge,val client:ExerciseClient,val probe:Probe){
 fun start(id:String="a"){bridge.start(IBERFITHeartRateSessionContext("s-$id",id,1));if(client.info.isEmpty())client.callback?.onRegistered()}
 fun preflight(){client.info.last().complete(ExerciseInfo(ExerciseTrackedStatus.NO_EXERCISE_IN_PROGRESS));client.capabilities.last().complete(Capabilities());client.info.last().complete(ExerciseInfo(ExerciseTrackedStatus.NO_EXERCISE_IN_PROGRESS))}
 fun update(state:ExerciseState,vararg times:Long){client.callback!!.onExerciseUpdateReceived(ExerciseUpdate(state,times.map{Sample(130.0,Duration.ofMillis(it))}))}
}
private fun fixture():Fixture {val client=ExerciseClient();HealthServices.next=client;val bridge=IBERFITWearHealthServicesBridge(Context());val probe=Probe();bridge.setListener(probe);return Fixture(bridge,client,probe)}
fun main(){
 val lease=IBERFITWearCaptureLease(); val a=Any();val b=Any()
 verify(lease.acquire(a),"first owner");verify(!lease.acquire(b),"second owner refused");verify(!lease.release(b),"wrong owner cannot release");verify(lease.release(a)&&lease.acquire(b),"new owner only after release")
 val fence=IBERFITWearLiveSampleFence();verify(fence.recordedAt(10,10,1000)==null,"no sample before active");fence.confirmActive(100)
 verify(fence.recordedAt(99,110,1000)==null,"pre-segment discarded");verify(fence.recordedAt(101,110,1000)==991L,"recording instant derived from monotonic age");verify(fence.recordedAt(101,111,1001)==null,"duplicate discarded");verify(fence.recordedAt(112,111,1001)==null,"future discarded");verify(fence.recordedAt(102,20_000,100_000)==null,"stale discarded");fence.suspendCapture();verify(fence.recordedAt(200,200,1000)==null,"pause suppresses capture");fence.confirmActive(300);verify(fence.recordedAt(299,310,1000)==null,"old segment discarded after resume")
 for(status in listOf(ExerciseTrackedStatus.OWNED_EXERCISE_IN_PROGRESS,ExerciseTrackedStatus.OTHER_APP_IN_PROGRESS,0)){
  val f=fixture();f.start();f.client.info.last().complete(ExerciseInfo(status));verify(f.client.starts.isEmpty()&&f.client.ends.isEmpty(),"existing or unknown exercise preserved ($status)");f.bridge.close();verify(f.client.ends.isEmpty(),"close does not end unowned exercise ($status)")
 }
 val conflict=fixture();conflict.start();conflict.client.info.last().complete(ExerciseInfo(1));conflict.client.capabilities.last().complete(Capabilities());conflict.client.info.last().complete(ExerciseInfo(3));verify(conflict.client.starts.isEmpty()&&conflict.client.ends.isEmpty(),"late preflight conflict preserved");conflict.bridge.close()
 val f=fixture();f.start();f.start();verify(f.client.info.size==1,"same pending start idempotent");f.preflight();verify(f.client.starts.size==1,"single start issued");f.client.starts.last().complete(Unit);verify(f.bridge.snapshot().state==IBERFITHeartRateProviderState.ACQUIRING,"start completion not active evidence");SystemClock.bootMs=100_000;f.update(ExerciseState.ACTIVE,99_999);verify(f.probe.samples.isEmpty(),"cached point not delivered at active transition");SystemClock.bootMs=100_100;f.update(ExerciseState.ACTIVE,100_050,100_050);verify(f.probe.samples.size==1,"fresh actual active sample only once");verify(f.probe.samples.single().latencyMs==50L,"actual sample age retained");f.bridge.pause();f.client.pauses.last().complete(Unit);verify(f.bridge.snapshot().state!=IBERFITHeartRateProviderState.PAUSED,"future alone does not confirm pause");f.update(ExerciseState.USER_PAUSED,100_100);verify(f.bridge.snapshot().state==IBERFITHeartRateProviderState.PAUSED,"actual pause callback confirms state");verify(f.probe.samples.size==1,"flush not delivered as live");f.bridge.resume();f.client.resumes.last().complete(Unit);verify(f.bridge.snapshot().state==IBERFITHeartRateProviderState.ACQUIRING,"resume awaiting active callback");SystemClock.bootMs=101_000;f.update(ExerciseState.ACTIVE,100_500);verify(f.probe.samples.size==1,"old buffered sample rejected after resume");SystemClock.bootMs=101_100;f.update(ExerciseState.ACTIVE,101_050);verify(f.probe.samples.size==2,"new segment sample accepted");f.bridge.stop();verify(f.client.ends.size==1,"owned stop issued");f.bridge.close();verify(f.client.ends.size==1,"close cannot duplicate end");val blocked=fixture();blocked.start("b");verify(blocked.client.info.isEmpty() && blocked.client.callback==null,"new provider cannot register or start until actual end");blocked.bridge.close();f.client.ends.last().complete(Unit)
 val late=fixture();late.start();late.preflight();late.bridge.close();verify(late.client.ends.isEmpty(),"pending start not ended prematurely");val contender=fixture();contender.start("c");verify(contender.client.info.isEmpty(),"pending start keeps process lease");contender.bridge.close();late.client.starts.last().complete(Unit);verify(late.client.ends.size==1,"late successful start cleaned exactly once");late.client.ends.last().complete(Unit)
 val before=fixture();before.start();before.bridge.close();before.client.info.last().complete(ExerciseInfo(1));verify(before.client.starts.isEmpty()&&before.client.capabilities.isEmpty(),"retired preflight cannot start");
 val uncertain=fixture();uncertain.start();uncertain.preflight();uncertain.client.starts.last().complete(Unit);uncertain.bridge.stop();uncertain.client.ends.last().fail();verify(uncertain.bridge.snapshot().state==IBERFITHeartRateProviderState.ERROR,"failed stop not reported idle");uncertain.bridge.close();verify(uncertain.client.ends.size==1,"uncertain stop not retried blindly");val after=fixture();after.start("d");verify(after.client.info.isEmpty(),"unconfirmed end blocks new owner");after.bridge.close()
 println("HEALTH_LIFECYCLE_CHECKS=$count")
}
