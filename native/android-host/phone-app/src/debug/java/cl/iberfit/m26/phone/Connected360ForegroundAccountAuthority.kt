package cl.iberfit.m26.phone

/** Foreground-only, process-memory authority for the DEBUG proof ingress.
 * Visibility is a revocation fence, not proof of identity. Only the signed
 * verifier establishes identity. No offline grant, sensor, history, or token
 * is exposed to the web bridge. Call from the owning WebView lifecycle thread. */
internal class Connected360ForegroundAccountAuthority(
    private val verifier: Connected360NativeAccountBinding,
    private val visible: () -> Boolean,
) {
    private var receipt: Connected360NativeAccountBinding.Lease? = null
    private var pending = false
    private var renewal: Connected360NativeAccountBinding.Lease? = null

    @Synchronized fun retire() {
        pending = false
        renewal = null
        receipt = null
        verifier.retire()
    }
    private fun live(): Boolean {
        if (runCatching(visible).getOrDefault(false)) return true
        retire()
        return false
    }
    @Synchronized fun hasCurrent(): Boolean {
        if (!live()) return false
        val current = receipt ?: return false
        if (!verifier.isCurrent(current)) { retire(); return false }
        return true
    }
    /** A read-only history admission, tied to this exact signed receipt. */
    @Synchronized fun historyLease(): Connected360NativeAccountBinding.Lease {
        check(hasCurrent() && !pending)
        return requireNotNull(receipt)
    }
    /** Native-only composition hook; no bridge action is registered for it.
     * Visibility gates admission, never the lifetime of an offline grant. */
    internal fun prepareCapture(lifecycle: Connected360NativeCaptureAuthority,
        workoutId: String, wallMs: () -> Long, elapsedMs: () -> Long): Connected360NativeCaptureAuthority.Attempt {
        val current = synchronized(this) {
            check(hasCurrent() && !pending); requireNotNull(receipt)
        }
        // Never hold the foreground lock while acquiring the lifecycle lock.
        return lifecycle.prepare(verifier, current, workoutId, wallMs, elapsedMs) {
            synchronized(this) { hasCurrent() && !pending && receipt === current }
        }
    }
    @Synchronized fun challenge(): String {
        check(live())
        // A duplicated challenge cannot replace an outstanding exchange.
        if (pending) { retire(); error("CL360_FOREGROUND_PENDING") }
        val old = if (hasCurrent()) receipt else null
        return try {
            val nonce = if (old == null) verifier.begin() else verifier.beginRenewal(old)
            check(live())
            renewal = old
            pending = true
            nonce
        } catch (e: Exception) { retire(); throw e }
    }
    @Synchronized fun accept(message: String, signature: String): Boolean {
        try {
            check(live() && pending)
            val old = renewal
            pending = false
            renewal = null
            val next = if (old == null) verifier.accept(message, signature)
                else verifier.acceptRenewal(old, message, signature)
            check(live() && verifier.isCurrent(next))
            receipt = next
            check(hasCurrent())
            return true
        } catch (e: Exception) { retire(); throw e }
    }
}
