package cl.iberfit.m26.phone

import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicReference

/** DEBUG composition boundary, not a session provider. The native host must
 * supply an independent, thread-safe authority for the exact signed session,
 * with explicit logout/account-switch notification. WebView visibility, stored
 * account IDs, and a cached JWT are not suitable implementations.
 * A handed-off attempt owns the lane until its sensor shutdown is confirmed. */
internal class Connected360NativeCaptureAuthority(
    private val sessionCurrent: (Connected360NativeAccountBinding.Lease) -> Boolean,
) {
    internal class Attempt internal constructor(
        private val fence: AtomicBoolean,
        private val authorization: Connected360OfflineCaptureAuthorization,
        private var admissionCurrent: (() -> Boolean)?,
    ) {
        val challenge: String get() = authorization.challenge
        internal var handedOff = false
        internal var serviceIssued = false
        internal fun invalidate() { fence.set(false); admissionCurrent = null }
        internal fun accept(message: String, signature: String): Connected360OfflineCaptureAuthorization.Grant {
            val gate = requireNotNull(admissionCurrent)
            try {
                check(gate())
                val grant = authorization.accept(message, signature)
                check(gate())
                return grant
            } finally { admissionCurrent = null }
        }
    }
    /** One service admission, consumed once. A failed or uncertain stop never
     * releases the authority slot. Only the owning service may report completion. */
    internal class ServiceAdmission internal constructor(
        private val grant: Connected360OfflineCaptureAuthorization.Grant,
        private val complete: () -> Boolean,
    ) {
        private val claimed = AtomicBoolean(false)
        private val completed = AtomicBoolean(false)
        fun claim(): Connected360OfflineCaptureAuthorization.Grant? =
            if (claimed.compareAndSet(false, true)) grant else null
        /** A renewal is allowed only for this claimed, still live admission. */
        internal fun isActive(): Boolean = claimed.get() && !completed.get() && grant.active()
        /** Release a handed-off grant if the host never submitted it. */
        fun abandonBeforeClaim(): Boolean =
            if (claimed.compareAndSet(false, true)) stopped(true) else false
        fun stopped(confirmed: Boolean): Boolean {
            if (!claimed.get()) return false
            grant.retire()
            if (!confirmed || !completed.compareAndSet(false, true)) return false
            return complete()
        }
    }
    private companion object { val processSlot = AtomicReference<Attempt?>(null) }
    private var slot: Attempt? = null
    private fun release(attempt: Attempt) {
        check(processSlot.compareAndSet(attempt, null))
        slot = null
    }
    private var closed = false

    /** Called only from a trusted native gesture with a current signed proof.
     * No session credential or capture grant is persisted. */
    @Synchronized fun prepare(binding: Connected360NativeAccountBinding,
        receipt: Connected360NativeAccountBinding.Lease, workoutId: String,
        wallMs: () -> Long, elapsedMs: () -> Long, admissionCurrent: () -> Boolean): Attempt {
        check(!closed && slot == null && processSlot.get() == null && binding.isCurrent(receipt) && admissionCurrent())
        val fence = AtomicBoolean(true)
        // This callback must not acquire the authority monitor: grant.active()
        // can run concurrently on the service worker during revocation.
        val localLive = {
            if (fence.get() && !runCatching { sessionCurrent(receipt) }.getOrDefault(false)) fence.set(false)
            fence.get()
        }
        val authorization = Connected360OfflineCaptureAuthorization(binding, receipt, workoutId,
            wallMs, elapsedMs, localLive)
        return Attempt(fence, authorization, admissionCurrent).also {
            check(processSlot.compareAndSet(null, it)); slot = it
        }
    }
    @Synchronized fun accept(attempt: Attempt, message: String, signature: String): Connected360OfflineCaptureAuthorization.Grant {
        check(!closed && slot === attempt && !attempt.handedOff)
        try {
            val grant = attempt.accept(message, signature)
            check(grant.active())
            attempt.handedOff = true
            return grant
        } catch (e: Exception) {
            attempt.invalidate(); release(attempt); throw e
        }
    }
    /** Native-only handoff: verify the signed grant and bind its lifetime to
     * the exact service attempt. No raw grant is accepted by the service. */
    @Synchronized fun acceptForService(attempt: Attempt, message: String, signature: String): ServiceAdmission {
        check(!attempt.serviceIssued)
        val grant = accept(attempt, message, signature)
        attempt.serviceIssued = true
        return ServiceAdmission(grant) { confirmStopped(attempt) }
    }
    /** A cancelled challenge has never enabled sensors. After handoff, only
     * actual shutdown confirmation may release the reservation. */
    @Synchronized fun cancel(attempt: Attempt): Boolean {
        if (slot !== attempt) return false
        attempt.invalidate()
        if (attempt.handedOff) return false
        release(attempt)
        return true
    }
    @Synchronized fun confirmStopped(attempt: Attempt): Boolean {
        if (slot !== attempt || !attempt.handedOff) return false
        attempt.invalidate(); release(attempt)
        return true
    }
    /** Terminal for this host lifecycle. A new account requires a new host
     * authority AND the existing process-wide service admission fence. */
    @Synchronized fun retire() {
        closed = true
        slot?.invalidate()
        slot?.let { if (!it.handedOff) release(it) }
    }
}
