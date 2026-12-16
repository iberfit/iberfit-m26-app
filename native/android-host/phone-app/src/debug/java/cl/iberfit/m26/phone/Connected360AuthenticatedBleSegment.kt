package cl.iberfit.m26.phone

import java.util.concurrent.atomic.AtomicBoolean

/** Per-segment local emission fence. Callbacks may originate on GATT threads;
 * delivery always rechecks permission and retirement on the service worker. */
internal class Connected360AuthenticatedBleSegment(
    private val allowed: () -> Boolean,
    private val enqueue: (() -> Unit) -> Boolean,
    private val sample: (Int, Long, Long) -> Unit,
    private val failed: () -> Unit,
    private val startedAt: Long,
    private val elapsedMs: () -> Long,
) {
    private val retired = AtomicBoolean(false)
    private val ready = AtomicBoolean(false)
    private val fault = AtomicBoolean(false)
    private fun current() = !retired.get() && !fault.get() && runCatching { allowed() }.getOrDefault(false)
    fun healthy(): Boolean {
        val now = elapsedMs()
        return current() && now >= startedAt && (ready.get() || now - startedAt < 20_000L)
    }
    fun connected() {
        val now = elapsedMs()
        if (current() && now >= startedAt && now - startedAt < 20_000L) ready.set(true)
        else failure()
    }
    fun retire() { retired.set(true); ready.set(false) }
    fun failure() {
        if (!retired.get() && fault.compareAndSet(false,true)) {
            ready.set(false)
            enqueue { if (!retired.get()) failed() }
        }
    }
    fun measurement(bpm: Int, contact: Boolean?, recorded: Long, receipt: Long) {
        if (!current() || !ready.get() || bpm !in 25..240 || contact == false || recorded <= 0 || receipt < startedAt) return
        if (!enqueue { if (current() && ready.get()) sample(bpm,recorded,receipt) }) failure()
    }
}
