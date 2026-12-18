package cl.iberfit.m26.wear.experience

import java.io.FileOutputStream
import java.nio.channels.FileChannel
import java.nio.file.*
import javax.crypto.Cipher
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/** One durable high-water mark per enrolled scope/device. Native host must use
 * a dedicated no-backup directory and existing non-exportable key. Never reset
 * on corruption or missing file. First enrollment requires server reconciliation. */
internal class WearExclusiveReplayStore(directory:Path,private val scope:WearPhoneCommandGate.Scope,private val device:String,
    private val side:WearExclusiveCapture.Side,private val key:()->SecretKey,private val current:()->Boolean):WearBoundRecovery.Fence {
    init{require(Files.isDirectory(directory,LinkOption.NOFOLLOW_LINKS)&&!Files.isSymbolicLink(directory)&&Regex("[0-9a-f]{64}").matches(device))}
    private val root=directory.toRealPath();private val file=root.resolve("exclusive-capture.v1");private val lock=root.resolve("exclusive-capture.lock")
    private val aad="IBERFIT|exclusive-fence|v1|${scope.project}|${scope.account}|${scope.client}|$device|${side.name}".toByteArray(Charsets.US_ASCII)
    private data class Entry(val fence:Long,val digest:String,val retired:Boolean=false)
    private fun guard()=check(current()){"WX_EXCLUSIVE_AUTHORITY"}
    private fun <T> locked(block:()->T):T=synchronized(lane){guard();check(!Files.isSymbolicLink(file)&&!Files.isSymbolicLink(lock));FileChannel.open(lock,StandardOpenOption.CREATE,StandardOpenOption.WRITE,LinkOption.NOFOLLOW_LINKS).use{c->c.lock().use{guard();block().also{guard()}}}}
    private fun read():Entry {
        check(Files.isRegularFile(file,LinkOption.NOFOLLOW_LINKS));val raw=Files.newInputStream(file,LinkOption.NOFOLLOW_LINKS).use{input->val out=java.io.ByteArrayOutputStream();val buf=ByteArray(128);while(true){val n=input.read(buf);if(n<0)break;require(out.size()+n<=114);out.write(buf,0,n)};out.toByteArray()};require(raw.size in 31..114)
        val cipher=Cipher.getInstance("AES/GCM/NoPadding");cipher.init(Cipher.DECRYPT_MODE,key(),GCMParameterSpec(128,raw.copyOfRange(0,12)));cipher.updateAAD(aad)
        val p=cipher.doFinal(raw,12,raw.size-12);return try{val f=p.toString(Charsets.US_ASCII).split('|');require((f.size==2||f.size==3&&f[2]=="R")&&Regex("[0-9a-f]{64}").matches(f[1]));val n=f[0].toLong();require(n>=0&&n.toString()==f[0]&&(f.size==2||n>0));Entry(n,f[1],f.size==3)}finally{p.fill(0)}
    }
    private fun write(e:Entry){guard();val cipher=Cipher.getInstance("AES/GCM/NoPadding");cipher.init(Cipher.ENCRYPT_MODE,key());cipher.updateAAD(aad);require(cipher.iv.size==12)
        val plain=("${e.fence}|${e.digest}"+if(e.retired)"|R" else "").toByteArray(Charsets.US_ASCII);val raw=try{cipher.iv+cipher.doFinal(plain)}finally{plain.fill(0)}
        val t=Files.createTempFile(root,"exclusive-",".tmp");try{FileOutputStream(t.toFile()).use{it.write(raw);it.fd.sync()};guard();Files.move(t,file,StandardCopyOption.ATOMIC_MOVE,StandardCopyOption.REPLACE_EXISTING);FileChannel.open(root,StandardOpenOption.READ).use{it.force(true)};guard()}finally{Files.deleteIfExists(t)}
    }
    fun verifyExisting()=locked{read();Unit}
    fun provisionNew(serverConfirmedFirstEnrollment:()->Boolean)=locked{check(serverConfirmedFirstEnrollment()&&Files.notExists(file,LinkOption.NOFOLLOW_LINKS));val e=Entry(0,"0".repeat(64));write(e);check(read()==e)}
    private fun matches(c:WearExclusiveCapture.Claims)=c.request.scope==scope&&c.request.device==device&&c.request.side==side
    private fun entry(c:WearExclusiveCapture.Claims)=Entry(c.fence,WearExclusiveCapture.sha(c.message().toByteArray(Charsets.US_ASCII)))
    override fun consume(c:WearExclusiveCapture.Claims):Boolean=locked{if(!matches(c)||c.fence<=read().fence)return@locked false;val e=entry(c);write(e);read()==e}
    override fun owns(c:WearExclusiveCapture.Claims):Boolean=locked{matches(c)&&read()==entry(c)}
    /** Retiring an unused bound grant advances the high-water mark. Retiring
     * a claimed grant preserves its exact fence/digest but makes owns false.
     * Legacy readers reject the third field rather than treating it as live. */
    override fun retireExact(c:WearExclusiveCapture.Claims):Boolean=locked{
        if(!matches(c))return@locked false
        val old=read();val retired=entry(c).copy(retired=true)
        if(old==retired)return@locked true
        if(old.fence>c.fence||old.fence==c.fence&&old!=entry(c))return@locked false
        write(retired);read()==retired
    }
    override fun retiredExact(c:WearExclusiveCapture.Claims):Boolean=locked{matches(c)&&read()==entry(c).copy(retired=true)}
    companion object{private val lane=Any()}
}
