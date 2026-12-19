package cl.iberfit.m26.wear.experience

import cl.iberfit.m26.wear.experience.WearPhoneCommandGate.*
import java.io.*
import java.security.MessageDigest

/** Candidate inner plaintext format for the existing encrypted single-workout
 * spool. The existing activity codec remains unchanged. Never use unsealed
 * bytes as evidence. Host MUST verify/decrypt with the existing account/workout
 * AAD and atomically replace the entire sealed envelope. No new activity store.
 * A persisted transition is not proof of live sensors or remote sync. */
class WearCheckpointEvidence(private val scope: Scope, private val workout: String,
    private val inspect: (ByteArray) -> RecordIdentity) {
    data class RecordIdentity(val execution:String,val sport:Sport,val phase:Phase?)
    data class Marker(val entry:Entry,val revision:Long,val checkpointSha256:String)
    data class Frame(val canonical:ByteArray,val marker:Marker?)
    enum class Proof { NONE, PERSISTED_STOPPED, PERSISTED_RESUME_REQUIRES_REVIEW }
    private fun sha(bytes:ByteArray)=MessageDigest.getInstance("SHA-256").digest(bytes).joinToString(""){"%02x".format(it.toInt() and 255)}
    private fun record(bytes:ByteArray):RecordIdentity {
        require(bytes.size in 9..MAX_CANONICAL)
        return inspect(bytes.copyOf()).also{require(it.execution==workout&&it.phase!=Phase.IDLE)}
    }
    private fun target(c:Command)=when(c.action){Action.PAUSE->Phase.PAUSED;Action.RESUME->Phase.RUNNING;Action.FINISH->Phase.FINISHED;Action.START->error("WX_START_UNSUPPORTED")}
    private fun validate(m:Marker,r:RecordIdentity){
        val e=m.entry;val c=e.command
        require(e.receipt==null&&c.scope==scope&&c.execution==workout&&c.sport==r.sport&&c.action!=Action.START)
        require(e.peer.isNotBlank()&&e.peer.length<=200&&e.peer.none(Char::isISOControl))
        require(c.expectedRevision<Long.MAX_VALUE&&m.revision==c.expectedRevision+1&&m.checkpointSha256.matches(Regex("[0-9a-f]{64}")))
        // A finished marker is immutable. Earlier markers can survive later phone actions.
        require(c.action!=Action.FINISH||r.phase==Phase.FINISHED)
    }
    fun decode(bytes:ByteArray):Frame {
        require(bytes.size in 9..MAX_FRAME)
        if(DataInputStream(ByteArrayInputStream(bytes)).readInt()!=MAGIC){record(bytes);return Frame(bytes.copyOf(),null)}
        return DataInputStream(ByteArrayInputStream(bytes)).use{d->
            require(d.readInt()==MAGIC&&d.readUnsignedByte()==1)
            val n=d.readInt();require(n in 9..MAX_CANONICAL&&n<=d.available())
            val canonical=ByteArray(n).also(d::readFully);val r=record(canonical)
            val c=Command(d.readUTF(),scope,d.readUTF(),d.readLong(),Action.valueOf(d.readUTF()),workout,Sport.valueOf(d.readUTF()))
            val marker=Marker(Entry(c,d.readUTF()),d.readLong(),d.readUTF());require(d.read()==-1);validate(marker,r)
            Frame(canonical,marker)
        }
    }
    private fun encode(canonical:ByteArray,m:Marker?):ByteArray {
        val r=record(canonical);if(m==null)return canonical.copyOf();validate(m,r)
        val c=m.entry.command
        return ByteArrayOutputStream().also{b->DataOutputStream(b).use{d->
            d.writeInt(MAGIC);d.writeByte(1);d.writeInt(canonical.size);d.write(canonical)
            d.writeUTF(c.operationId);d.writeUTF(c.lease);d.writeLong(c.expectedRevision);d.writeUTF(c.action.name);d.writeUTF(c.sport.name);d.writeUTF(m.entry.peer);d.writeLong(m.revision);d.writeUTF(m.checkpointSha256)
        }}.toByteArray().also{require(it.size<=MAX_FRAME)}
    }
    /** Called on the existing serialized spool writer, after its canonical
     * checkpoint validation. The reservation must be exact and still pending.
     * PAUSE/FINISH require confirmed sensor stop before the canonical write;
     * RESUME only proves persistence, not subsequent sensor startup. */
    fun transition(previous:ByteArray,canonical:ByteArray,entry:Entry,journal:Journal,stopped:Boolean):ByteArray {
        val prior=decode(previous);val old=record(prior.canonical);val next=record(canonical);val c=entry.command
        require(entry.receipt==null&&journal.find(scope,c.operationId)==entry&&old.sport==next.sport&&old.sport==c.sport)
        require(c.scope==scope&&c.execution==workout&&c.expectedRevision<Long.MAX_VALUE&&next.phase==target(c))
        require(when(c.action){Action.PAUSE->old.phase==Phase.RUNNING&&stopped;Action.RESUME->old.phase==Phase.PAUSED;Action.FINISH->old.phase in setOf(Phase.RUNNING,Phase.PAUSED)&&stopped;Action.START->false})
        prior.marker?.let{m->
            val saved=journal.find(scope,m.entry.command.operationId)
            require(saved?.copy(receipt=null)==m.entry&&saved.receipt!=null&&WearPhoneCommandGate.validTerminal(saved.receipt,m.entry.command,m.entry.peer)&&saved.receipt.outcome==Outcome.APPLIED&&saved.receipt.revision==m.revision)
            require(c.expectedRevision>=m.revision&&c.operationId!=m.entry.command.operationId)
        }
        return encode(canonical,Marker(entry,c.expectedRevision+1,sha(canonical)))
    }
    /** Ordinary sensor checkpoints must retain pending evidence, not erase it.
     * Canonical monotonic/metric validation remains the existing spool's job. */
    fun retain(previous:ByteArray,canonical:ByteArray):ByteArray {
        val p=decode(previous);val old=record(p.canonical);val next=record(canonical)
        require(old.sport==next.sport&&old.phase!=Phase.FINISHED)
        return encode(canonical,p.marker)
    }
    /** Fresh phone authority and authenticated plaintext are mandatory. This
     * class deliberately cannot settle the journal or resume capture. */
    fun proof(authenticatedPlain:ByteArray,entry:Entry,stillCurrent:()->Boolean):Proof {
        if(!stillCurrent())return Proof.NONE
        val m=decode(authenticatedPlain).marker?:return Proof.NONE
        if(m.entry!=entry||!stillCurrent())return Proof.NONE
        return if(entry.command.action==Action.RESUME)Proof.PERSISTED_RESUME_REQUIRES_REVIEW else Proof.PERSISTED_STOPPED
    }
    companion object {private const val MAGIC=0x57584334;const val MAX_CANONICAL=16_384;const val MAX_FRAME=18_432}
}
