package cl.iberfit.m26.wear.experience

import java.io.*
import java.nio.channels.FileChannel
import java.nio.file.*
import javax.crypto.Cipher
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/** One unresolved server reservation => one durable slot. BOUND precedes capture;
 * READY persists the exact signed payload; ACK retains proof until journal CAS.
 * REQUESTED precedes the network, CANCELING irreversibly bars grant binding.
 * Legacy V1 empty/bound slots are readable; unresolved intent uses V2 magic
 * so older readers fail closed. No eviction or implicit provisioning. */
internal class WearAutonomousOutbox(directory:Path,private val scope:WearPhoneCommandGate.Scope,private val device:String,
    private val key:()->SecretKey,private val current:()->Boolean) {
    init{require(Files.isDirectory(directory,LinkOption.NOFOLLOW_LINKS)&&!Files.isSymbolicLink(directory)&&Regex("[0-9a-f]{64}").matches(device))}
    private val root=directory.toRealPath();private val file=root.resolve("autonomous-transfer.v1");private val lock=root.resolve("autonomous-transfer.lock")
    private val aad="IBERFIT|autonomous-transfer|v1|${scope.project}|${scope.account}|${scope.client}|$device".toByteArray(Charsets.US_ASCII)
    data class Slot(val grant:WearExclusiveCapture.Envelope,val payload:WearAutonomousTransfer.Payload?=null,val ack:WearAutonomousTransfer.Signed?=null,
        val closing:Boolean=false,val recovery:WearBoundRecovery.Payload?=null,val recoveryAck:WearAutonomousTransfer.Signed?=null){
        init{require(payload==null||payload.grant==grant);require(ack==null||payload!=null);require(!closing||payload==null&&ack==null);require(recovery==null||closing&&recovery.grant==grant);require(recoveryAck==null||recovery!=null)}
    }
    data class Intent(val request:WearExclusiveCapture.Request,val canceling:Boolean=false)
    data class State(val intent:Intent?=null,val slot:Slot?=null){
        init{require(intent==null||slot==null)}
    }
    private fun guard()=check(current()){"WX_TRANSFER_AUTHORITY"}
    private fun scoped(r:WearExclusiveCapture.Request)=require(r.scope==scope&&r.device==device&&r.side==WearExclusiveCapture.Side.WATCH)
    private fun validate(s:State){s.intent?.let{scoped(it.request)};s.slot?.let{scoped(WearAutonomousTransfer.request(it.grant))}}
    private fun <T> locked(block:()->T):T=synchronized(lane){guard();check(!Files.isSymbolicLink(file)&&!Files.isSymbolicLink(lock));FileChannel.open(lock,StandardOpenOption.CREATE,StandardOpenOption.WRITE,LinkOption.NOFOLLOW_LINKS).use{c->c.lock().use{guard();block().also{guard()}}}}
    private fun DataOutputStream.signed(s:WearAutonomousTransfer.Signed){writeUTF(s.message);writeUTF(s.signature)}
    private fun DataInputStream.signed()=WearAutonomousTransfer.Signed(readUTF(),readUTF())
    private fun pack(state:State):ByteArray=ByteArrayOutputStream().also{b->DataOutputStream(b).use{d->
        val i=state.intent
        if(i!=null){d.writeInt(0x49425332);d.writeUTF(WearUnstartedRecovery.requestMessage(i.request));d.writeBoolean(i.canceling)}
        else if(state.slot?.closing==true){val s=checkNotNull(state.slot);d.writeInt(0x49425333);d.writeUTF(s.grant.message);d.writeUTF(s.grant.signature)
            d.writeBoolean(s.recovery!=null);s.recovery?.let{r->d.writeUTF(r.journal);d.writeUTF(r.kind.name);d.signed(r.terminal)}
            d.writeBoolean(s.recoveryAck!=null);s.recoveryAck?.let{d.signed(it)}
        }
        else{d.writeInt(0x49425331);val s=state.slot;d.writeBoolean(s!=null);s?.let{d.writeUTF(it.grant.message);d.writeUTF(it.grant.signature);d.writeBoolean(it.payload!=null);it.payload?.let{p->d.writeUTF(p.record);d.signed(p.terminal)};d.writeBoolean(it.ack!=null);it.ack?.let{a->d.signed(a)}}}
    }}.toByteArray()
    private fun unpack(p:ByteArray):State=DataInputStream(ByteArrayInputStream(p)).use{d->
        val s=when(d.readInt()){
            0x49425332->State(intent=Intent(WearUnstartedRecovery.parseRequest(d.readUTF()),d.readBoolean()))
            0x49425333->{val g=WearExclusiveCapture.Envelope(d.readUTF(),d.readUTF());require(g.signature.length in 1..100)
                val r=if(d.readBoolean())WearBoundRecovery.Payload(g,d.readUTF(),WearBoundRecovery.Kind.valueOf(d.readUTF()),d.signed())else null
                State(slot=Slot(g,closing=true,recovery=r,recoveryAck=if(d.readBoolean())d.signed()else null))}
            0x49425331->State(slot=if(d.readBoolean()){val g=WearExclusiveCapture.Envelope(d.readUTF(),d.readUTF());require(g.signature.length in 1..100);val v=if(d.readBoolean())WearAutonomousTransfer.Payload(g,d.readUTF(),d.signed()) else null;Slot(g,v,if(d.readBoolean())d.signed() else null)}else null)
            else->error("WX_TRANSFER_FORMAT")
        };require(d.read()==-1);validate(s);s
    }
    private fun read():State{guard();check(Files.isRegularFile(file,LinkOption.NOFOLLOW_LINKS)){"WX_TRANSFER_MISSING"};val raw=Files.newInputStream(file,LinkOption.NOFOLLOW_LINKS).use{val out=ByteArrayOutputStream();val buf=ByteArray(512);while(true){val n=it.read(buf);if(n<0)break;require(out.size()+n<=MAX);out.write(buf,0,n)};out.toByteArray()};require(raw.size in 33..MAX);val c=Cipher.getInstance("AES/GCM/NoPadding");c.init(Cipher.DECRYPT_MODE,key(),GCMParameterSpec(128,raw.copyOfRange(0,12)));c.updateAAD(aad);val p=c.doFinal(raw,12,raw.size-12);return try{unpack(p)}finally{p.fill(0)}}
    private fun write(s:State){guard();validate(s);val c=Cipher.getInstance("AES/GCM/NoPadding");c.init(Cipher.ENCRYPT_MODE,key());c.updateAAD(aad);require(c.iv.size==12);val p=pack(s);val raw=try{c.iv+c.doFinal(p)}finally{p.fill(0)};require(raw.size<=MAX);val t=Files.createTempFile(root,"transfer-",".tmp");try{FileOutputStream(t.toFile()).use{it.write(raw);it.fd.sync()};guard();Files.move(t,file,StandardCopyOption.ATOMIC_MOVE,StandardCopyOption.REPLACE_EXISTING);FileChannel.open(root,StandardOpenOption.READ).use{it.force(true)};guard();check(read()==s)}finally{Files.deleteIfExists(t)}}
    fun provisionNew(firstEnrollment:()->Boolean)=locked{check(firstEnrollment()&&Files.notExists(file,LinkOption.NOFOLLOW_LINKS));write(State())}
    fun state()=locked{read()}
    fun snapshot()=locked{read().slot}
    /** Strict CAS. No retry creates a fresh reservation after ambiguous delivery. */
    fun stage(r:WearExclusiveCapture.Request)=locked{scoped(r);check(read()==State()){"WX_TRANSFER_BUSY"};write(State(intent=Intent(r)))}
    fun bind(e:WearExclusiveCapture.Envelope)=locked{
        val old=read();val next=Slot(e)
        if(old.slot==next)return@locked
        val r=WearAutonomousTransfer.request(e);scoped(r)
        check(old==State(intent=Intent(r))){"WX_TRANSFER_INTENT_REQUIRED"}
        write(State(slot=next))
    }
    /** Persist cancellation before emitting a device assertion. A delayed grant
     * cannot bind after this CAS, even if another host is still awaiting it. */
    fun canceling(r:WearExclusiveCapture.Request)=locked{
        val old=read();val next=State(intent=Intent(r,true))
        check(old==State(intent=Intent(r))||old==next){"WX_TRANSFER_CONFLICT"}
        if(old!=next)write(next)
    }
    fun clearUnstarted(receipt:WearUnstartedRecovery.Receipt,emptyJournal:()->Boolean)=locked{
        check(read()==State(intent=Intent(receipt.request,true))&&emptyJournal());write(State())
    }
    fun ready(expected:Slot,p:WearAutonomousTransfer.Payload)=locked{check(read()==State(slot=expected)&&!expected.closing&&expected.payload==null&&p.grant==expected.grant);write(State(slot=expected.copy(payload=p)))}
    fun acknowledge(expected:Slot,r:WearAutonomousTransfer.Receipt)=locked{check(read()==State(slot=expected)&&expected.ack==null&&expected.payload==r.payload);write(State(slot=expected.copy(ack=r.signed)))}
    fun clear(expected:Slot,r:WearAutonomousTransfer.Receipt,pruned:()->Boolean)=locked{check(read()==State(slot=expected)&&expected.ack==r.signed&&expected.payload==r.payload&&pruned());write(State())}
    /** A recovery latch forbids old bind/normal import even before fence retirement.
     * This is written before any terminal evidence can be signed. */
    fun latchRecovery(expected:Slot)=locked{
        check(read()==State(slot=expected)&&expected.payload==null&&expected.ack==null)
        if(!expected.closing)write(State(slot=expected.copy(closing=true)))
    }
    fun sealRecovery(expected:Slot,p:WearBoundRecovery.Payload)=locked{
        check(read()==State(slot=expected)&&expected.closing&&expected.recovery==null&&p.grant==expected.grant)
        write(State(slot=expected.copy(recovery=p)))
    }
    fun ackRecovery(expected:Slot,r:WearBoundRecovery.Receipt)=locked{
        check(read()==State(slot=expected)&&expected.closing&&expected.recovery==r.payload&&expected.recoveryAck==null)
        write(State(slot=expected.copy(recoveryAck=r.signed)))
    }
    fun clearRecovery(expected:Slot,r:WearBoundRecovery.Receipt,pruned:()->Boolean)=locked{
        check(read()==State(slot=expected)&&expected.closing&&expected.recovery==r.payload&&expected.recoveryAck==r.signed&&pruned())
        write(State())
    }
    companion object{private val lane=Any();private const val MAX=8192}
}
