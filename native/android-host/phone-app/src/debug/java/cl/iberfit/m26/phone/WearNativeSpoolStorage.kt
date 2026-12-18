package cl.iberfit.m26.phone

import cl.iberfit.m26.wear.experience.WearCheckpointEvidence
import cl.iberfit.m26.wear.experience.WearPhoneCommandGate as Gate

/** Native offline spool only. Uses the existing cipher, AAD and storage lane.
 * The existing capture/recovery caller owns serialization and authorization.
 * No read, write or mutation is exposed to the watch. */
internal class WearNativeSpoolStorage(private val scope: Gate.Scope, private val workoutId: String,
    private val cipher: Connected360FreeActivityNativeCipher,
    private val storage: Connected360AthleticQaRepository.Storage,
    private val current: () -> Boolean) {
    private val frame = WearCanonicalSpoolFrame(scope, workoutId)
    private fun guard() = check(current()) { "WX_SPOOL_AUTHORITY" }
    private fun <T> read(raw: ByteArray, block: (ByteArray) -> T): T {
        guard(); require(raw.size in 29..MAX_ENVELOPE)
        val plain = cipher.open(raw.copyOfRange(0,12),raw.copyOfRange(12,raw.size))
        return try { guard(); val result=block(plain); guard(); result } finally { plain.fill(0) }
    }
    fun decode(raw: ByteArray): Connected360AthleticQaCodec.Journal = read(raw,frame::decode)
    fun proof(raw: ByteArray, entry: Gate.Entry): WearCheckpointEvidence.Proof {
        guard(); check(same(storage.read(),raw)) { "WX_SPOOL_CHANGED" }
        val result=read(raw) { frame.proof(it,entry,current) }
        check(same(storage.read(),raw)) { "WX_SPOOL_CHANGED" }; guard(); return result
    }
    /** previous must be the exact previously verified encrypted bytes. Never
     * recreate a missing file or discard an outstanding marker. A failed
     * readback is uncertain: the owner must retire the capture, never retry. */
    fun checkpoint(previous: ByteArray?, next: Connected360AthleticQaCodec.Journal,
        evidence: Evidence? = null): ByteArray {
        guard(); evidence?.let { check(it.current()) { "WX_ORDER_AUTHORITY" } }
        val record=next.current ?: next.history.single()
        require(record.id==workoutId && if(next.current!=null)next.history.isEmpty() else next.history.size==1)
        check(same(storage.read(),previous)) { "WX_SPOOL_CHANGED" }
        val plain=if(previous==null) {
            require(evidence==null && next.current?.state==Connected360AthleticQaCore.State.RUNNING)
            Connected360AthleticQaCodec.encode(next)
        } else read(previous) { old ->
            if(evidence==null) frame.retain(old,next)
            else frame.transition(old,next,evidence.entry,evidence.journal,evidence.stopped)
        }
        val encrypted=try { cipher.seal(plain,previous==null) } finally { plain.fill(0) }
        val envelope=encrypted.iv+encrypted.ciphertext
        require(envelope.size in 29..MAX_ENVELOPE)
        guard(); check(same(storage.read(),previous)) { "WX_SPOOL_CHANGED" }
        guard(); evidence?.let { check(it.current()) { "WX_ORDER_AUTHORITY" } }; storage.replace(envelope)
        guard(); evidence?.let { check(it.current()) { "WX_ORDER_AUTHORITY" } }; check(same(storage.read(),envelope)) { "WX_SPOOL_UNCONFIRMED" }
        check(decode(envelope)==next); guard(); return envelope
    }
    data class Evidence(val entry:Gate.Entry,val journal:Gate.Journal,val stopped:Boolean,val current:()->Boolean={true})
    companion object {
        const val MAX_ENVELOPE=WearCheckpointEvidence.MAX_FRAME+28
        private fun same(a:ByteArray?,b:ByteArray?)=if(a==null||b==null)a==null&&b==null else a.contentEquals(b)
    }
}
