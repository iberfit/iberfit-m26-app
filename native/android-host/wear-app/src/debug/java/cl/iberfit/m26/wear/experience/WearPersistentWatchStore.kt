package cl.iberfit.m26.wear.experience

import java.io.*
import java.nio.channels.FileChannel
import java.nio.file.*
import java.security.MessageDigest
import javax.crypto.Cipher
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec
import cl.iberfit.m26.wear.experience.WearSportWatchLane.Pending
import cl.iberfit.m26.wear.experience.WearSportWire as Wire

/** Durable DEBUG candidate. Caller supplies independently verified account scope,
 * existing Android Keystore key, noBackupFilesDir, and a serialized disk worker.
 * Missing/corrupt store is a hard failure, not an empty lane. Never evicts IDs.
 * Explicit first enrollment only. Not hardware rollback resistant. */
class WearPersistentWatchStore(directory: Path, private val scope: WearPhoneCommandGate.Scope,
    private val key: () -> SecretKey, private val authorized: () -> Boolean,
    private val capacity: Int = 4096): WearSportWatchLane.Store {
    init { require(capacity in 1..4096 && Files.isDirectory(directory) && !Files.isSymbolicLink(directory)) }
    private val root=directory.toRealPath()
    private val aad="IBERFIT|watch-pending|v1|${scope.project}|${scope.account}|${scope.client}".toByteArray(Charsets.UTF_8)
    private val name=MessageDigest.getInstance("SHA-256").digest(aad).joinToString(""){"%02x".format(it.toInt() and 255)}
    private val file=root.resolve("$name.watch-orders")
    private val lock=root.resolve("$name.watch-lock")
    private data class Row(val pending:Pending,val terminal:Wire.Result?)
    private fun guard()=check(authorized()){ "WATCH_STORE_AUTHORITY" }
    private fun <T> locked(block:()->T):T=synchronized(lane){
        guard();check(!Files.isSymbolicLink(file)&&!Files.isSymbolicLink(lock))
        FileChannel.open(lock,StandardOpenOption.CREATE,StandardOpenOption.WRITE,LinkOption.NOFOLLOW_LINKS).use { c ->
            c.lock().use { guard(); block().also { guard() } }
        }
    }
    fun provisionNew()=locked { check(!Files.exists(file,LinkOption.NOFOLLOW_LINKS)); write(emptyList());check(read().isEmpty()) }
    override fun pending():Pending?=locked{read().singleOrNull{it.terminal==null}?.pending}
    override fun reserve(pending:Pending):Boolean=locked {
        val rows=read();if(rows.size>=capacity||rows.any{it.terminal==null||it.pending.operation.id==pending.operation.id})false
        else { val next=rows+Row(pending,null);write(next);check(read()==next);true }
    }
    override fun settle(pending:Pending,result:Wire.Result):Boolean=locked {
        require(result!=Wire.Result.UNKNOWN)
        val rows=read();val i=rows.indexOf(Row(pending,null));if(i<0)false else {
            val next=rows.toMutableList().apply{set(i,Row(pending,result))};write(next);check(read()==next);true
        }
    }
    override fun terminal(pending:Pending):Wire.Result?=locked{read().singleOrNull{it.pending==pending}?.terminal}
    private fun encode(rows:List<Row>):ByteArray=ByteArrayOutputStream().also { b -> DataOutputStream(b).use { d ->
        d.writeInt(rows.size);rows.forEach { row ->
            val p=row.pending;val o=p.operation
            d.writeUTF(p.binding.phone);d.writeUTF(o.channel);d.writeUTF(o.id);d.writeLong(o.revision)
            d.writeUTF(o.action.name);d.writeUTF(o.execution);d.writeUTF(o.sport.name);d.writeUTF(row.terminal?.name?:"")
        }
    }}.toByteArray()
    private fun decode(plain:ByteArray):List<Row> = DataInputStream(ByteArrayInputStream(plain)).use { d ->
        val count=d.readInt();require(count in 0..capacity)
        val rows=List(count){
            val peer=d.readUTF();val channel=d.readUTF();val op=Wire.Operation(channel,d.readUTF(),d.readLong(),Wire.Action.valueOf(d.readUTF()),d.readUTF(),Wire.Sport.valueOf(d.readUTF()))
            val result=d.readUTF().takeIf{it.isNotEmpty()}?.let(Wire.Result::valueOf);require(result!=Wire.Result.UNKNOWN)
            Row(Pending(WearSportWatchLane.Binding(channel,peer),op),result)
        }
        require(d.read()==-1&&rows.count{it.terminal==null}<=1&&rows.map{it.pending.operation.id}.distinct().size==count);rows
    }
    private fun read():List<Row>{
        guard();check(Files.isRegularFile(file,LinkOption.NOFOLLOW_LINKS)){"WATCH_STORE_MISSING"}
        val raw=Files.newInputStream(file,LinkOption.NOFOLLOW_LINKS).use{input->val out=ByteArrayOutputStream();val buf=ByteArray(8192);while(true){val n=input.read(buf);if(n<0)break;check(out.size()+n<=MAX_BYTES);out.write(buf,0,n)};out.toByteArray()}
        require(raw.size in 36..MAX_BYTES&&raw.copyOfRange(0,4).contentEquals(MAGIC))
        val cipher=Cipher.getInstance("AES/GCM/NoPadding");cipher.init(Cipher.DECRYPT_MODE,key(),GCMParameterSpec(128,raw.copyOfRange(4,16)));cipher.updateAAD(aad)
        val plain=cipher.doFinal(raw,16,raw.size-16)
        return try {decode(plain).also{guard()}}finally{plain.fill(0)}
    }
    private fun write(rows:List<Row>){
        guard();require(rows.size<=capacity)
        val plain=encode(rows);val cipher=Cipher.getInstance("AES/GCM/NoPadding")
        val sealed=try{cipher.init(Cipher.ENCRYPT_MODE,key());cipher.updateAAD(aad);cipher.doFinal(plain)}finally{plain.fill(0)}
        require(cipher.iv.size==12);val raw=MAGIC+cipher.iv+sealed;require(raw.size<=MAX_BYTES)
        val temp=Files.createTempFile(root,"$name-",".tmp")
        try {FileOutputStream(temp.toFile()).use{it.write(raw);it.fd.sync()};guard()
            Files.move(temp,file,StandardCopyOption.ATOMIC_MOVE,StandardCopyOption.REPLACE_EXISTING)
            FileChannel.open(root,StandardOpenOption.READ).use{it.force(true)};guard()
        }finally{Files.deleteIfExists(temp)}
    }
    companion object {private val lane=Any();private val MAGIC=byteArrayOf(0x49,0x42,0x57,0x31);private const val MAX_BYTES=8*1024*1024}
}
