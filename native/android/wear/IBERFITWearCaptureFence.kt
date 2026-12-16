package cl.iberfit.nativebridge.wear

/** A process-wide lease prevents a late start/end future from operating on a
 * newer exercise. Failure to end an owned exercise retains the lease; recovery
 * must be explicit, not an automatic takeover. No identity is persisted here. */
internal class IBERFITWearCaptureLease {
    private var owner: Any? = null
    @Synchronized fun acquire(candidate: Any): Boolean {
        if (owner != null) return false
        owner = candidate
        return true
    }
    @Synchronized fun owns(candidate: Any): Boolean = owner === candidate
    @Synchronized fun release(candidate: Any): Boolean {
        if (owner !== candidate) return false
        owner = null
        return true
    }
}

/** Live samples are not historical import. A monotonic timestamp is required,
 * and no sample before the current confirmed active segment may escape. */
internal class IBERFITWearLiveSampleFence(private val maxAgeMs: Long = 15_000L) {
    init { require(maxAgeMs in 1..60_000) }
    private var segmentStart: Long? = null
    private var lastSample: Long? = null
    fun suspendCapture() { segmentStart = null; lastSample = null }
    fun confirmActive(nowBootMs: Long) {
        if (nowBootMs < 0 || segmentStart != null) return
        segmentStart = nowBootMs
        lastSample = null
    }
    fun recordedAt(sampleBootMs: Long, nowBootMs: Long, nowEpochMs: Long): Long? {
        val start = segmentStart ?: return null
        if (sampleBootMs < start || nowBootMs < sampleBootMs || nowEpochMs <= 0) return null
        val age = nowBootMs - sampleBootMs
        if (age > maxAgeMs || nowEpochMs <= age || (lastSample?.let { sampleBootMs <= it } == true)) return null
        lastSample = sampleBootMs
        return nowEpochMs - age
    }
}
