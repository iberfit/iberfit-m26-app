package cl.iberfit.m26.phone

import java.io.*
import java.util.UUID

/** Native, device-local DEBUG workout. Monotonic clock is never restored across
 * process death: a recovered running record is interrupted, not extrapolated. */
internal class Connected360AthleticQaCore private constructor(private var record: Record, private var anchor: Long?) {
    enum class Sport(val speed: Double) { WALKING(4.0), RUNNING(12.0), CYCLING(35.0) }
    enum class State { RUNNING, PAUSED, FINISHED, INTERRUPTED }
    data class Record(val id: String, val sport: Sport, val state: State, val startedEpochMs: Long,
        val activeMs: Long, val meters: Double, val fixes: Int, val screenOffFixes: Int,
        val partial: Boolean, val pulse: Connected360AthleticQaPulse = Connected360AthleticQaPulse(),
        val endedEpochMs: Long? = null) {
        init {
            require(UUID.fromString(id).toString() == id && startedEpochMs > 0 && activeMs in 0..MAX_MS)
            require(meters.isFinite() && meters >= 0 && meters <= sport.speed * (activeMs / 1000.0 + 30))
            require(fixes in 0..100_000 && screenOffFixes in 0..fixes)
            require(state != State.INTERRUPTED || partial)
            require(endedEpochMs==null || (state==State.FINISHED && endedEpochMs>=startedEpochMs && endedEpochMs-startedEpochMs>=activeMs))
        }
    }
    private var segment: Connected360GpsQaCore? = anchor?.let { Connected360GpsQaCore(it, record.sport.speed) }
    private var lastNow = anchor ?: 0L
    private var pulseSegment = anchor?.let { Connected360AthleticQaPulseSegment(it) }
    companion object {
        const val MAX_MS = 6 * 60 * 60 * 1000L
        fun start(id: String, sport: Sport, now: Long, epoch: Long): Connected360AthleticQaCore {
            require(now >= 0)
            return Connected360AthleticQaCore(Record(id,sport,State.RUNNING,epoch,0,0.0,0,0,false),now)
        }
        // Explicit human resume of an interrupted or paused checkpoint only.
        fun recover(record: Record): Connected360AthleticQaCore {
            require(record.state != State.FINISHED)
            val safe = if (record.state == State.RUNNING) record.copy(state=State.INTERRUPTED,partial=true) else record
            return Connected360AthleticQaCore(safe,null)
        }
    }
    private fun time(now: Long): Long { require(now >= lastNow); lastNow = now; return now }
    fun accept(fix: Connected360GpsQaCore.Fix, now: Long, interactive: Boolean?): Boolean {
        time(now)
        val start = anchor ?: return false
        if (record.activeMs + now-start >= MAX_MS) return false
        return segment?.accept(fix,now,interactive) ?: false
    }
    fun acceptPulse(bpm:Int,epoch:Long,wallNow:Long,receipt:Long,now:Long,source:Connected360AthleticQaPulse.Source=Connected360AthleticQaPulse.Source.UNKNOWN):Boolean {
        time(now)
        val start=anchor?:return false
        if(record.activeMs+now-start>=MAX_MS||record.pulse.count>=21601)return false
        if(pulseSegment?.accept(bpm,epoch,wallNow,receipt,now)!=true)return false
        record=record.copy(pulse=record.pulse.add(bpm,source));return true
    }
    fun livePulse(now:Long):Int?=pulseSegment?.live(now)
    fun invalidatePulse(){pulseSegment?.invalidate()}
    fun gap(now: Long) { time(now); segment?.gap(); record = record.copy(partial=true) }
    fun lastFixMs(): Long? = segment?.snapshot()?.lastFixMs ?: anchor
    fun snapshot(now: Long): Record {
        time(now)
        val elapsed = anchor?.let { (now-it).coerceAtMost(MAX_MS-record.activeMs) } ?: 0L
        val s = segment?.snapshot()
        return record.copy(activeMs=record.activeMs+elapsed, meters=record.meters+(s?.meters ?: 0.0),
            fixes=record.fixes+(s?.accepted ?: 0),screenOffFixes=record.screenOffFixes+(s?.nonInteractiveReceipts ?: 0))
    }
    private fun settle(now: Long, state: State, partial: Boolean): Record {
        val final = snapshot(now)
        record = final.copy(state=state,partial=final.partial||partial||(final.fixes==0 && final.activeMs>0))
        segment?.stop(); segment=null; pulseSegment=null; anchor=null
        return record
    }
    fun pause(now: Long): Record { check(record.state==State.RUNNING); return settle(now,State.PAUSED,false) }
    fun resume(now: Long): Record {
        time(now); check(record.state in setOf(State.PAUSED,State.INTERRUPTED) && record.activeMs<MAX_MS)
        record=record.copy(state=State.RUNNING); anchor=now; segment=Connected360GpsQaCore(now,record.sport.speed); pulseSegment=Connected360AthleticQaPulseSegment(now); return record
    }
    fun finish(now: Long, interrupted: Boolean=false, endedEpochMs: Long?=null): Record {
        check(record.state!=State.FINISHED)
        val final=settle(now,if(interrupted) State.INTERRUPTED else State.FINISHED,interrupted)
        // Wall clock may jump. Preserve the activity, but never invent an end time.
        record=final.copy(endedEpochMs=endedEpochMs?.takeIf { !interrupted && it>=final.startedEpochMs && it-final.startedEpochMs>=final.activeMs })
        return record
    }
}

/** Bounded binary contract, no raw coordinates, identity, or sensor identifiers.
 * The entire journal is sealed with authenticated encryption by the repository. */
internal object Connected360AthleticQaCodec {
    private const val LEGACY_MAGIC=0x49424131
    private const val PULSE_MAGIC=0x49424132
    private const val MAGIC=0x49424133
    const val MAX_HISTORY=32
    data class Journal(val current: Connected360AthleticQaCore.Record?=null,val history: List<Connected360AthleticQaCore.Record> = emptyList()) {
        init {
            require(history.size<=MAX_HISTORY && history.all{it.state==Connected360AthleticQaCore.State.FINISHED})
            require(current?.state!=Connected360AthleticQaCore.State.FINISHED)
            val ids=history.map{it.id}+listOfNotNull(current?.id); require(ids.distinct().size==ids.size)
        }
        fun checkpoint(next: Connected360AthleticQaCore.Record): Journal {
            require(current==null || current.id==next.id)
            require(current!=null || history.size<MAX_HISTORY)
            current?.let { old ->
                require(old.sport==next.sport && old.startedEpochMs==next.startedEpochMs && next.activeMs>=old.activeMs &&
                    next.meters>=old.meters && next.fixes>=old.fixes && next.screenOffFixes>=old.screenOffFixes && (!old.partial || next.partial) && next.pulse.extends(old.pulse))
            }
            return if(next.state==Connected360AthleticQaCore.State.FINISHED) Journal(null,listOf(next)+history) else copy(current=next)
        }
    }
    private fun DataOutputStream.record(r: Connected360AthleticQaCore.Record) {
        writeUTF(r.id); writeUTF(r.sport.name); writeUTF(r.state.name); writeLong(r.startedEpochMs); writeLong(r.activeMs)
        writeDouble(r.meters); writeInt(r.fixes); writeInt(r.screenOffFixes); writeBoolean(r.partial)
        writeInt(r.pulse.count);writeLong(r.pulse.sum);writeInt(r.pulse.min);writeInt(r.pulse.max)
        writeInt(r.pulse.bleCount);writeInt(r.pulse.wearCount);writeLong(r.endedEpochMs ?: -1L)
    }
    private fun DataInputStream.record(magic:Int):Connected360AthleticQaCore.Record {
        val id=readUTF(); val sport=Connected360AthleticQaCore.Sport.valueOf(readUTF()); val state=Connected360AthleticQaCore.State.valueOf(readUTF())
        val start=readLong(); val active=readLong(); val meters=readDouble(); val fixes=readInt(); val off=readInt(); val partial=readBoolean()
        val pulse=if(magic==LEGACY_MAGIC) Connected360AthleticQaPulse() else {
            val count=readInt();val sum=readLong();val min=readInt();val max=readInt()
            Connected360AthleticQaPulse(count,sum,min,max,if(magic==MAGIC)readInt() else 0,if(magic==MAGIC)readInt() else 0)
        }
        val end=if(magic==MAGIC)readLong().let { require(it>=-1L); if(it==-1L)null else it } else null
        return Connected360AthleticQaCore.Record(id,sport,state,start,active,meters,fixes,off,partial,pulse,end)
    }
    fun encode(j: Journal): ByteArray=ByteArrayOutputStream().also { b -> DataOutputStream(b).use { d ->
        d.writeInt(MAGIC); d.writeBoolean(j.current!=null); j.current?.let{d.record(it)}; d.writeInt(j.history.size); j.history.forEach{d.record(it)}
    }}.toByteArray()
    fun decode(bytes: ByteArray): Journal {
        require(bytes.size in 9..16_384)
        return DataInputStream(ByteArrayInputStream(bytes)).use { d ->
            val magic=d.readInt(); require(magic in setOf(MAGIC,PULSE_MAGIC,LEGACY_MAGIC)); val current=if(d.readBoolean()) d.record(magic) else null
            val n=d.readInt(); require(n in 0..MAX_HISTORY); val history=List(n){d.record(magic)}; require(d.read()==-1); Journal(current,history)
        }
    }
}
