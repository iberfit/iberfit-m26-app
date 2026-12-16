package cl.iberfit.nativebridge.runtime

/** Process-local route. No fallback to another watch during a workout. This is
 * not durable user consent; explicit pairing remains a separate requirement. */
internal class IBERFITWearPeerSession {
    data class Route(val executionId: String, val generation: Long, val peer: String?)
    private var route: Route? = null
    private var generation = 0L

    @Synchronized fun begin(executionId: String): Route? {
        if (!validId(executionId) || route != null) return null
        return Route(executionId, ++generation, null).also { route = it }
    }
    @Synchronized fun bind(request: Route, candidates: List<String>): Route? {
        if (route != request || request.peer != null) return null
        val peer = candidates.distinct().singleOrNull()?.takeIf(::validId) ?: return null
        return request.copy(peer = peer).also { route = it }
    }
    @Synchronized fun current(executionId: String): Route? = route?.takeIf { it.executionId == executionId }
    @Synchronized fun isCurrent(request: Route): Boolean = route == request
    @Synchronized fun accepts(peer: String, executionId: String): Boolean =
        route?.let { it.peer == peer && it.executionId == executionId } == true
    @Synchronized fun clear(request: Route) { if (route == request) route = null }
    @Synchronized fun reset() { route = null; generation++ }
    companion object {
        fun validId(value: String): Boolean = value.length in 1..128 && value.all { it in '!'..'~' }
    }
}

/** Watch-side source and execution fence. All methods are invoked on the
 * service main thread. A stop for a different execution can never stop capture. */
internal class IBERFITWearIncomingSession {
    private data class Owner(val peer: String, val execution: String)
    private var owner: Owner? = null
    private val retired = linkedSetOf<Owner>()
    private var paused = false
    @Synchronized fun begin(peer: String, execution: String): Boolean {
        if (!IBERFITWearPeerSession.validId(peer) || !IBERFITWearPeerSession.validId(execution)) return false
        val next = Owner(peer, execution)
        if (owner != null || retired.size >= 256 || next in retired) return false
        owner = next
        paused = false
        return true
    }
    @Synchronized fun permits(peer: String, execution: String): Boolean = owner == Owner(peer, execution)
    @Synchronized fun peerFor(execution: String): String? = owner?.takeIf { !paused && it.execution == execution }?.peer
    @Synchronized fun setPaused(peer: String, execution: String, value: Boolean): Boolean {
        if (!permits(peer, execution)) return false
        paused = value; return true
    }
    @Synchronized fun end(peer: String, execution: String): Boolean {
        if (!permits(peer, execution)) return false
        retired.add(requireNotNull(owner)); owner = null; paused = false; return true
    }
}
