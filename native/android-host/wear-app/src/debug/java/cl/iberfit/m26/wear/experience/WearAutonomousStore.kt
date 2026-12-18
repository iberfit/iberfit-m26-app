package cl.iberfit.m26.wear.experience

import cl.iberfit.m26.phone.Connected360AthleticQaCodec as Codec
import cl.iberfit.m26.phone.Connected360AthleticQaCore as Core
import java.io.FileOutputStream
import java.nio.channels.FileChannel
import java.nio.file.*
import javax.crypto.Cipher
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/** Canonical codec, distinct AEAD domain. No coordinate persistence, eviction,
 * plaintext fallback or repair. An account-bound Android admission must provide
 * the existing key and dedicated no-backup directory. Serialized disk worker only. */
internal class WearAutonomousStore(directory:Path, private val scope:WearPhoneCommandGate.Scope,
    private val key:()->SecretKey,private val authorized:()->Boolean) {
    init { require(Files.isDirectory(directory,LinkOption.NOFOLLOW_LINKS)&&!Files.isSymbolicLink(directory)) }
    private val root=directory.toRealPath()
    private val file=root.resolve("autonomous-workouts.v1")
    private val lock=root.resolve("autonomous-workouts.lock")
    private val aad="IBERFIT|autonomous-watch|v1|${scope.project}|${scope.account}|${scope.client}".toByteArray(Charsets.UTF_8)
    private fun guard()=check(authorized()){ "WX_AUTO_STORE_AUTHORITY" }
    private fun <T> locked(action:()->T):T=synchronized(lane){
        guard();check(!Files.isSymbolicLink(file)&&!Files.isSymbolicLink(lock))
        FileChannel.open(lock,StandardOpenOption.CREATE,StandardOpenOption.WRITE,LinkOption.NOFOLLOW_LINKS).use { c ->
            c.lock().use { guard();action().also{guard()} }
        }
    }
    fun owns(value:WearPhoneCommandGate.Scope)=scope==value
    fun provisionNew()=locked { check(Files.notExists(file,LinkOption.NOFOLLOW_LINKS));write(Codec.Journal());check(read()==Codec.Journal()) }
    fun snapshot():Codec.Journal=locked{read()}
    /** CAS with the entire old journal; never replace a concurrent workout. */
    fun checkpoint(expected:Codec.Journal,next:Core.Record):Codec.Journal=locked {
        val old=read();check(old==expected){"WX_AUTO_CAS_CONFLICT"}
        check(old.current!=null || next.state==Core.State.PAUSED && next.activeMs==0L && next.fixes==0 && next.meters==0.0 && next.pulse.count==0){"WX_AUTO_START_RESERVATION_REQUIRED"}
        check(old.history.none{it.id==next.id}){"WX_AUTO_FINISHED_ID"}
        val updated=old.checkpoint(next);write(updated);check(read()==updated);updated
    }
    /** Only an independently verified canonical commit receipt permits pruning.
     * Persist ACK in the outbox FIRST; crash between stores is retryable. */
    fun archive(receipt:WearAutonomousTransfer.Receipt):Boolean=locked {
        val p=receipt.payload;val r=p.recordValue();val request=WearAutonomousTransfer.request(p.grant)
        require(request.scope==scope&&request.side==WearExclusiveCapture.Side.WATCH&&request.activity==r.id)
        val old=read();check(old.current?.id!=r.id)
        val saved=old.history.singleOrNull{it.id==r.id}?:return@locked false
        check(saved==r){"WX_AUTO_ARCHIVE_CONFLICT"}
        val next=old.copy(history=old.history.filterNot{it.id==r.id});write(next);check(read()==next);true
    }
    /** The server has durably archived the EXACT checkpoint, not counted it
     * as a completed exercise. No removal before verified receipt. An already
     * empty journal after a crash can be retried; unrelated data cannot. */
    fun archiveRecovery(receipt:WearBoundRecovery.Receipt):Boolean=locked{
        val p=receipt.payload;val r=WearAutonomousTransfer.request(p.grant)
        require(r.scope==scope&&r.side==WearExclusiveCapture.Side.WATCH)
        val expected=p.journalValue();val old=read()
        if(old==Codec.Journal())return@locked false
        check(old==expected){"WX_AUTO_RECOVERY_ARCHIVE_CONFLICT"}
        val empty=Codec.Journal();write(empty);check(read()==empty);true
    }
    private fun read():Codec.Journal {
        guard();check(Files.isRegularFile(file,LinkOption.NOFOLLOW_LINKS)){"WX_AUTO_STORE_MISSING"}
        val raw=Files.newInputStream(file,LinkOption.NOFOLLOW_LINKS).use { input -> val out=java.io.ByteArrayOutputStream();val buf=ByteArray(4096);while(true){val n=input.read(buf);if(n<0)break;check(out.size()+n<=MAX_BYTES);out.write(buf,0,n)};out.toByteArray() }
        require(raw.size in 41..MAX_BYTES&&raw.copyOfRange(0,4).contentEquals(MAGIC))
        val cipher=Cipher.getInstance("AES/GCM/NoPadding");cipher.init(Cipher.DECRYPT_MODE,key(),GCMParameterSpec(128,raw.copyOfRange(4,16)));cipher.updateAAD(aad)
        val plain=cipher.doFinal(raw,16,raw.size-16)
        return try{Codec.decode(plain).also{guard()}}finally{plain.fill(0)}
    }
    private fun write(journal:Codec.Journal){
        guard();val plain=Codec.encode(journal);val cipher=Cipher.getInstance("AES/GCM/NoPadding")
        val encrypted=try{cipher.init(Cipher.ENCRYPT_MODE,key());cipher.updateAAD(aad);cipher.doFinal(plain)}finally{plain.fill(0)}
        require(cipher.iv.size==12);val raw=MAGIC+cipher.iv+encrypted;require(raw.size<=MAX_BYTES)
        val temp=Files.createTempFile(root,"auto-",".tmp")
        try{FileOutputStream(temp.toFile()).use{it.write(raw);it.fd.sync()};guard()
            Files.move(temp,file,StandardCopyOption.ATOMIC_MOVE,StandardCopyOption.REPLACE_EXISTING)
            FileChannel.open(root,StandardOpenOption.READ).use{it.force(true)};guard()
        }finally{Files.deleteIfExists(temp)}
    }
    companion object {private val lane=Any();private val MAGIC=byteArrayOf(0x49,0x42,0x41,0x57);private const val MAX_BYTES=16_384+32}
}
