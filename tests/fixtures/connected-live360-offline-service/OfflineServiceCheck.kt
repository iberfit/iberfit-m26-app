package cl.iberfit.m26.phone
import java.nio.file.*
import java.security.KeyFactory
import java.security.SecureRandom
import java.security.spec.X509EncodedKeySpec
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
private var count=0
private fun ok(v:Boolean,label:String){check(v){label};count++;println("PASS $label")}
private fun fail(label:String,block:()->Unit)=ok(runCatching(block).isFailure,label)
private fun bytes(s:String)=ByteArray(s.length/2){s.substring(it*2,it*2+2).toInt(16).toByte()}
private class SequenceRandom:SecureRandom(){var n=0;override fun nextBytes(bytes:ByteArray){n++;bytes.fill(n.toByte())}}
private class Keys:Connected360FreeActivityNativeCipher.Keys{
 val keys=mutableMapOf<String,SecretKey>();override fun existing(alias:String)=keys[alias]
 override fun getOrCreate(alias:String)=keys.getOrPut(alias){KeyGenerator.getInstance("AES").apply{init(256)}.generateKey()}
}
private class Store(val path:Path):Connected360AthleticQaRepository.Storage{
 var writes=0;var afterWrite:()->Unit={}
 override fun read()=if(Files.exists(path))Files.readAllBytes(path)else null
 override fun replace(bytes:ByteArray){val t=path.resolveSibling(path.fileName.toString()+".tmp");Files.write(t,bytes);Files.move(t,path,StandardCopyOption.ATOMIC_MOVE,StandardCopyOption.REPLACE_EXISTING);writes++;afterWrite()}
}
fun main(args:Array<String>){
 val lines=Files.readAllLines(Path.of(args[0]));val key=KeyFactory.getInstance("EC").generatePublic(X509EncodedKeySpec(bytes(lines[0])))
 val origin=1700000000000L;var e=0L;var w=origin;var live=true;val random=SequenceRandom();val binding=Connected360NativeAccountBinding(key,{w},{e},random)
 val workout="00000000-0000-4000-8000-000000000031";val keys=Keys();val dir=Files.createTempDirectory("cl360-offline-service-")
 fun advance(t:Long){e=t;w=origin+t}
 fun proof(n:Int)=lines[2*n-1] to lines[2*n]
 fun receipt(n:Int):Connected360NativeAccountBinding.Lease {advance(0);live=true;val p=proof(n);check(binding.begin()==p.first.split('|')[5]);return binding.accept(p.first,p.second)}
 fun authorization(r:Connected360NativeAccountBinding.Lease)=Connected360OfflineCaptureAuthorization(binding,r,workout,{w},{e},{live},random)
 fun grant(n:Int):Connected360OfflineCaptureAuthorization.Grant {val r=receipt(n-1);val a=authorization(r);val p=proof(n);check(a.challenge==p.first.split('|')[6]);return a.accept(p.first,p.second)}
 fun controller(g:Connected360OfflineCaptureAuthorization.Grant,s:Store)=Connected360OfflineWorkoutController(g,Connected360OfflineCaptureSpool(g,keys){s},{e},{w})
 fun decode(s:Store,g:Connected360OfflineCaptureAuthorization.Grant):Connected360AthleticQaCodec.Journal{val raw=s.read()!!;val l=g.scope;val cipher=Connected360FreeActivityNativeCipher(l.projectRef,l.ownerId,l.clientId,keys,workout){true};return Connected360AthleticQaCodec.decode(cipher.open(raw.copyOfRange(0,12),raw.copyOfRange(12,raw.size)))}
 try{
 val g=grant(2);val store=Store(dir.resolve("first.enc"));val c=controller(g,store)
 ok(c.status()==Connected360OfflineWorkoutController.Status.READY,"Node issuer signature accepted by native capture-only authority")
 val first=c.start(Connected360AthleticQaCore.Sport.RUNNING);ok(first.id==workout&&store.writes==1,"start uses exact signed workout and confirms encrypted checkpoint")
 fail("duplicate start denied"){c.start(Connected360AthleticQaCore.Sport.WALKING)}
 advance(61_000);ok(!binding.isCurrent(g.scope)&&c.status()==Connected360OfflineWorkoutController.Status.RUNNING,"capture survives account receipt expiry")
 ok(c.acceptPulse(81,w,e,Connected360AthleticQaPulse.Source.WEAR_OS),"wear pulse accepted offline")
 val paused=c.pause();ok(paused.activeMs==61000L&&paused.pulse.count==1,"pause persists exact elapsed time and pulse")
 advance(121_000);ok(!c.acceptPulse(90,w,e,Connected360AthleticQaPulse.Source.BLE_DIRECT),"paused capture rejects sensor samples")
 c.resume();advance(122_000);val gap=c.gap();ok(gap.partial&&gap.activeMs==62000L,"gap marks partial and excludes paused time")
 advance(123_000);val final=c.finish();ok(final.state==Connected360AthleticQaCore.State.FINISHED&&final.activeMs==63000L&&final.endedEpochMs==w,"finish preserves real time and paused duration")
 ok(!g.active()&&c.status()==Connected360OfflineWorkoutController.Status.FINISHED,"finalized capture retires grant")
 ok(decode(store,g).history.single()==final,"exact finished record in actual encrypted file")
 fail("finished controller cannot restart"){c.start(Connected360AthleticQaCore.Sport.RUNNING)}
 val g2=grant(4);val s2=Store(dir.resolve("expiry.enc"));val c2=controller(g2,s2);c2.start(Connected360AthleticQaCore.Sport.WALKING);advance(60000);c2.checkpoint();val before=s2.read()!!.copyOf();advance(21600000)
 ok(!c2.acceptPulse(85,w,e,Connected360AthleticQaPulse.Source.WEAR_OS)&&c2.status()==Connected360OfflineWorkoutController.Status.RECOVERY_REQUIRED,"expired grant stops sensor acceptance")
 fail("expiry cannot fabricate completion"){c2.finish()};ok(s2.read()!!.contentEquals(before)&&decode(s2,g2).current?.activeMs==60000L,"expiry preserves exact last confirmed checkpoint")
 val g3=grant(6);val s3=Store(dir.resolve("retired.enc"));val c3=controller(g3,s3);c3.start(Connected360AthleticQaCore.Sport.WALKING);advance(1000);s3.afterWrite={live=false}
 fail("logout during durable write denies acknowledgement"){c3.checkpoint()};live=true
 ok(c3.status()==Connected360OfflineWorkoutController.Status.RECOVERY_REQUIRED&&!g3.active()&&s3.read()!=null,"logout irreversible and uncertain ciphertext retained")
 val r4=receipt(7);val a4=authorization(r4);val p4=proof(8);fail("server-signed offline grant for another session denied"){a4.accept(p4.first,p4.second)}
 // Lifecycle integration: real encrypted controller, fake sensor port and clock.
 class Sensors:Connected360OfflineServiceOrchestrator.Sensors {
  var epoch:Any?=null;var starts=0;var stops=0;var stopOk=true;var failStart=false;var onStart:()->Unit={}
  override fun start(epoch:Any){starts++;this.epoch=epoch;onStart();check(!failStart)}
  override fun stop():Boolean{stops++;if(stopOk)epoch=null;return stopOk}
 }
 val lane=Connected360OfflineServiceLane();val g5=grant(10);val s5=Store(dir.resolve("orchestration.enc"));val sensor=Sensors()
 sensor.onStart={check(s5.read()!=null)}
 val o=Connected360OfflineServiceOrchestrator(controller(g5,s5),sensor,{e},lane)
 ok(o.start(Connected360AthleticQaCore.Sport.RUNNING)&&sensor.starts==1&&s5.writes==1,"durable start precedes registration")
 val ep=sensor.epoch!!;ok(!o.start(Connected360AthleticQaCore.Sport.RUNNING),"duplicate service start denied")
 ok(!lane.claim(Any()),"second service reservation denied during capture")
 advance(4999);ok(o.tick()&&s5.writes==1,"tick before cadence avoids write")
 advance(5000);ok(o.tick()&&s5.writes==2,"cadence checkpoint durable")
 ok(o.pulse(ep,80,w,e,Connected360AthleticQaPulse.Source.WEAR_OS),"current sensor epoch accepts pulse")
 ok(o.pause()&&sensor.stops==1&&o.status()==Connected360OfflineServiceOrchestrator.State.PAUSED,"pause stops sensors and persists")
 ok(!o.pulse(ep,90,w,e,Connected360AthleticQaPulse.Source.WEAR_OS)&&!lane.claim(Any()),"paused service rejects callbacks and retains reservation")
 val pausedWrites=s5.writes;advance(10000);ok(o.tick()&&s5.writes==pausedWrites&&o.status()==Connected360OfflineServiceOrchestrator.State.PAUSED,"paused tick keeps authority without redundant checkpoint")
 ok(o.resume()&&sensor.starts==2&&sensor.epoch!==ep,"resume registers fresh callback epoch")
 ok(!o.pulse(ep,95,w,e,Connected360AthleticQaPulse.Source.WEAR_OS),"stale epoch after resume rejected")
 val ep2=sensor.epoch!!;ok(o.pulse(ep2,82,w,e,Connected360AthleticQaPulse.Source.WEAR_OS),"fresh epoch accepted")
 advance(11000);val f=o.finish()!!;ok(f.state==Connected360AthleticQaCore.State.FINISHED&&sensor.stops==2,"finish stops sensors and archives")
 ok(decode(s5,g5).history.single()==f&&!g5.active(),"finish durable exact and capability retired")
 val token=Any();ok(lane.claim(token),"confirmed shutdown releases lane");lane.release(token,true)
 val g6=grant(12);val s6=Store(dir.resolve("expire-service.enc"));val sensor6=Sensors();val o6=Connected360OfflineServiceOrchestrator(controller(g6,s6),sensor6,{e},lane)
 o6.start(Connected360AthleticQaCore.Sport.RUNNING);advance(5000);o6.tick();val prior=s6.read()!!.copyOf();advance(21600000)
 ok(!o6.tick()&&sensor6.stops==1&&o6.status()==Connected360OfflineServiceOrchestrator.State.RECOVERY_REQUIRED,"expiry tick stops sensors without sample")
 ok(s6.read()!!.contentEquals(prior)&&o6.finish()==null,"expiry retains last confirmed record without false finalization")
 val g7=grant(14);val s7=Store(dir.resolve("failed-start.enc"));val sensor7=Sensors();sensor7.failStart=true
 val o7=Connected360OfflineServiceOrchestrator(controller(g7,s7),sensor7,{e},lane)
 fail("partial registration fails closed"){o7.start(Connected360AthleticQaCore.Sport.RUNNING)}
 ok(sensor7.stops==1&&!g7.active()&&s7.read()!=null,"partial registration compensated and checkpoint retained")
 val g8=grant(16);val s8=Store(dir.resolve("failed-stop.enc"));val sensor8=Sensors();val o8=Connected360OfflineServiceOrchestrator(controller(g8,s8),sensor8,{e},lane)
 o8.start(Connected360AthleticQaCore.Sport.RUNNING);sensor8.stopOk=false
 fail("uncertain stop refuses finalization"){o8.finish()}
 ok(!lane.claim(Any())&&!g8.active()&&o8.status()==Connected360OfflineServiceOrchestrator.State.RECOVERY_REQUIRED,"uncertain stop poisons reservation lane")
 val g9=grant(18);val s9=Store(dir.resolve("logout-service.enc"));val sensor9=Sensors();val o9=Connected360OfflineServiceOrchestrator(controller(g9,s9),sensor9,{e},Connected360OfflineServiceLane())
 o9.start(Connected360AthleticQaCore.Sport.RUNNING);val ep9=sensor9.epoch!!;o9.revoke()
 ok(sensor9.stops==1&&!g9.active()&&!o9.pulse(ep9,85,w,e,Connected360AthleticQaPulse.Source.WEAR_OS),"logout stops sensors and fences queued callbacks")
 }finally{Files.walk(dir).sorted(Comparator.reverseOrder()).use{it.forEach(Files::deleteIfExists)}}
 println("CL360_OFFLINE_SERVICE_CHECKS=$count")
}
