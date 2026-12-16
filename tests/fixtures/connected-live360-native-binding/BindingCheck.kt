package cl.iberfit.m26.phone
import java.nio.file.*
import java.security.KeyFactory
import java.security.SecureRandom
import java.security.spec.X509EncodedKeySpec
import java.util.UUID
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicReference
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
private var checks=0
private fun ok(v:Boolean,label:String){check(v){label};checks++;println("PASS $label")}
private fun fail(label:String,op:()->Unit)=ok(runCatching(op).isFailure,label)
private fun bytes(s:String)=ByteArray(s.length/2){s.substring(it*2,it*2+2).toInt(16).toByte()}
private class SequenceRandom:SecureRandom(){var n=0;override fun nextBytes(bytes:ByteArray){n++;bytes.fill(n.toByte())}}
private class Keys:Connected360FreeActivityNativeCipher.Keys{
 val keys=mutableMapOf<String,SecretKey>();override fun existing(alias:String)=keys[alias]
 override fun getOrCreate(alias:String)=keys.getOrPut(alias){KeyGenerator.getInstance("AES").apply{init(256)}.generateKey()}
}
private class FileStorage(val path:Path):Connected360AthleticQaRepository.Storage{
 override fun read()=if(Files.exists(path))Files.readAllBytes(path)else null
 override fun replace(bytes:ByteArray){val t=path.resolveSibling(path.fileName.toString()+".tmp");Files.write(t,bytes);Files.move(t,path,StandardCopyOption.ATOMIC_MOVE,StandardCopyOption.REPLACE_EXISTING)}
}
fun main(args:Array<String>){
 val lines=Files.readAllLines(Path.of(args[0]));val key=KeyFactory.getInstance("EC").generatePublic(X509EncodedKeySpec(bytes(lines[0])))
 val spki=java.util.Base64.getEncoder().encodeToString(bytes(lines[0]));val pin=java.security.MessageDigest.getInstance("SHA-256").digest(bytes(lines[0])).joinToString(""){"%02x".format(it.toInt() and 255)}
 ok(Connected360NativeAccountBinding.pinnedKey(spki,pin)==key,"native public key pin verified")
 ok(Connected360NativeAccountBinding.pinnedKey(spki,"0".repeat(64))==null,"wrong pin denied")
 ok(Connected360NativeAccountBinding.pinnedKey("disabled","disabled")==null,"missing pin denied")
 var elapsed=1000L;var wall=1700000000000L;val binding=Connected360NativeAccountBinding(key,{wall},{elapsed},SequenceRandom())
 fun begin()=binding.begin()
 fun accept(n:Int)=binding.accept(lines[2*n-1],lines[2*n])
 val keys=Keys();val dir=Files.createTempDirectory("cl360-binding-")
 val storage:(String)->Connected360AthleticQaRepository.Storage={FileStorage(dir.resolve(it+".enc"))}
 try{
  ok(begin()=="01".repeat(32),"native challenge bytes");val a=accept(1);ok(binding.isCurrent(a),"Node signed proof accepted in JVM")
  val ar=Connected360AccountAthleticJournal(binding,a,keys,storage)
  val record=Connected360AthleticQaCore.start(UUID.randomUUID().toString(),Connected360AthleticQaCore.Sport.WALKING,0,wall).finish(1000)
  ar.checkpoint(record);ok(ar.read().history.single()==record,"real encrypted file journal saved")
  fail("proof replay rejected"){accept(1)};ok(binding.isCurrent(a),"replay without challenge does not retire valid lease")
  begin();ok(!binding.isCurrent(a),"new challenge retires old lease");fail("old account journal inaccessible"){ar.read()};val b=accept(2)
  val br=Connected360AccountAthleticJournal(binding,b,keys,storage);ok(a.namespace!=b.namespace&&br.read().history.isEmpty(),"different account has separate empty journal")
  val stolen=storage(a.namespace).read()!!;storage(b.namespace).replace(stolen);fail("copied ciphertext cannot open under another account"){br.read()}
  begin();val a2=accept(3);ok(a2.namespace==a.namespace&&a2.sessionId!=a.sessionId,"renewed session keeps original account namespace")
  val ar2=Connected360AccountAthleticJournal(binding,a2,keys,storage);ok(ar2.read().history.single()==record,"account journal recovered after reauthorization")
  // Force one writer to pause after reading; another adapter must not read stale data.
  val entered=CountDownLatch(1);val release=CountDownLatch(1);val secondEntered=CountDownLatch(1)
  val firstError=AtomicReference<Throwable?>();val secondError=AtomicReference<Throwable?>()
  val shared=storage(a2.namespace)
  val slow=Connected360AccountAthleticJournal(binding,a2,keys){object:Connected360AthleticQaRepository.Storage{
   var first=true
   override fun read():ByteArray? {val bytes=shared.read();if(first){first=false;entered.countDown();check(release.await(5,TimeUnit.SECONDS))};return bytes}
   override fun replace(bytes:ByteArray)=shared.replace(bytes)
  }}
  val fast=Connected360AccountAthleticJournal(binding,a2,keys){object:Connected360AthleticQaRepository.Storage{
   override fun read():ByteArray? {secondEntered.countDown();return shared.read()}
   override fun replace(bytes:ByteArray)=shared.replace(bytes)
  }}
  fun completed()=Connected360AthleticQaCore.start(UUID.randomUUID().toString(),Connected360AthleticQaCore.Sport.WALKING,0,wall).finish(1000)
  val r1=completed();val r2=completed()
  val t1=Thread{try{slow.checkpoint(r1)}catch(t:Throwable){firstError.set(t)}}.apply{isDaemon=true;start()}
  val t2=Thread{try{fast.checkpoint(r2)}catch(t:Throwable){secondError.set(t)}}.apply{isDaemon=true}
  try{
   check(entered.await(5,TimeUnit.SECONDS));t2.start()
   ok(!secondEntered.await(200,TimeUnit.MILLISECONDS),"second adapter cannot read during pending write")
  }finally{release.countDown();t1.join(5000);t2.join(5000)}
  ok(!t1.isAlive&&!t2.isAlive&&firstError.get()==null&&secondError.get()==null,"concurrent encrypted writes complete")
  ok(ar2.read().history.map{it.id}.toSet()==setOf(record.id,r1.id,r2.id),"no history lost between two adapters")
  begin();fail("untrusted signer denied"){accept(4)};fail("invalid response consumes challenge"){accept(4)}
  begin();elapsed+=90_000;fail("expired native challenge denied"){accept(5)}
  begin();wall+=60_000;fail("expired signed proof denied"){accept(6)};wall-=60_000
  begin();val lease=accept(7);elapsed+=60_000;wall-=10_000;ok(!binding.isCurrent(lease),"wall clock rollback cannot extend active lease");wall+=10_000
  begin();fail("future proof denied"){accept(8)}
  begin();fail("modified signature denied"){binding.accept(lines[17],(if(lines[18][0]=='0')"1" else "0")+lines[18].substring(1))}
  fail("retired lease cannot instantiate journal"){Connected360AccountAthleticJournal(binding,lease,keys,storage)}
  // Renew during an already-issued disk replacement. The old request must
  // not return plaintext or ACK, and the fresh lease must see the final file.
  begin();val oldLease=accept(10)
  val writing=CountDownLatch(1);val allowReplace=CountDownLatch(1);val freshRead=CountDownLatch(1)
  val oldResult=AtomicReference<Throwable?>();val freshResult=AtomicReference<Connected360AthleticQaCodec.Journal?>()
  val blocking=Connected360AccountAthleticJournal(binding,oldLease,keys){object:Connected360AthleticQaRepository.Storage{
   override fun read()=shared.read()
   override fun replace(bytes:ByteArray){writing.countDown();check(allowReplace.await(5,TimeUnit.SECONDS));shared.replace(bytes)}
  }}
  val r3=completed()
  val oldThread=Thread{try{blocking.checkpoint(r3)}catch(t:Throwable){oldResult.set(t)}}.apply{isDaemon=true;start()}
  var freshThread:Thread?=null
  try{
   check(writing.await(5,TimeUnit.SECONDS));begin();val freshLease=accept(11)
   val fresh=Connected360AccountAthleticJournal(binding,freshLease,keys){object:Connected360AthleticQaRepository.Storage{
    override fun read():ByteArray? {freshRead.countDown();return shared.read()}
    override fun replace(bytes:ByteArray)=shared.replace(bytes)
   }}
   freshThread=Thread{freshResult.set(fresh.read())}.apply{isDaemon=true;start()}
   ok(!freshRead.await(200,TimeUnit.MILLISECONDS),"renewed lease waits for prior disk replacement")
  }finally{allowReplace.countDown();oldThread.join(5000);freshThread?.join(5000)}
  ok(!oldThread.isAlive&&oldResult.get() is IllegalStateException,"retired write cannot acknowledge after renewal")
  ok(freshThread?.isAlive==false&&freshResult.get()?.history?.map{it.id}?.toSet()==setOf(record.id,r1.id,r2.id,r3.id),"renewed lease sees all committed records")
  // Simulate a durable replacement whose read-back acknowledgement is lost.
  begin();val retryLease=accept(12);val retryRecord=completed();var replacements=0;var loseAck=true
  val flaky=Connected360AccountAthleticJournal(binding,retryLease,keys){object:Connected360AthleticQaRepository.Storage{
   var afterReplace=false
   override fun read():ByteArray? {if(afterReplace&&loseAck){loseAck=false;throw java.io.IOException("synthetic lost ACK")};return shared.read()}
   override fun replace(bytes:ByteArray){shared.replace(bytes);replacements++;afterReplace=true}
  }}
  fail("lost archive acknowledgement does not claim success"){flaky.checkpoint(retryRecord)}
  val durable=shared.read()!!.copyOf()
  ok(flaky.checkpoint(retryRecord).history.count{it.id==retryRecord.id}==1,"exact archive retry confirms one record")
  ok(replacements==1&&shared.read()!!.contentEquals(durable),"exact archive retry never rewrites ciphertext")
  fail("divergent retry cannot overwrite archived record"){flaky.checkpoint(retryRecord.copy(activeMs=retryRecord.activeMs+1))}
  ok(replacements==1&&shared.read()!!.contentEquals(durable),"archive conflict preserves durable file")
  begin();val sessionLease=accept(13);var sessionActive=true
  val session=Connected360AccountAthleticSession(binding,sessionLease,keys,{sessionActive},storage)
  ok(session.access()==Connected360AccountAthleticSession.Access.READY,"session starts with a current proof")
  elapsed+=60_000;wall+=60_000
  ok(session.access()==Connected360AccountAthleticSession.Access.PROOF_REQUIRED,"proof expiry is not logout")
  fail("expired proof cannot read account journal"){session.read()}
  val r4=completed();fail("expired proof cannot write account journal"){session.checkpoint(r4)}
  begin();val renewed=accept(14)
  ok(session.renew(renewed)&&session.access()==Connected360AccountAthleticSession.Access.READY,"same-session fresh proof restores storage access")
  ok(session.checkpoint(r4).history.any{it.id==r4.id},"same-session renewal preserves journal and pending record")
  begin();val newLogin=accept(15)
  ok(!session.renew(newLogin)&&session.access()==Connected360AccountAthleticSession.Access.RETIRED,"same-account different session retires service access")
  fail("retired service cannot read even with new login"){session.read()}
  val session2=Connected360AccountAthleticSession(binding,newLogin,keys,{sessionActive},storage)
  ok(session2.read().history.any{it.id==r4.id},"new explicit service sees its account history")
  sessionActive=false
  ok(session2.access()==Connected360AccountAthleticSession.Access.RETIRED,"logout retires service independently of proof TTL")
  sessionActive=true;begin();val afterLogout=accept(16)
  ok(!session2.renew(afterLogout),"retired service cannot be revived by later valid proof")
  var authorityThrows=false
  val failingAuthority=Connected360AccountAthleticSession(binding,afterLogout,keys,{if(authorityThrows)error("unavailable") else true},storage)
  authorityThrows=true;fail("unavailable session authority fails closed"){failingAuthority.read()}
  authorityThrows=false;ok(failingAuthority.access()==Connected360AccountAthleticSession.Access.RETIRED,"authority failure terminally retires access")
  begin();val raceLease=accept(17)
  val replaceEntered=CountDownLatch(1);val finishReplace=CountDownLatch(1)
  val race=Connected360AccountAthleticSession(binding,raceLease,keys,{true}){object:Connected360AthleticQaRepository.Storage{
   override fun read()=shared.read()
   override fun replace(bytes:ByteArray){replaceEntered.countDown();check(finishReplace.await(5,TimeUnit.SECONDS));shared.replace(bytes)}
  }}
  val raceResult=AtomicReference<Throwable?>();val r5=completed()
  val writer=Thread{try{race.checkpoint(r5)}catch(t:Throwable){raceResult.set(t)}}.apply{isDaemon=true;start()}
  try{check(replaceEntered.await(5,TimeUnit.SECONDS));race.retire();ok(race.access()==Connected360AccountAthleticSession.Access.RETIRED,"retirement is synchronous during blocked disk write")}finally{finishReplace.countDown();writer.join(5000)}
  ok(!writer.isAlive&&raceResult.get() is IllegalStateException,"retired service cannot acknowledge in-flight write")
  begin();val finalLease=accept(18)
  val recovered=Connected360AccountAthleticSession(binding,finalLease,keys,{true},storage)
  ok(recovered.checkpoint(r5).history.count{it.id==r5.id}==1,"new service exact retry confirms old owner's durable record once")
  recovered.retire();fail("explicit retirement blocks subsequent checkpoint"){recovered.checkpoint(completed())}
  ok(Files.list(dir).use{it.count()}==2L,"only account files created; no lab journal")
  // Separate synthetic authority and store for service-facing lifecycle.
  var ce=0L;var cw=1700000000000L;val cr=SequenceRandom()
  val cb=Connected360NativeAccountBinding(key,{cw},{ce},cr)
  cb.begin();val cl=cb.accept(lines[1],lines[2]);val ck=Keys()
  val cp=dir.resolve("controller.enc");val cs=FileStorage(cp)
  var rejectWrite=false
  val ca=Connected360AccountAthleticSession(cb,cl,ck,{true}){object:Connected360AthleticQaRepository.Storage{
   override fun read()=cs.read()
   override fun replace(bytes:ByteArray){if(rejectWrite)error("synthetic write failure");cs.replace(bytes)}
  }}
  val controller=Connected360AccountAthleticController(ca,{ce},{cw})
  val started=controller.start(Connected360AthleticQaCore.Sport.WALKING)
  ok(controller.status()==Connected360AccountAthleticController.Status.RUNNING&&ca.read().current==started,"capture starts only after durable account checkpoint")
  fail("duplicate start does not abandon active workout"){controller.start(Connected360AthleticQaCore.Sport.RUNNING)}
  ok(controller.status()==Connected360AccountAthleticController.Status.RUNNING,"invalid transition preserves running state")
  ce=10_000;val saved=controller.checkpoint();ok(saved.activeMs==10_000L,"running checkpoint uses monotonic elapsed time")
  ce=60_000;ok(controller.status()==Connected360AccountAthleticController.Status.PROOF_REQUIRED,"expired proof discards volatile capture state")
  ok(!controller.accept(Connected360GpsQaCore.Fix(ce,0.0,0.0,5.0,false),false),"late GPS rejected while proof absent")
  ok(!controller.acceptPulse(80,cw,ce),"late pulse rejected while proof absent")
  fail("expired proof cannot archive"){controller.finish()}
  cr.n=9;cb.begin();val controllerRenewed=cb.accept(lines[19],lines[20]);ok(ca.renew(controllerRenewed),"same-session proof restores journal access")
  ok(controller.status()==Connected360AccountAthleticController.Status.RECOVERY_REQUIRED,"renewal cannot silently resume capture")
  ce=70_000;val restored=checkNotNull(controller.recover());ok(restored.activeMs==saved.activeMs&&restored.partial&&restored.state==Connected360AthleticQaCore.State.INTERRUPTED,"explicit recovery excludes unconfirmed time and marks partial")
  ok(controller.status()==Connected360AccountAthleticController.Status.PAUSED,"recovery does not start sensors")
  controller.resume();ce=75_000;val paused=controller.pause();ok(paused.activeMs==15_000L,"resume and pause preserve only confirmed intervals")
  ce=80_000;controller.resume();ce=85_000;rejectWrite=true
  fail("storage failure is not acknowledged"){controller.checkpoint()};rejectWrite=false
  ok(controller.status()==Connected360AccountAthleticController.Status.RECOVERY_REQUIRED,"uncertain write forces durable recovery")
  val retry=checkNotNull(controller.recover());ok(retry.activeMs==paused.activeMs&&retry.partial,"failed checkpoint cannot invent elapsed time")
  val finished=controller.finish();ok(ca.read().history.single()==finished&&ca.read().current==null,"explicit finish archives recovered workout exactly once")
  ok(controller.recover()==null&&controller.status()==Connected360AccountAthleticController.Status.IDLE,"empty recovery returns idle without starting another workout")
  val second=controller.start(Connected360AthleticQaCore.Sport.RUNNING);ce=90_000;controller.checkpoint()
  cr.n=18;cb.begin();val replacement=cb.accept(lines[37],lines[38]);ok(ca.renew(replacement),"unobserved same-session renewal accepted by journal")
  ok(controller.status()==Connected360AccountAthleticController.Status.RECOVERY_REQUIRED,"replacement receipt fences unobserved capture gap")
  val secondRecovered=checkNotNull(controller.recover());ok(secondRecovered.id==second.id&&secondRecovered.partial&&secondRecovered.activeMs==5_000L,"replacement recovery retains only durable activity")
  controller.retire();ok(controller.status()==Connected360AccountAthleticController.Status.RETIRED,"retired controller exposes no capture state")
  fail("retired controller cannot start"){controller.start(Connected360AthleticQaCore.Sport.RUNNING)}
  // Worker-mediated overlapping renewal, with real signed vectors.
  var oe=0L;var ow=1700000000000L;val orand=SequenceRandom()
  val ob=Connected360NativeAccountBinding(key,{ow},{oe},orand)
  val os=FileStorage(dir.resolve("overlap.enc"));var ownerLive=true
  fun advance(to:Long){oe=to;ow=1700000000000L+to}
  fun proof(n:Int)=lines[2*n-1] to lines[2*n]
  fun fresh():Pair<Connected360AccountAthleticSession,Connected360AccountAthleticController>{
   advance(0);orand.n=0;ob.begin();val (m,s)=proof(1);val lease=ob.accept(m,s)
   val session=Connected360AccountAthleticSession(ob,lease,Keys(),{ownerLive}){os}
   return session to Connected360AccountAthleticController(session,{oe},{ow})
  }
  fun complete(c:Connected360AccountAthleticController,n:Int){val(m,s)=proof(n);c.completeRenewal(m,s)}
  val (oa,oc)=fresh();val open=oc.start(Connected360AthleticQaCore.Sport.RUNNING)
  advance(30_000);orand.n=19;ok(oc.beginRenewal()=="14".repeat(32),"overlap issues fresh challenge without retiring old proof")
  ok(oc.status()==Connected360AccountAthleticController.Status.RUNNING&&oa.access()==Connected360AccountAthleticSession.Access.READY,"capture remains authorized during signature request")
  ok(oc.acceptPulse(80,ow,oe),"pulse accepted while overlapping request is pending")
  advance(35_000);val intermediate=oc.checkpoint();ok(intermediate.activeMs==35_000L&&intermediate.pulse.count==1,"checkpoint succeeds during overlapping challenge")
  advance(40_000);complete(oc,20)
  ok(oc.status()==Connected360AccountAthleticController.Status.RUNNING,"verified overlapping renewal preserves running state")
  advance(60_000);ok(oc.acceptPulse(90,ow,oe),"capture continues past prior deadline with fresh proof")
  orand.n=20;oc.beginRenewal();advance(65_000);complete(oc,21)
  advance(85_000);val continued=oc.checkpoint()
  ok(continued.id==open.id&&continued.activeMs==85_000L&&continued.pulse.count==2&&!continued.partial,"continuous renewal retains live time and samples without recovery")
  val quiet=oc.pause();advance(90_000);orand.n=21;oc.beginRenewal();advance(95_000);complete(oc,22)
  ok(oc.status()==Connected360AccountAthleticController.Status.PAUSED&&oc.checkpoint()==quiet,"overlap while paused preserves pause and elapsed time")
  oc.resume();advance(100_000);val done=oc.finish();ok(done.activeMs==90_000L&&oa.read().history.single()==done,"continuous workout archived once after three renewals")
  fun negative(n:Int,late:Boolean=false,logout:Boolean=false){
   Files.deleteIfExists(os.path);ownerLive=true
   val (a,c)=fresh();c.start(Connected360AthleticQaCore.Sport.WALKING)
   advance(30_000);orand.n=n-1;c.beginRenewal();c.checkpoint()
   if(late)advance(60_000)
   if(logout)ownerLive=false
   fail("overlap $n rejected (late=$late logout=$logout)"){complete(c,n)}
   ok(c.status()!=Connected360AccountAthleticController.Status.RUNNING&&!c.acceptPulse(90,ow,oe),"rejected overlap $n fences capture")
   if(logout)ok(a.access()==Connected360AccountAthleticSession.Access.RETIRED,"logout is terminal during overlap")
   ownerLive=true
  }
  negative(23);negative(24);negative(25,late=true);negative(26,logout=true)
  Files.deleteIfExists(os.path);val(a3,c3)=fresh();c3.start(Connected360AthleticQaCore.Sport.WALKING)
  advance(30_000);orand.n=19;c3.beginRenewal();advance(60_000)
  ok(c3.status()==Connected360AccountAthleticController.Status.PROOF_REQUIRED&&a3.access()==Connected360AccountAthleticSession.Access.PROOF_REQUIRED,"unanswered renewal never extends old deadline")
 }finally{Files.walk(dir).sorted(Comparator.reverseOrder()).use{it.forEach(Files::deleteIfExists)}}
 println("CL360_NATIVE_BINDING_CHECKS=$checks")
}
