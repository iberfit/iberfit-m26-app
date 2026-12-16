package cl.iberfit.nativebridge.runtime

/** Exact local selection; neither connectivity nor proximity constitutes consent.
 * This is a QA device preference, not a verified account or bilateral pairing. */
internal object IBERFITWearPreferredPeer {
    fun resolve(preferred: String?, connected: List<String>): String? =
        preferred?.takeIf { IBERFITWearPeerSession.validId(it) && it in connected }

    /** Watch-side DEBUG consent. Never infer authorization from connectivity. */
    fun authorized(preferred: String?, source: String): Boolean =
        preferred != null && IBERFITWearPeerSession.validId(preferred) && preferred == source

    fun selectable(connected: List<String>): List<String> =
        connected.filter(IBERFITWearPeerSession::validId).distinct()

    /** Revalidate against a fresh discovery after a user selects an entry. */
    fun confirm(selected: String, offered: List<String>, connected: List<String>): String? =
        selected.takeIf { it in selectable(offered) && resolve(it, connected) != null }
}

/** A lost stop receipt must not force another start. Re-acknowledge only a stop
 * whose handler actually accepted it, for the same source and execution.
 * Process-local evidence: after restart it is deliberately unavailable. */
internal class IBERFITWearAcceptedStop(private val limit: Int = 4096) {
    private data class Key(val peer: String, val execution: String)
    private val completed = mutableMapOf<Key, Long>()
    @Synchronized fun record(peer: String, command: IBERFITWearCommand) {
        if (!IBERFITWearPeerSession.validId(peer) || !command.valid() || command.action != "stop") return
        val key = Key(peer, command.executionId)
        if (key !in completed && completed.size < limit) completed[key] = command.sequence
    }
    @Synchronized fun confirms(peer: String, command: IBERFITWearCommand): Boolean {
        if (!command.valid() || command.action != "stop") return false
        val original = completed[Key(peer, command.executionId)] ?: return false
        return command.sequence >= original
    }
}
