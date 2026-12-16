package cl.iberfit.m26.phone

import java.util.UUID

/** DEBUG service-facing state machine. Invoke on one background worker, not
 * Android's main looper. It does not register or start sensors, schedule proof
 * refresh, or create an offline authorization. The caller must stop sensors on
 * any non-running state/error and fence queued callbacks by service execution.
 * Only an explicit overlapping renewal on this worker preserves volatile state.
 * A lost proof or uncertain write discards volatile state; explicit recovery
 * reads only the last durable checkpoint. No clock extrapolation across gaps. */
internal class Connected360AccountAthleticController(
    private val session: Connected360AccountAthleticSession,
    private val elapsedMs: () -> Long,
    private val wallMs: () -> Long,
) {
    enum class Status { IDLE, RUNNING, PAUSED, RECOVERY_REQUIRED, PROOF_REQUIRED, RETIRED }
    private var core: Connected360AthleticQaCore? = null
    private var phase = Status.IDLE
    private var observed: Connected360NativeAccountBinding.Lease? = null
    private fun abandon(next: Status) { core = null; phase = next; if (next == Status.RETIRED) observed = null }
    private fun refresh(): Status = when (session.access()) {
        Connected360AccountAthleticSession.Access.RETIRED -> {
            abandon(Status.RETIRED); phase
        }
        Connected360AccountAthleticSession.Access.PROOF_REQUIRED -> {
            abandon(Status.PROOF_REQUIRED); phase
        }
        Connected360AccountAthleticSession.Access.READY -> {
            val current = session.captureReceipt()
            if (current == null) {
                abandon(Status.PROOF_REQUIRED)
            } else {
                if (phase == Status.PROOF_REQUIRED || (observed != null && observed !== current && core != null))
                    abandon(Status.RECOVERY_REQUIRED)
                observed = current
            }
            phase
        }
    }
    @Synchronized fun status(): Status = refresh()
    private fun ready() {
        val s = refresh()
        check(s != Status.RETIRED && s != Status.PROOF_REQUIRED) { "CL360_CAPTURE_AUTHORITY_REQUIRED" }
    }
    private fun <T> guarded(action: () -> T): T {
        ready()
        val authority = checkNotNull(observed)
        try {
            val result = action()
            ready()
            check(observed === authority && session.captureReceipt() === authority) { "CL360_CAPTURE_PROOF_CHANGED" }
            return result
        } catch (e: Exception) {
            if (refresh() !in setOf(Status.RETIRED, Status.PROOF_REQUIRED)) abandon(Status.RECOVERY_REQUIRED)
            throw e
        }
    }
    private fun expect(vararg allowed: Status) {
        ready()
        check(phase in allowed) { "CL360_CAPTURE_INVALID_TRANSITION" }
    }
    private fun save(record: Connected360AthleticQaCore.Record): Connected360AthleticQaCore.Record {
        val journal = session.checkpoint(record)
        val confirmed = if (record.state == Connected360AthleticQaCore.State.FINISHED)
            journal.history.firstOrNull { it.id == record.id } else journal.current
        check(confirmed == record) { "CL360_CAPTURE_UNCONFIRMED" }
        return record
    }
    /** Start while the existing receipt is valid. Capture and checkpoint can
     * continue while the remote signature is requested. No network I/O here. */
    @Synchronized fun beginRenewal():String {
        expect(Status.IDLE, Status.RUNNING, Status.PAUSED)
        return guarded { session.beginContinuousRenewal(checkNotNull(observed)) }
    }
    /** Accept only the matching overlap, on the same worker as sensor I/O.
     * An ordinary replacement or missed deadline still requires recovery. */
    @Synchronized fun completeRenewal(message:String,signature:String) {
        expect(Status.IDLE, Status.RUNNING, Status.PAUSED)
        val previous=checkNotNull(observed)
        try {
            val next=session.completeContinuousRenewal(previous,message,signature)
            check(session.captureReceipt() === next)
            observed=next
            ready()
            check(observed === next && session.captureReceipt() === next)
        } catch (e:Exception) {
            if (refresh() !in setOf(Status.RETIRED, Status.PROOF_REQUIRED)) abandon(Status.RECOVERY_REQUIRED)
            throw e
        }
    }
    @Synchronized fun start(sport: Connected360AthleticQaCore.Sport): Connected360AthleticQaCore.Record {
        expect(Status.IDLE)
        return guarded {
            check(phase == Status.IDLE)
            val journal = session.read()
            check(journal.current == null && journal.history.size < Connected360AthleticQaCodec.MAX_HISTORY)
            val now = elapsedMs()
            val c = Connected360AthleticQaCore.start(UUID.randomUUID().toString(), sport, now, wallMs())
            val r = save(c.snapshot(now)); core = c; phase = Status.RUNNING; r
        }
    }
    /** Explicit user action only. Never starts a fresh workout if recovery is absent.
     * Null means the durable journal has no open session (e.g. lost final ACK). */
    @Synchronized fun recover(): Connected360AthleticQaCore.Record? {
        expect(Status.IDLE, Status.RECOVERY_REQUIRED)
        return guarded {
            check(phase in setOf(Status.IDLE, Status.RECOVERY_REQUIRED))
            val saved = session.read().current ?: run { abandon(Status.IDLE); return@guarded null }
            val c = Connected360AthleticQaCore.recover(saved)
            val now = elapsedMs()
            // Persist the interruption before a caller may start sensors again.
            val r = save(c.snapshot(now)); core = c; phase = Status.PAUSED; r
        }
    }
    @Synchronized fun resume(): Connected360AthleticQaCore.Record {
        expect(Status.PAUSED)
        return guarded {
            check(phase == Status.PAUSED)
            val c = checkNotNull(core)
            val r = save(c.resume(elapsedMs())); phase = Status.RUNNING; r
        }
    }
    @Synchronized fun accept(fix: Connected360GpsQaCore.Fix, interactive: Boolean?): Boolean {
        if (refresh() != Status.RUNNING) return false
        return guarded { checkNotNull(core).accept(fix, elapsedMs(), interactive) }
    }
    @Synchronized fun acceptPulse(bpm: Int, epoch: Long, receipt: Long, source:Connected360AthleticQaPulse.Source=Connected360AthleticQaPulse.Source.UNKNOWN): Boolean {
        if (refresh() != Status.RUNNING) return false
        return guarded { checkNotNull(core).acceptPulse(bpm, epoch, wallMs(), receipt, elapsedMs(),source) }
    }
    @Synchronized fun checkpoint(): Connected360AthleticQaCore.Record {
        expect(Status.RUNNING, Status.PAUSED)
        return guarded {
            check(phase == Status.RUNNING || phase == Status.PAUSED)
            save(checkNotNull(core).snapshot(elapsedMs()))
        }
    }
    @Synchronized fun pause(): Connected360AthleticQaCore.Record {
        expect(Status.RUNNING)
        return guarded {
            check(phase == Status.RUNNING)
            val r = save(checkNotNull(core).pause(elapsedMs())); phase = Status.PAUSED; r
        }
    }
    @Synchronized fun finish(): Connected360AthleticQaCore.Record {
        expect(Status.RUNNING, Status.PAUSED)
        return guarded {
            check(phase == Status.RUNNING || phase == Status.PAUSED)
            val r = save(checkNotNull(core).finish(elapsedMs(),endedEpochMs=wallMs())); abandon(Status.IDLE); r
        }
    }
    /** Retire the authority first, including any write currently on the worker. */
    fun retire() { session.retire(); synchronized(this) { abandon(Status.RETIRED) } }
}
