package cl.iberfit.m26.phone
import java.nio.file.*
import java.security.KeyPairGenerator
import java.security.Signature
import java.security.spec.ECGenParameterSpec
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
private var count=0
private fun ok(v:Boolean,label:String){check(v){label};count++;println("PASS $label")}
private fun fail(label:String,op:()->Unit)=ok(runCatching(op).isFailure,label)
private class Keys:Connected360FreeActivityNativeCipher.Keys {
 val keys=mutableMapOf<String,SecretKey>();override fun existing(alias:String)=keys[alias]
 override fun getOrCreate(alias:String)=keys.getOrPut(alias){KeyGenerator.getInstance("AES").apply{init(256)}.generateKey()}
}
private class Store(val path:Path):Connected360AthleticQaRepository.Storage {
 var writes=0;var loseAck=false;var onWrite:()->Unit={};var onRead:()->Unit={}
 override fun read():ByteArray? {val raw=if(Files.exists(path))Files.readAllBytes(path)else null;onRead();return raw}
 override fun replace(bytes:ByteArray){val t=path.resolveSibling(path.fileName.toString()+".tmp");Files.write(t,bytes);Files.move(t,path,StandardCopyOption.ATOMIC_MOVE,StandardCopyOption.REPLACE_EXISTING);writes++;onWrite();if(loseAck)error("lost ack")}
}
fun main(){
 val key=KeyPairGenerator.getInstance("EC").apply{initialize(ECGenParameterSpec("secp256r1"))}.generateKeyPair()
 fun sign(m:String)=Signature.getInstance("SHA256withECDSAinP1363Format").run{initSign(key.private);update(m.toByteArray());sign().joinToString(""){"%02x".format(it.toInt() and 255)}}
 val project="gjztkdwfmunnzhtvxrsu";val owner="00000000-0000-4000-8000-000000000001";val client="00000000-0000-4000-8000-000000000010";val session="00000000-0000-4000-8000-000000000021";val workout="00000000-0000-4000-8000-000000000031"
 val origin=1700000000000L; var e=0L;var w=origin;var live=true
 fun advance(t:Long){e=t;w=origin+t}
 val binding=Connected360NativeAccountBinding(key.public,{w},{e})
 fun receipt(s:String=session,o:String=owner):Connected360NativeAccountBinding.Lease{advance(0);live=true;val n=binding.begin();val m="IBERFIT_NATIVE_BINDING_V1|$project|$o|$client|$s|$n|$w|${w+60000}";return binding.accept(m,sign(m))}
 fun auth(r:Connected360NativeAccountBinding.Lease)=Connected360OfflineCaptureAuthorization(binding,r,workout,{w},{e},{live})
 fun message(a:Connected360OfflineCaptureAuthorization,duration:Long=21600000L)="IBERFIT_OFFLINE_CAPTURE_V1|$project|$owner|$client|$session|$workout|${a.challenge}|$w|${w+duration}"
 fun grant(r:Connected360NativeAccountBinding.Lease):Connected360OfflineCaptureAuthorization.Grant{val a=auth(r);val m=message(a);return a.accept(m,sign(m))}
 val dir=Files.createTempDirectory("cl360-offline-");val keys=Keys()
 try{
 val r=receipt();val a=auth(r);val m=message(a);val g=a.accept(m,sign(m));ok(g.active(),"distinct signed offline grant accepted")
 fail("challenge cannot replay"){a.accept(m,sign(m))}
 val store=Store(dir.resolve("one.enc"));val spool=Connected360OfflineCaptureSpool(g,keys){store}
 val core=Connected360AthleticQaCore.start(workout,Connected360AthleticQaCore.Sport.WALKING,e,w)
 val first=core.snapshot(e);spool.checkpoint(first);spool.checkpoint(first);ok(store.writes==1,"identical checkpoint skips encrypted write")
 fail("existing spool cannot be overwritten"){Connected360OfflineCaptureSpool(g,keys){store}}
 advance(60000);ok(!binding.isCurrent(r)&&g.active(),"offline grant independent of expired 60-second proof")
 fail("expired account proof cannot open history cipher"){binding.cipher(r,keys)}
 ok(core.acceptPulse(81,w,w,e,e),"simulated pulse after online proof expiration")
 advance(10800000);spool.checkpoint(core.snapshot(e));ok(store.writes==2,"encrypted checkpoint at three hours")
 advance(21599999);val final=core.finish(e);spool.checkpoint(final);ok(final.activeMs==21599999L&&store.writes==3,"nearly six hour simulated workout archived locally")
 val raw=store.read()!!;val normal=Connected360FreeActivityNativeCipher(project,owner,client,keys){true}
 fail("normal cipher cannot decrypt offline spool"){normal.open(raw.copyOfRange(0,12),raw.copyOfRange(12,raw.size))}
 val recover=Connected360FreeActivityNativeCipher(project,owner,client,keys,workout){true}
 val decoded=Connected360AthleticQaCodec.decode(recover.open(raw.copyOfRange(0,12),raw.copyOfRange(12,raw.size)))
 ok(decoded.history.single()==final,"fixture verifies exact encrypted record")
 advance(21600000);ok(!g.active(),"offline grant expires at signed deadline")
 w-=3600000;e-=1000;ok(!g.active(),"clock rollback cannot revive expired grant")
 fail("expired spool cannot write"){spool.checkpoint(final)}
 val r2=receipt();val a2=auth(r2);val over=message(a2,21600001);fail("overlong grant rejected"){a2.accept(over,sign(over))}
 val a3=auth(r2);val wrong=message(a3).replace(workout,"00000000-0000-4000-8000-000000000032");fail("wrong workout rejected"){a3.accept(wrong,sign(wrong))}
 val a4=auth(r2);val wrongSession=message(a4).replace(session,"00000000-0000-4000-8000-000000000022");fail("wrong session rejected"){a4.accept(wrongSession,sign(wrongSession))}
 val a5=auth(r2);val valid=message(a5);fail("invalid signature rejected"){a5.accept(valid,"00".repeat(64))}
 val a6=auth(r2);val late=message(a6);advance(30000);fail("late authorization rejected"){a6.accept(late,sign(late))}
 val g2=grant(receipt());live=false;ok(!g2.active(),"local logout revokes capture");live=true;ok(!g2.active(),"logout cannot be reversed")
 val g3=grant(receipt());advance(1000);ok(g3.active(),"monotonic clock accepted");advance(999);ok(!g3.active(),"monotonic rollback revokes grant")
 val g4=grant(receipt());val s4=Store(dir.resolve("two.enc"));val p4=Connected360OfflineCaptureSpool(g4,keys){s4};s4.loseAck=true
 fail("uncertain disk write fails closed"){p4.checkpoint(first)};ok(!g4.active()&&s4.read()!=null,"uncertain write retained for recovery")
 val g5=grant(receipt());val s5=Store(dir.resolve("three.enc"));val p5=Connected360OfflineCaptureSpool(g5,keys){s5}
 fail("other workout cannot enter spool"){p5.checkpoint(first.copy(id="00000000-0000-4000-8000-000000000032"))}
 p5.checkpoint(first);val tampered=s5.read()!!;tampered[0]=(tampered[0].toInt() xor 1).toByte();s5.replace(tampered)
 fail("external modification blocks capture"){p5.checkpoint(first.copy(activeMs=1))};ok(!g5.active(),"tamper retires grant")
 val g6=grant(receipt());g6.retire();ok(!g6.active(),"explicit retirement blocks capture")
 // Fresh online authority; original finished spool must remain unchanged.
 val dest=Store(dir.resolve("account.enc"));val absent=Store(dir.resolve("absent.enc"))
 fun recovery(r:Connected360NativeAccountBinding.Lease, source:Store=store, k:Connected360FreeActivityNativeCipher.Keys=keys, target:Store=dest)=Connected360OfflineCaptureRecovery(binding,r,k,{live},{source},{target})
 fun journal(r:Connected360NativeAccountBinding.Lease,target:Store=dest)=Connected360AccountAthleticJournal(binding,r,keys,{target}){live}
 fail("old receipt cannot recover"){recovery(r).recover(workout)}
 val fresh=receipt("00000000-0000-4000-8000-000000000022")
 val rec=recovery(fresh)
 ok(rec.recover(workout)==Connected360OfflineCaptureRecovery.Result.ARCHIVED_RETAINED,"fresh session archives exact finished record")
 ok(journal(fresh).read().history.single()==final,"exact activity read back")
 ok(store.read()!!.contentEquals(raw),"original ciphertext retained byte-identically")
 val writes=dest.writes;ok(rec.recover(workout)==Connected360OfflineCaptureRecovery.Result.ALREADY_ARCHIVED_RETAINED,"repeat recovery is idempotent")
 ok(dest.writes==writes,"exact retry does not rewrite destination")
 ok(recovery(fresh,absent).recover(workout)==Connected360OfflineCaptureRecovery.Result.MISSING,"missing source explicit")
 val wrongOwner=receipt(o="00000000-0000-4000-8000-000000000002")
 ok(Connected360OfflineCaptureDisk.namespace(wrongOwner,workout)!=Connected360OfflineCaptureDisk.namespace(fresh,workout),"different account namespace")
 fail("forced wrong-account source cannot decrypt"){recovery(wrongOwner).recover(workout)}
 val fresh2=receipt();val incomplete=Store(dir.resolve("incomplete.enc"));val incompleteGrant=grant(fresh2);val incompleteSpool=Connected360OfflineCaptureSpool(incompleteGrant,keys){incomplete};incompleteSpool.checkpoint(first);incompleteGrant.retire()
 ok(recovery(fresh2,incomplete).recover(workout)==Connected360OfflineCaptureRecovery.Result.INCOMPLETE_RETAINED,"unfinished record retained without invented completion")
 ok(dest.writes==writes,"unfinished recovery does not write journal")
 val uncertain=Store(dir.resolve("uncertain.enc"));uncertain.loseAck=true
 fail("destination lost ack never reports success"){recovery(fresh2,target=uncertain).recover(workout)};uncertain.loseAck=false
 ok(store.read()!!.contentEquals(raw),"source retained after destination lost ack")
 val uncertainWrites=uncertain.writes;ok(recovery(fresh2,target=uncertain).recover(workout)==Connected360OfflineCaptureRecovery.Result.ALREADY_ARCHIVED_RETAINED&&uncertain.writes==uncertainWrites,"lost ack retry confirms archive without rewrite")
 val conflict=Store(dir.resolve("conflict.enc"));journal(fresh2,conflict).checkpoint(final.copy(partial=!final.partial));val conflictWrites=conflict.writes
 fail("divergent archived activity rejected"){recovery(fresh2,target=conflict).recover(workout)}
 ok(conflict.writes==conflictWrites&&store.read()!!.contentEquals(raw),"conflict changes neither archive nor spool")
 val corrupt=Store(dir.resolve("corrupt.enc"));val bad=raw.copyOf();bad[0]=(bad[0].toInt() xor 1).toByte();corrupt.replace(bad)
 fail("tampered GCM envelope rejected"){recovery(fresh2,corrupt).recover(workout)}
 val missingKeys=Keys();fail("missing source key rejected"){recovery(fresh2,k=missingKeys).recover(workout)};ok(missingKeys.keys.isEmpty(),"no key regenerated")
 val blocked=Store(dir.resolve("blocked.enc"));store.onRead={live=false};fail("logout during source read blocks recovery"){recovery(fresh2,target=blocked).recover(workout)};store.onRead={};ok(blocked.writes==0,"revoked read did not write destination")
 val fresh3=receipt();blocked.onWrite={live=false};fail("logout during destination write blocks acknowledgement"){recovery(fresh3,target=blocked).recover(workout)};blocked.onWrite={}
 ok(store.read()!!.contentEquals(raw),"source retained despite lifecycle change")
 val fresh4=receipt();ok(recovery(fresh4,target=blocked).recover(workout)==Connected360OfflineCaptureRecovery.Result.ALREADY_ARCHIVED_RETAINED,"fresh session confirms uncertain write")
 val activeStore=Store(dir.resolve("active.enc"));val active=first.copy(id="00000000-0000-4000-8000-000000000050");journal(fresh4,activeStore).checkpoint(active)
 fail("different active workout not replaced"){recovery(fresh4,target=activeStore).recover(workout)};ok(journal(fresh4,activeStore).read().current==active,"active journal retained")
 val full=Store(dir.resolve("full.enc"));for(i in 100 until 100+Connected360AthleticQaCodec.MAX_HISTORY){val x=final.copy(id="00000000-0000-4000-8000-"+i.toString().padStart(12,'0'));journal(fresh4,full).checkpoint(x)}
 val fullWrites=full.writes;fail("full journal never evicts history"){recovery(fresh4,target=full).recover(workout)};ok(full.writes==fullWrites&&store.read()!!.contentEquals(raw),"full journal and source preserved")
 val shards=mutableMapOf<String,Store>();fun shard(n:String)=shards.getOrPut(n){Store(dir.resolve("$n.enc"))}
 val archive=Connected360FinishedActivityArchive(binding,fresh4,keys,{live},::shard)
 val originalFull=full.read()!!
 ok(recovery(fresh4,target=full).recoverToArchive(workout,::shard)==Connected360OfflineCaptureRecovery.Result.ARCHIVED_RETAINED,"recover beyond full legacy journal")
 ok(full.read()!!.contentEquals(originalFull)&&store.read()!!.contentEquals(raw),"old history and original spool byte-identical")
 ok(archive.readPage(listOf(workout)).single()==final,"archive exact readback")
 val keyCount=keys.keys.size
 val many=(300..379).map{final.copy(id="00000000-0000-4000-8000-"+it.toString().padStart(12,'0'))}
 for(record in many) check(archive.put(record))
 ok(shards.size==81,"81 distinct finished records beyond former cap")
 ok(many.chunked(10).flatMap{archive.readPage(it.map{r->r.id})}==many,"bounded pages retrieve all 80 additional records")
 ok(keys.keys.size==keyCount,"single account archive key not one key per record")
 val file=shard(Connected360FinishedActivityArchive.namespace(fresh4,workout));val originalShard=file.read()!!;val fileWrites=file.writes
 ok(!archive.put(final)&&file.writes==fileWrites,"archive exact retry no rewrite")
 fail("divergent archive retry rejected"){archive.put(final.copy(partial=!final.partial))}
 ok(file.read()!!.contentEquals(originalShard),"archive conflict leaves ciphertext unchanged")
 fail("archive rejects active record"){archive.put(first)}
 fail("archive rejects oversized page"){archive.readPage(many.take(11).map{it.id})}
 fail("archive rejects duplicate ids"){archive.readPage(listOf(workout,workout))}
 fail("archive rejects path traversal"){archive.readPage(listOf("../other"))}
 val spare=final.copy(id="00000000-0000-4000-8000-000000000399")
 ok(archive.readPage(listOf(spare.id)).single()==null,"missing record explicit")
 val spareFile=shard(Connected360FinishedActivityArchive.namespace(fresh4,spare.id));spareFile.loseAck=true
 fail("archive lost acknowledgement rejected"){archive.put(spare)};spareFile.loseAck=false
 val spareWrites=spareFile.writes;ok(!archive.put(spare)&&spareFile.writes==spareWrites,"lost ACK recovered idempotently")
 val copied=many.first();val copiedFile=shard(Connected360FinishedActivityArchive.namespace(fresh4,copied.id));val saved=copiedFile.read()!!;copiedFile.replace(originalShard)
 fail("ciphertext substitution between workouts rejected"){archive.readPage(listOf(copied.id))};copiedFile.replace(saved)
 val forced=Connected360FinishedActivityArchive(binding,fresh4,keys,{live},{store})
 fail("offline ciphertext cannot substitute archive"){forced.readPage(listOf(workout))}
 val legacyConflict=Store(dir.resolve("legacyConflict.enc"));journal(fresh4,legacyConflict).checkpoint(final.copy(partial=!final.partial))
 fail("legacy conflicting record blocks archive recovery"){recovery(fresh4,target=legacyConflict).recoverToArchive(workout,::shard)}
 val newOwner=receipt(o="00000000-0000-4000-8000-000000000002")
 val foreign=Connected360FinishedActivityArchive(binding,newOwner,keys,{live},{file})
 fail("archive ciphertext isolated across owners"){foreign.readPage(listOf(workout))}
 fail("previous lease cannot access archive"){archive.readPage(listOf(workout))}
 val fresh5=receipt();val reopened=Connected360FinishedActivityArchive(binding,fresh5,keys,{live},::shard)
 ok(reopened.readPage(listOf(workout)).single()==final,"new session same account can read archive")
 file.onRead={live=false};fail("logout during read blocks plaintext"){reopened.readPage(listOf(workout))};file.onRead={}
 val fresh6=receipt();val resumed=Connected360FinishedActivityArchive(binding,fresh6,keys,{live},::shard)
 val last=final.copy(id="00000000-0000-4000-8000-000000000400");val lastFile=shard(Connected360FinishedActivityArchive.namespace(fresh6,last.id));lastFile.onWrite={live=false}
 fail("logout during write blocks acknowledgement"){resumed.put(last)};lastFile.onWrite={}
 val fresh7=receipt();val afterLogout=Connected360FinishedActivityArchive(binding,fresh7,keys,{live},::shard)
 ok(!afterLogout.put(last)&&afterLogout.readPage(listOf(last.id)).single()==last,"fresh authority confirms retained uncertain write")
 // Real encrypted marker files, not a process-only ID set.
 val markerDir=Files.createDirectory(dir.resolve("catalog"));val markers=mutableMapOf<String,Store>()
 fun marker(n:String)=markers.getOrPut(n){Store(markerDir.resolve(n))}
 var invalidList=false
 val catalog=object:Connected360IndexedActivityArchive.Catalog {
  override fun storage(name:String)=marker(name)
  override fun listAfter(prefix:String,after:String?,limit:Int):List<String> {
   if(invalidList)return listOf("foreign-file")
   return Files.list(markerDir).use{stream->stream.map{it.fileName.toString()}.filter{it.startsWith(prefix)&&(after==null||it>after)}.sorted().limit(limit.toLong()).toList()}
  }
 }
 fun indexed(r:Connected360NativeAccountBinding.Lease)=Connected360IndexedActivityArchive(binding,r,keys,{live},::shard,catalog)
 val idx=indexed(fresh7)
 ok(idx.discover().entries.isEmpty(),"new catalog empty without claiming older known-only records")
 ok(idx.indexKnown(listOf(workout))==1,"known legacy archive backfill")
 for(batch in many.chunked(10)) check(idx.indexKnown(batch.map{it.id})==batch.size)
 fun all(i:Connected360IndexedActivityArchive,limit:Int=7):List<Connected360IndexedActivityArchive.Entry>{var c:String?=null;val out=mutableListOf<Connected360IndexedActivityArchive.Entry>();do{val page=i.discover(c,limit);check(page.entries.size<=limit);out.addAll(page.entries);c=page.next}while(c!=null);return out}
 val seen=all(idx)
 ok(seen.size==81&&seen.map{it.id}.toSet().size==81&&seen.all{it.record?.id==it.id},"81 records discovered via bounded encrypted catalog")
 val indexedNew=final.copy(id="00000000-0000-4000-8000-000000000501")
 val markerNew=marker(Connected360IndexedActivityArchive.name(fresh7,indexedNew.id))
 markerNew.loseAck=true;fail("catalog lost ACK blocks archive write"){idx.put(indexedNew)};markerNew.loseAck=false
 ok(shard(Connected360FinishedActivityArchive.namespace(fresh7,indexedNew.id)).read()==null,"marker first never claims archive completed")
 ok(all(idx).single{it.id==indexedNew.id}.record==null,"unfinished indexed write explicitly pending")
 val markerWrites=markerNew.writes
 ok(idx.put(indexedNew)&&markerNew.writes==markerWrites,"retry completes archive without rewriting marker")
 ok(!idx.put(indexedNew)&&markerNew.writes==markerWrites,"repeat indexed put idempotent")
 ok(!markerNew.read()!!.toString(Charsets.UTF_8).contains(indexedNew.id),"catalog UUID not plaintext")
 val markerRaw=markerNew.read()!!;val donor=marker(Connected360IndexedActivityArchive.name(fresh7,workout)).read()!!
 markerNew.replace(donor);fail("catalog marker substitution rejected"){all(idx)};markerNew.replace(markerRaw)
 invalidList=true;fail("catalog rejects foreign listing"){idx.discover()};invalidList=false
 fail("catalog rejects invalid cursor"){idx.discover("../other")}
 fail("catalog rejects oversized page"){idx.discover(limit=11)}
 val missingId="00000000-0000-4000-8000-000000000502";ok(idx.indexKnown(listOf(missingId))==0,"missing legacy archive not indexed")
 val fresh8=receipt();val reopenedIndex=indexed(fresh8)
 ok(all(reopenedIndex).size==82,"catalog discoverable after new account session")
 fail("retired index cannot list"){idx.discover()}
 val foreignLease=receipt(o="00000000-0000-4000-8000-000000000002")
 ok(indexed(foreignLease).discover().entries.isEmpty(),"foreign account catalog isolated")
 fail("foreign account cursor rejected"){indexed(foreignLease).discover(Connected360IndexedActivityArchive.name(fresh8,workout))}
 val fresh9=receipt();val logoutIdx=indexed(fresh9);markerNew.onRead={live=false}
 fail("logout during listing blocks plaintext"){all(logoutIdx)};markerNew.onRead={}
 val fresh10=receipt();val unified=indexed(fresh10)
 val beforeLegacy=full.read()!!;var legacyCursor:String?=null;var pages=0
 do{legacyCursor=unified.importLegacyPage({full},legacyCursor,8);pages++}while(legacyCursor!=null)
 ok(pages==4&&all(unified).size==114,"32 legacy records integrated into discoverable history in four pages")
 ok(full.read()!!.contentEquals(beforeLegacy),"legacy migration retains original bytes")
 val oldMarkerWrites=markers.values.sumOf{it.writes};unified.importLegacyPage({full},limit=8)
 ok(markers.values.sumOf{it.writes}==oldMarkerWrites,"repeat migration does not rewrite index")
 ok(recovery(fresh10,target=full).recoverToIndexedArchive(workout,::shard,catalog)==Connected360OfflineCaptureRecovery.Result.ALREADY_ARCHIVED_RETAINED,"offline recovery integrated with index")
 ok(store.read()!!.contentEquals(raw),"indexed offline recovery retains source bytes")
 fail("indexed recovery rejects legacy contradiction"){recovery(fresh10,target=legacyConflict).recoverToIndexedArchive(workout,::shard,catalog)}
 ok(all(unified).size==114,"conflicting recovery adds no marker")
 val missingCatalogKeys=Keys();val lockedCatalog=Connected360IndexedActivityArchive(binding,fresh10,missingCatalogKeys,{live},::shard,catalog)
 val notYetIndexed=final.copy(id="00000000-0000-4000-8000-000000000503")
 fail("missing shared catalog key cannot silently regenerate"){lockedCatalog.put(notYetIndexed)}
 ok(missingCatalogKeys.keys.isEmpty()&&all(unified).size==114,"key loss does not add marker or regenerate key")
 val nativeCore=Connected360AthleticQaCore.start(notYetIndexed.id,Connected360AthleticQaCore.Sport.RUNNING,e,w)
 ok(nativeCore.acceptPulse(100,w,w,e,e,Connected360AthleticQaPulse.Source.BLE_DIRECT),"BLE sample tagged at receipt")
 advance(2000);ok(nativeCore.acceptPulse(120,w,w,e,e,Connected360AthleticQaPulse.Source.WEAR_OS),"watch sample tagged at receipt")
 advance(2000);val measured=nativeCore.finish(e,endedEpochMs=w)
 ok(measured.endedEpochMs==w&&measured.pulse.bleCount==1&&measured.pulse.wearCount==1&&measured.pulse.unknownCount==0,"observed end and provenance preserved")
 val codec=Connected360AthleticQaCodec;val bytes=codec.encode(Connected360AthleticQaCodec.Journal(history=listOf(measured)))
 ok(codec.decode(bytes).history.single()==measured,"v3 codec exact round trip")
 // Independently encode the prior pulse format, never ascribe a legacy source.
 val oldBytes=java.io.ByteArrayOutputStream().also{b->java.io.DataOutputStream(b).use{d->
  d.writeInt(0x49424132);d.writeBoolean(false);d.writeInt(1);d.writeUTF(measured.id);d.writeUTF(measured.sport.name);d.writeUTF(measured.state.name);d.writeLong(measured.startedEpochMs);d.writeLong(measured.activeMs);d.writeDouble(measured.meters);d.writeInt(measured.fixes);d.writeInt(measured.screenOffFixes);d.writeBoolean(measured.partial);d.writeInt(measured.pulse.count);d.writeLong(measured.pulse.sum);d.writeInt(measured.pulse.min);d.writeInt(measured.pulse.max)
 }}.toByteArray()
 val legacyRecord=codec.decode(oldBytes).history.single()
 ok(legacyRecord.endedEpochMs==null&&legacyRecord.pulse.unknownCount==2&&legacyRecord.pulse.sum==220L,"v2 preserved with explicitly unknown metadata")
 val shifted=Connected360AthleticQaCore.start("00000000-0000-4000-8000-000000000601",Connected360AthleticQaCore.Sport.WALKING,0,1000).finish(2000,endedEpochMs=1500)
 ok(shifted.endedEpochMs==null&&shifted.activeMs==2000L,"wall-clock rollback preserves workout without inventing end")
 ok(!measured.pulse.copy(bleCount=0,wearCount=2).extends(measured.pulse),"cannot rewrite known sensor counts")
 val exportLease=receipt();val exportIdx=indexed(exportLease);ok(exportIdx.put(measured),"new native record in authenticated index")
 val exporter=Connected360NativeActivityExport(binding,exportLease,keys,{live},::shard,catalog)
 var cursor:String?=null;var found=false;var exported=0
 do{val data=exporter.page(cursor,10);if(data.contains(measured.id)){found=data.contains("\"bleCount\":1,\"wearCount\":1")&&data.contains("\"endedAt\":${measured.endedEpochMs}");println("CL360_NATIVE_PAGE="+data)};exported++;cursor=Regex("\"next\":\"([^\"]+)\"").find(data)?.groupValues?.get(1)}while(cursor!=null)
 ok(found&&exported==12,"scoped native page contains actual persisted record")
 live=false;fail("revoked export cannot release page"){exporter.page()};live=true
 val layout=Files.createDirectory(dir.resolve("layout")).toFile()
 val layoutPrefix=Connected360IndexedActivityArchive.prefix(exportLease)
 fun markerName(i:Int)=layoutPrefix+i.toString(16).padStart(64,'0')
 for(i in 1..14) java.io.File(layout,markerName(i)+".enc").writeBytes(byteArrayOf(1))
 java.io.File(layout,markerName(1)+".enc.bak").writeBytes(byteArrayOf(2))
 java.io.File(layout,markerName(15)+".enc.bak").writeBytes(byteArrayOf(3))
 java.io.File(layout,markerName(16)+".enc.new").writeBytes(byteArrayOf(4))
 java.io.File(layout,"athletic-catalog-v1-"+"f".repeat(64)+"-"+"0".repeat(64)+".enc").writeBytes(byteArrayOf(5))
 java.io.File(layout,"athletic-qa-v1.enc").writeBytes(byteArrayOf(6))
 val logical=Connected360PrivateActivityFiles
 ok(logical.listAfter(layout,layoutPrefix,null,11)==(1..11).map(::markerName),"private catalog bounded sorted selection")
 ok(logical.listAfter(layout,layoutPrefix,markerName(11),11)==(12..16).map(::markerName),"backup and orphan new visible without duplicate names")
 ok(!logical.absent(logical.file(layout,markerName(16))),"orphan new never classified absent")
 ok(logical.absent(logical.file(layout,markerName(17))),"truly absent logical file")
 fail("foreign cursor rejected"){logical.listAfter(layout,layoutPrefix,"athletic-catalog-v1-"+"f".repeat(64)+"-"+"0".repeat(64),10)}
 fail("unbounded list rejected"){logical.listAfter(layout,layoutPrefix,null,12)}
 fail("missing directory never empty history"){logical.listAfter(java.io.File(layout,"missing"),layoutPrefix,null,10)}
 fail("lab journal name forbidden"){logical.file(layout,"athletic-qa-v1")}
 fail("path traversal forbidden"){logical.file(layout,"../"+markerName(1))}
 val link=java.io.File(layout,markerName(17)+".enc").toPath();Files.createSymbolicLink(link,java.io.File(layout,"athletic-qa-v1.enc").toPath())
 fail("redirected logical file rejected"){logical.file(layout,markerName(17))}
 Files.delete(link)
 val lease17=receipt()
 val access=Connected360NativeHistoryAccess(binding,lease17,keys,{live},{full},{store},::shard,catalog)
 ok(access.importLegacy(limit=8)!=null,"history facade delegates bounded legacy import")
 ok(access.recoverOffline(workout)==Connected360OfflineCaptureRecovery.Result.ALREADY_ARCHIVED_RETAINED,"history facade idempotent recovery")
 ok(access.exportPage(limit=3).contains("iberfit.native-activity-page.v1"),"history facade returns scoped page")
 access.retire();fail("explicit history retirement fences export"){access.exportPage()}
 fail("explicit history retirement fences recovery"){access.recoverOffline(workout)}
 val next17=receipt();val renewedAccess=Connected360NativeHistoryAccess(binding,next17,keys,{live},{full},{store},::shard,catalog)
 live=false;fail("history authority loss fences import"){renewedAccess.importLegacy()};live=true
 fail("history retirement cannot be reversed"){renewedAccess.exportPage()}
 ok(store.read()!!.contentEquals(raw)&&full.read()!!.contentEquals(beforeLegacy),"history facade preserves original encrypted source and journal")
 // CPI30: durable capture registration and automatic authenticated recovery.
 val r30=receipt(); val pendingId="00000000-0000-4000-8000-000000000601"
 fun grantFor(id:String):Connected360OfflineCaptureAuthorization.Grant {
   val a30=Connected360OfflineCaptureAuthorization(binding,r30,id,{w},{e},{live})
   val msg="IBERFIT_OFFLINE_CAPTURE_V1|$project|$owner|$client|$session|$id|${a30.challenge}|$w|${w+21600000}"
   return a30.accept(msg,sign(msg))
 }
 val g30=grantFor(pendingId);val source30=shard(g30.namespace);val marker30=marker(Connected360IndexedActivityArchive.name(r30,pendingId))
 val p30=Connected360OfflineCaptureSpool(g30,keys,registerPending={Connected360IndexedActivityArchive.registerCapture(g30,keys,catalog)}) {source30}
 val start30=Connected360AthleticQaCore.start(pendingId,Connected360AthleticQaCore.Sport.WALKING,0,origin)
 source30.onWrite={check(marker30.read()!=null)}
 p30.checkpoint(start30.snapshot(0));ok(marker30.writes==1 && source30.writes==1,"capture registers durable marker before first checkpoint")
 val h30=Connected360NativeHistoryAccess(binding,r30,keys,{live},{full},::shard,::shard,catalog)
 fun containing(id:String):String {
   var c:String?=null
   do {val json=h30.recoverAndExportPage(c,10);if(json.contains(id))return json;c=Regex("\"next\":\"([^\"]+)\"").find(json)?.groupValues?.get(1)}while(c!=null)
   error("missing indexed activity")
 }
 ok(containing(pendingId).contains("\"activityId\":\"$pendingId\",\"record\":null"),"unfinished capture remains pending on automatic read")
 advance(1000);val final30=start30.finish(1000,endedEpochMs=origin+1000);p30.checkpoint(final30);g30.retire()
 val raw30=source30.read()!!;val archive30=shard(Connected360FinishedActivityArchive.namespace(r30,pendingId))
 ok(containing(pendingId).contains("\"activityId\":\"$pendingId\",\"record\":{"),"finalized spool recovered on authenticated history read")
 ok(archive30.writes==1&&source30.read()!!.contentEquals(raw30),"recovery retains original ciphertext")
 containing(pendingId);ok(archive30.writes==1&&marker30.writes==1,"automatic retry does not rewrite archive or marker")
 val lostId="00000000-0000-4000-8000-000000000602";val gLost=grantFor(lostId);val sourceLost=shard(gLost.namespace);val markerLost=marker(Connected360IndexedActivityArchive.name(r30,lostId));markerLost.loseAck=true
 val pLost=Connected360OfflineCaptureSpool(gLost,keys,registerPending={Connected360IndexedActivityArchive.registerCapture(gLost,keys,catalog)}){sourceLost}
 fail("uncertain marker prevents first spool write"){pLost.checkpoint(first.copy(id=lostId))};markerLost.loseAck=false
 ok(sourceLost.writes==0&&!gLost.active(),"failed registration retires grant and never writes spool")
 ok(containing(lostId).contains("\"activityId\":\"$lostId\",\"record\":null"),"marker without spool remains pending")
 fail("retired grant cannot register capture"){Connected360IndexedActivityArchive.registerCapture(gLost,keys,catalog)}
 val foreign30=receipt(o="00000000-0000-4000-8000-000000000002")
 val foreignHistory=Connected360NativeHistoryAccess(binding,foreign30,keys,{live},{absent},{error("foreign spool read")},::shard,catalog)
 ok(!foreignHistory.recoverAndExportPage().contains(pendingId),"foreign account cannot discover or read spool")
 fail("retired online lease cannot recover pending records"){h30.recoverAndExportPage()}

 }finally{Files.walk(dir).sorted(Comparator.reverseOrder()).use{it.forEach(Files::deleteIfExists)}}
 println("CL360_OFFLINE_CAPTURE_CHECKS=$count")
}
