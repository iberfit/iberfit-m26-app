package cl.iberfit.m26.wear.experience

import cl.iberfit.m26.wear.experience.WearPhoneCommandGate.*
import java.io.*
import java.nio.channels.FileChannel
import java.nio.file.*
import java.security.MessageDigest
import javax.crypto.Cipher
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/** Inactive phone DEBUG adapter. Host must provide an app-private, non-backed-up
 * directory, existing account-bound AES-256 key and independent authority.
 * No automatic provisioning, eviction, plaintext fallback or network access.
 * All callers must be on a disk worker. Not a rollback-resistant store. */
class WearDurableCommandJournal(private val directory: Path, private val scope: Scope,
    private val key: () -> SecretKey, private val authorized: () -> Boolean,
    private val capacity: Int = 4096): RecoveryJournal {
    init { require(capacity in 1..4096 && Files.isDirectory(directory) && !Files.isSymbolicLink(directory)) }
    private val root = directory.toRealPath()
    private val aad = "IBERFIT|wear-orders|v1|${scope.project}|${scope.account}|${scope.client}".toByteArray(Charsets.UTF_8)
    private val name = MessageDigest.getInstance("SHA-256").digest(aad).joinToString(""){"%02x".format(it.toInt() and 255)}
    private val file = root.resolve("$name.journal")
    private val lock = root.resolve("$name.lock")
    private fun guard() = check(authorized()) { "WX_JOURNAL_AUTHORITY" }
    private fun same(s:Scope) { check(s==scope); guard() }
    private fun regular(p:Path) = Files.isRegularFile(p,LinkOption.NOFOLLOW_LINKS)
    private fun <T> locked(action:()->T):T = synchronized(lane) {
        guard();check(!Files.isSymbolicLink(lock) && !Files.isSymbolicLink(file))
        FileChannel.open(lock,StandardOpenOption.CREATE,StandardOpenOption.WRITE,LinkOption.NOFOLLOW_LINKS).use { channel ->
            channel.lock().use { guard();action() }
        }
    }
    /** Only an independently authorized first enrollment may call this. If an
     * existing journal is missing, recover it instead of provisioning again. */
    fun provisionNew() = locked { check(!Files.exists(file,LinkOption.NOFOLLOW_LINKS));write(emptyList());check(read().isEmpty()) }
    override fun find(scope:Scope, operationId:String):Entry? = locked { same(scope);read().firstOrNull{it.command.operationId==operationId}.also{guard()} }
    override fun pending(scope:Scope):Entry? = locked { same(scope);read().singleOrNull{it.receipt==null}.also{guard()} }
    override fun reserve(entry:Entry):Reservation = locked {
        same(entry.command.scope);require(entry.receipt==null);validate(entry)
        val rows=read();when {
            rows.any{it.command.operationId==entry.command.operationId}->Reservation.EXISTS
            rows.any{it.receipt==null}->Reservation.BUSY
            rows.size>=capacity->Reservation.BUSY
            else->{val next=rows+entry;write(next);check(read()==next);Reservation.RESERVED}
        }
    }
    override fun settle(entry:Entry,receipt:Receipt):Boolean = locked {
        same(entry.command.scope);require(entry.receipt==null);val nextEntry=entry.copy(receipt=receipt);validate(nextEntry)
        val rows=read();val i=rows.indexOf(entry);if(i<0)return@locked false
        val next=rows.toMutableList().apply{set(i,nextEntry)};write(next);check(read()==next);true
    }
    private fun validate(e:Entry) {
        require(e.command.scope==scope && e.peer.isNotBlank() && e.peer.length<=200 && e.peer.none(Char::isISOControl))
        e.receipt?.let { require(WearPhoneCommandGate.validTerminal(it,e.command,e.peer)) }
    }
    private fun read():List<Entry> {
        guard();check(regular(file)) { "WX_JOURNAL_MISSING" };check(Files.size(file) in 32..MAX_BYTES.toLong())
        val raw=Files.newInputStream(file,LinkOption.NOFOLLOW_LINKS).use{input -> val out=ByteArrayOutputStream();val buffer=ByteArray(8192);while(true){val n=input.read(buffer);if(n<0)break;check(out.size()+n<=MAX_BYTES);out.write(buffer,0,n)};out.toByteArray()}
        check(raw.size in 32..MAX_BYTES && raw.copyOfRange(0,4).contentEquals(MAGIC))
        val c=Cipher.getInstance("AES/GCM/NoPadding");c.init(Cipher.DECRYPT_MODE,key(),GCMParameterSpec(128,raw.copyOfRange(4,16)));c.updateAAD(aad)
        val plain=c.doFinal(raw,16,raw.size-16)
        return try { DataInputStream(ByteArrayInputStream(plain)).use { d ->
            val n=d.readInt();require(n in 0..capacity)
            val rows=List(n){decode(d).also(::validate)}
            require(d.read()==-1 && rows.map{it.command.operationId}.distinct().size==n && rows.count{it.receipt==null}<=1)
            guard();rows
        }} finally {plain.fill(0)}
    }
    private fun write(rows:List<Entry>) {
        guard();require(rows.size<=capacity);rows.forEach(::validate)
        val plain=ByteArrayOutputStream().also{b->DataOutputStream(b).use{d->d.writeInt(rows.size);rows.forEach{encode(d,it)}}}.toByteArray()
        val c=Cipher.getInstance("AES/GCM/NoPadding");val encrypted=try{c.init(Cipher.ENCRYPT_MODE,key());c.updateAAD(aad);c.doFinal(plain)}finally{plain.fill(0)}
        require(c.iv.size==12);val raw=MAGIC+c.iv+encrypted;require(raw.size<=MAX_BYTES)
        val tmp=Files.createTempFile(root,"$name-", ".tmp")
        try {
            FileOutputStream(tmp.toFile()).use{it.write(raw);it.fd.sync()}
            guard();Files.move(tmp,file,StandardCopyOption.ATOMIC_MOVE,StandardCopyOption.REPLACE_EXISTING)
            // If directory fsync is unavailable, fail closed (possibly committed).
            FileChannel.open(root,StandardOpenOption.READ).use{it.force(true)};guard()
        }finally{Files.deleteIfExists(tmp)}
    }
    private fun encode(d:DataOutputStream,e:Entry){val c=e.command
        d.writeUTF(c.operationId);d.writeUTF(c.lease);d.writeLong(c.expectedRevision);d.writeUTF(c.action.name);d.writeUTF(c.execution);d.writeUTF(c.sport.name);d.writeUTF(e.peer)
        d.writeBoolean(e.receipt!=null);e.receipt?.let{r->d.writeUTF(r.outcome.name);d.writeLong(r.revision);d.writeUTF(r.phase.name);d.writeUTF(r.execution?:"");d.writeUTF(r.sport?.name?:"")}
    }
    private fun decode(d:DataInputStream):Entry {
        val c=Command(d.readUTF(),scope,d.readUTF(),d.readLong(),Action.valueOf(d.readUTF()),d.readUTF(),Sport.valueOf(d.readUTF()));val peer=d.readUTF()
        val r=if(d.readBoolean())Receipt(c,peer,Outcome.valueOf(d.readUTF()),d.readLong(),Phase.valueOf(d.readUTF()),d.readUTF().ifEmpty{null},d.readUTF().ifEmpty{null}?.let(Sport::valueOf))else null
        return Entry(c,peer,r)
    }
    companion object {private val lane=Any();private val MAGIC=byteArrayOf(87,88,74,1);private const val MAX_BYTES=8*1024*1024}
}
