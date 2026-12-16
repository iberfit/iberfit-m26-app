package cl.iberfit.m26.phone

import java.nio.file.*
import java.io.*
import cl.iberfit.nativebridge.ble.IBERFITBleQaCaptureGate
import java.util.UUID
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey

private var checks=0
private fun ok(value:Boolean,what:String){check(value){what};checks++;println("PASS $what")}
private fun fails(what:String,action:()->Unit){ok(runCatching(action).isFailure,what)}
private fun id()=UUID.randomUUID().toString()
private class Keys:Connected360FreeActivityNativeCipher.Keys{
    val map=mutableMapOf<String,SecretKey>()
    override fun existing(alias:String)=map[alias]
    override fun getOrCreate(alias:String)=map.getOrPut(alias){KeyGenerator.getInstance("AES").apply{init(256)}.generateKey()}
}
private class Disk(val file:Path):Connected360AthleticQaRepository.Storage{
    var fail=false
    var drop=false
    override fun read()=if(Files.exists(file))Files.readAllBytes(file) else null
    override fun replace(bytes:ByteArray){
        if(fail)error("synthetic disk failure")
        if(drop)return
        val temp=file.resolveSibling(file.fileName.toString()+".tmp")
        Files.write(temp,bytes);Files.move(temp,file,StandardCopyOption.ATOMIC_MOVE,StandardCopyOption.REPLACE_EXISTING)
    }
}
fun main(){
    val c=Connected360AthleticQaCore.start(id(),Connected360AthleticQaCore.Sport.RUNNING,1000,1700000000000)
    fun fix(at:Long,lon:Double,accuracy:Double=3.0,mock:Boolean=false)=Connected360GpsQaCore.Fix(at,0.0,lon,accuracy,mock)
    ok(c.accept(fix(1000,0.0),1000,true),"first fix anchors")
    ok(c.accept(fix(3000,0.00009),3000,false),"screen-off callback accepted")
    ok(!c.accept(fix(3000,0.00009),3000,false),"duplicate rejected")
    ok(!c.accept(fix(4000,0.0001,mock=true),4000,false),"mock rejected")
    ok(!c.accept(fix(4000,0.0001,accuracy=90.0),4000,false),"inaccurate rejected")
    val running=c.snapshot(5000)
    ok(running.activeMs==4000L&&running.meters in 9.9..10.1&&running.fixes==2&&running.screenOffFixes==1,"real accumulated distance and screen-off evidence")
    val paused=c.pause(6000)
    ok(paused.activeMs==5000L&&paused.state==Connected360AthleticQaCore.State.PAUSED,"pause freezes time")
    ok(!c.accept(fix(10000,0.2),10000,false),"paused callbacks cannot modify data")
    ok(c.snapshot(60000)==paused,"paused wall interval not counted")
    c.resume(61000)
    ok(!c.accept(fix(60000,0.2),61000,true),"old segment callback rejected")
    ok(c.accept(fix(61000,0.2),61000,true),"new segment anchor")
    ok(c.snapshot(61000).meters==paused.meters,"no distance bridge during pause")
    ok(c.accept(fix(63000,0.20009),63000,false),"second segment movement")
    val checkpoint=c.snapshot(64000)
    ok(checkpoint.activeMs==8000L&&checkpoint.meters in 19.9..20.1&&checkpoint.screenOffFixes==2,"segments sum exactly once")
    val pausedRestore=Connected360AthleticQaCore.recover(paused)
    ok(pausedRestore.snapshot(0)==paused,"paused checkpoint preserves exact state after process death")
    val gapCore=Connected360AthleticQaCore.start(id(),Connected360AthleticQaCore.Sport.RUNNING,0,1700000000000)
    gapCore.accept(fix(0,0.0),0,true);gapCore.gap(31000);gapCore.accept(fix(32000,0.1),32000,false)
    ok(gapCore.snapshot(32000).meters==0.0&&gapCore.snapshot(32000).partial,"signal gap never creates a straight-line distance")
    val restored=Connected360AthleticQaCore.recover(checkpoint)
    val interrupted=restored.snapshot(0)
    ok(interrupted.activeMs==checkpoint.activeMs&&interrupted.state==Connected360AthleticQaCore.State.INTERRUPTED&&interrupted.partial,"process death marks partial without extrapolation")
    restored.resume(10)
    ok(restored.snapshot(1010).activeMs==9000L,"reboot monotonic anchor independent")
    restored.gap(1010)
    val final=restored.finish(2010)
    ok(final.activeMs==10000L&&final.partial&&final.state==Connected360AthleticQaCore.State.FINISHED,"final after recovery")
    fails("finished record not resumable"){Connected360AthleticQaCore.recover(final)}
    fails("finish twice forbidden"){restored.finish(2010)}
    val empty=Connected360AthleticQaCore.start(id(),Connected360AthleticQaCore.Sport.CYCLING,0,1700000000000).finish(5000)
    ok(empty.partial&&empty.meters==0.0,"no GPS data explicitly partial")
    val clock=Connected360AthleticQaCore.start(id(),Connected360AthleticQaCore.Sport.WALKING,1000,1700000000000)
    fails("monotonic clock regression rejected"){clock.snapshot(999)}
    ok(clock.snapshot(1000+Connected360AthleticQaCore.MAX_MS+1000).activeMs==Connected360AthleticQaCore.MAX_MS,"duration bound")
    val pc=Connected360AthleticQaCore.start(id(),Connected360AthleticQaCore.Sport.RUNNING,1000,1700000000000)
    val epoch=1700000000000L
    ok(pc.accept(fix(1000,0.0),1000,true),"GPS anchors during combined session")
    ok(pc.acceptPulse(120,epoch,epoch,1000,1000),"valid pulse in GPS segment")
    ok(!pc.acceptPulse(140,epoch+1,epoch+1,1001,1001),"pulse burst throttled")
    ok(!pc.acceptPulse(140,epoch,epoch+1000,2000,2000),"replay rejected")
    ok(!pc.acceptPulse(250,epoch+1000,epoch+1000,2000,2000),"invalid BPM rejected")
    ok(pc.acceptPulse(150,epoch+1000,epoch+1000,2000,2000),"second sample")
    ok(pc.accept(fix(3000,0.00009),3000,false),"simultaneous GPS movement")
    ok(pc.livePulse(3000)==150,"live pulse")
    val combined=pc.snapshot(3000)
    ok(combined.meters in 9.9..10.1&&combined.pulse.average==135.0&&combined.pulse.min==120&&combined.pulse.max==150,"combined metrics")
    ok(pc.livePulse(18000)==null,"expired live sample")
    ok(!pc.acceptPulse(155,epoch+1000,epoch+20000,21000,21000),"expired source rejected")
    ok(!pc.acceptPulse(155,epoch+21000,epoch+21000,15000,22000),"delayed callback rejected")
    pc.pause(22000)
    ok(!pc.acceptPulse(160,epoch+22000,epoch+22000,23000,23000),"paused pulse excluded")
    pc.resume(30000)
    ok(!pc.acceptPulse(160,epoch+29000,epoch+29000,29999,30000),"prior receipt rejected")
    ok(pc.acceptPulse(90,epoch+30000,epoch+30000,30000,30000),"new segment accepts pulse")
    pc.invalidatePulse();ok(pc.livePulse(30000)==null,"disconnect clears live pulse")
    val pr=pc.snapshot(31000);val rec=Connected360AthleticQaCore.recover(pr)
    ok(rec.livePulse(0)==null&&rec.snapshot(0).pulse==pr.pulse,"recovery preserves summary only")
    ok(pr.pulse.count==3&&pr.pulse.average==120.0&&pr.pulse.min==90,"pause and recovery preserve summary")
    fails("invalid aggregate rejected"){Connected360AthleticQaPulse(2,200,50,100)}
    val pj=Connected360AthleticQaCodec.Journal(current=pr)
    ok(Connected360AthleticQaCodec.decode(Connected360AthleticQaCodec.encode(pj))==pj,"v2 codec roundtrip")
    fails("checkpoint cannot remove pulse"){pj.checkpoint(pr.copy(pulse=Connected360AthleticQaPulse()))}
    fails("same count cannot change summary"){pj.checkpoint(pr.copy(pulse=Connected360AthleticQaPulse(3,330,90,150)))}
    val legacy=ByteArrayOutputStream().also{b->DataOutputStream(b).use{d->
        d.writeInt(0x49424131);d.writeBoolean(true);d.writeUTF(running.id);d.writeUTF(running.sport.name);d.writeUTF(running.state.name)
        d.writeLong(running.startedEpochMs);d.writeLong(running.activeMs);d.writeDouble(running.meters);d.writeInt(running.fixes);d.writeInt(running.screenOffFixes);d.writeBoolean(running.partial);d.writeInt(0)
    }}.toByteArray()
    ok(Connected360AthleticQaCodec.decode(legacy).current==running,"v1 journal compatible")
    val gate=IBERFITBleQaCaptureGate();val a=Any();val b=Any()
    ok(gate.claim(a)&&gate.permits(a),"first GATT owner admitted")
    ok(!gate.claim(b)&&!gate.claim(a),"concurrent owner denied")
    gate.release(b,true);ok(gate.permits(a),"wrong owner cannot release")
    gate.release(a,true);ok(gate.claim(b),"next transport allowed after close call")
    gate.release(b,false);ok(!gate.claim(a),"uncertain close fences process")
    val fence=IBERFITBleQaCaptureGate();fence.claim(a);fence.fence(a);fence.release(a,true);ok(!fence.claim(b),"late close cannot erase uncertainty")
    val path=Files.createTempDirectory("athletic-qa-");val disk=Disk(path.resolve("journal.enc"));val keys=Keys()
    fun repo(owner:String="00000000-0000-4000-8000-000000000026")=Connected360AthleticQaRepository(disk,
        Connected360FreeActivityNativeCipher("gjztkdwfmunnzhtvxrsu",owner,"00000000-0000-4000-8000-000000000027",keys){true})
    try{
        val r=repo();ok(r.read().current==null,"empty new install")
        val pd=Disk(path.resolve("pulse.enc"))
        val cipher=Connected360FreeActivityNativeCipher("gjztkdwfmunnzhtvxrsu","00000000-0000-4000-8000-000000000029","00000000-0000-4000-8000-000000000027",keys){true}
        val oldEnvelope=cipher.seal(legacy,true);pd.replace(oldEnvelope.iv+oldEnvelope.ciphertext)
        val pulseRepo=Connected360AthleticQaRepository(pd,cipher)
        ok(pulseRepo.read().current==running,"encrypted v1 file readable")
        val upgraded=running.copy(pulse=Connected360AthleticQaPulse(1,120,120,120))
        pulseRepo.checkpoint(upgraded);ok(pulseRepo.read().current==upgraded,"encrypted v2 upgrade")
        pulseRepo.checkpoint(upgraded.copy(state=Connected360AthleticQaCore.State.FINISHED))
        ok(pulseRepo.read().history.single().pulse.average==120.0,"encrypted history retains pulse")
        r.checkpoint(running);ok(repo().read().current==running,"first write and new repository decrypt on disk")
        val bytes=disk.read()!!;ok(!String(bytes).contains(running.id),"encrypted envelope hides session id")
        r.checkpoint(paused);val prior=disk.read()!!;ok(!prior.contentEquals(bytes),"fresh encrypted checkpoint")
        fails("another session cannot replace pending activity"){r.checkpoint(empty)}
        fails("stale checkpoint cannot regress activity"){r.checkpoint(running)}
        ok(disk.read()!!.contentEquals(prior),"failed writes retain file bytes")
        disk.fail=true;fails("disk failure surfaces"){r.checkpoint(checkpoint)};disk.fail=false
        ok(r.read().current==paused,"previous checkpoint after simulated disk failure")
        disk.drop=true;fails("silent write failure caught by readback"){r.checkpoint(checkpoint)};disk.drop=false
        ok(r.read().current==paused,"silent failure did not erase prior data")
        r.checkpoint(checkpoint);r.checkpoint(final)
        ok(repo().read().current==null&&repo().read().history==listOf(final),"final archive in one encrypted atomic replacement")
        fails("duplicate archive prohibited"){r.checkpoint(final)}
        r.checkpoint(empty);ok(repo().read().history==listOf(empty,final),"second activity archived independently")
        fails("another cryptographic scope cannot decrypt"){repo("00000000-0000-4000-8000-000000000028").read()}
        val good=disk.read()!!;val tampered=good.clone();tampered[tampered.lastIndex]=(tampered.last().toInt() xor 1).toByte();Files.write(disk.file,tampered)
        fails("tampered archive rejected"){r.read()};fails("tampered archive cannot be replaced"){r.checkpoint(empty.copy(id=id()))}
        ok(disk.read()!!.contentEquals(tampered),"corrupt archive preserved")
        Files.write(disk.file,good);val savedKeys=keys.map.toMap();keys.map.clear()
        fails("key loss cannot be mistaken for empty journal"){r.read()};fails("key loss does not create replacement"){r.checkpoint(empty.copy(id=id()))}
        ok(keys.map.isEmpty()&&disk.read()!!.contentEquals(good),"key loss preserves data and does not rotate")
        keys.map.putAll(savedKeys)
        repeat(30){r.checkpoint(empty.copy(id=id()))}
        ok(r.read().history.size==32,"bounded history keeps every completed activity")
        fails("capacity does not silently discard older data"){r.checkpoint(empty.copy(id=id()))}
        ok(r.read().history.last()==final,"oldest activity preserved")
        val encoded=Connected360AthleticQaCodec.encode(r.read());ok(Connected360AthleticQaCodec.decode(encoded)==r.read(),"binary roundtrip")
        fails("trailing bytes rejected"){Connected360AthleticQaCodec.decode(encoded+byteArrayOf(1))}
        fails("truncated payload rejected"){Connected360AthleticQaCodec.decode(encoded.copyOf(encoded.size-1))}
        fails("oversized payload rejected"){Connected360AthleticQaCodec.decode(ByteArray(16385))}
        fails("invalid distance rejected"){empty.copy(meters=Double.NaN)}
    } finally{path.toFile().deleteRecursively()}
    println("ATHLETIC_QA_CHECKS=$checks")
}
