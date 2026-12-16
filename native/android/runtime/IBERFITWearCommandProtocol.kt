package cl.iberfit.nativebridge.runtime

/** Wire identity, independent of Android/GMS. A receipt acknowledges the local
 * command handler, never sensor readiness or the presence of a measurement. */
internal data class IBERFITWearCommand(
    val action: String, val executionId: String, val requestId: String, val sequence: Long
) {
    fun valid(): Boolean = action in setOf("start", "pause", "resume", "stop") &&
        IBERFITWearPeerSession.validId(executionId) && IBERFITWearPeerSession.validId(requestId) &&
        sequence in 1..1_000_000 && (action != "start" || sequence == 1L)
}

/** Process-lifetime ordering and replay fence. A stop arriving before start
 * tombstones that execution. No eviction that could resurrect an old start.
 * Durable pairing and replay protection across process death remain separate. */
internal class IBERFITWearCommandOrder(private val limit: Int = 4096) {
    private data class Key(val peer: String, val execution: String)
    private var active: Key? = null
    private var lastSequence = 0L
    private val retired = mutableSetOf<Key>()
    @Synchronized fun admit(peer: String, command: IBERFITWearCommand): Boolean {
        if (!IBERFITWearPeerSession.validId(peer) || !command.valid()) return false
        val key = Key(peer, command.executionId)
        if (key in retired) return false
        if (command.action == "start") {
            if (active != null || retired.size >= limit) return false
            active = key; lastSequence = command.sequence; return true
        }
        if (active != key) {
            if (command.action == "stop" && retired.size < limit) retired.add(key)
            return false
        }
        if (command.sequence <= lastSequence) return false
        lastSequence = command.sequence
        if (command.action == "stop") { retired.add(key); active = null }
        return true
    }
    @Synchronized fun sequenceFor(peer: String, executionId: String): Long? =
        lastSequence.takeIf { active == Key(peer, executionId) }
    @Synchronized fun retire(peer: String, executionId: String) {
        val key = Key(peer, executionId)
        if (active == key) { active = null; retired.add(key) }
        else if (retired.size < limit && IBERFITWearPeerSession.validId(peer) && IBERFITWearPeerSession.validId(executionId)) retired.add(key)
    }
    @Synchronized fun retireActive() {
        active?.let { retired.add(it) }; active = null
    }
}
