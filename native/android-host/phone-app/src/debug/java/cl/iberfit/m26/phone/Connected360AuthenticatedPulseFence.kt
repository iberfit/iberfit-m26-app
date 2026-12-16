package cl.iberfit.m26.phone

import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicReference

/** One segment, one remote stop result. The worker may wait; the Android main
 * looper must never wait for a receipt. Timeout is uncertainty, not success. */
internal class Connected360AuthenticatedPulseFence {
    private val retired = AtomicBoolean(false)
    private val result = AtomicReference<Boolean?>(null)
    private val done = CountDownLatch(1)
    fun accepts() = !retired.get() && result.get() == null
    fun retire() { retired.set(true) }
    fun complete(confirmed: Boolean) {
        retire()
        if (result.compareAndSet(null, confirmed)) done.countDown()
    }
    fun awaitStop(timeoutMs: Long): Boolean {
        require(timeoutMs in 0..12_000L)
        retire()
        return try {
            if (!done.await(timeoutMs, TimeUnit.MILLISECONDS)) { complete(false); false }
            else result.get() == true
        } catch (_: InterruptedException) {
            complete(false); Thread.currentThread().interrupt(); false
        }
    }
}
