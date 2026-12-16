package cl.iberfit.nativebridge.runtime

/** Correlation contract for the versioned Wear command protocol. A GMS
 * send result is not a remote receipt. */
internal class IBERFITWearCommandReceipt(
    private val peer: String,
    private val execution: String,
    private val request: String,
    private val action: String,
    private val deadlineMs: Long,
) {
    enum class Outcome { ACCEPTED, REJECTED, TIMED_OUT }
    private var outcome: Outcome? = null
    init {
        require(listOf(peer, execution, request).all(IBERFITWearPeerSession::validId))
        require(action in setOf("start", "pause", "resume", "stop"))
        require(deadlineMs > 0)
    }
    @Synchronized fun receive(sourcePeer: String, executionId: String, requestId: String,
        receivedAction: String, accepted: Boolean, nowMs: Long): Outcome? {
        if (outcome != null) return null
        if (nowMs >= deadlineMs) return expire(nowMs)
        if (sourcePeer != peer || executionId != execution || requestId != request || receivedAction != action) return null
        return (if (accepted) Outcome.ACCEPTED else Outcome.REJECTED).also { outcome = it }
    }
    @Synchronized fun expire(nowMs: Long): Outcome? {
        if (outcome != null || nowMs < deadlineMs) return null
        return Outcome.TIMED_OUT.also { outcome = it }
    }
}
