package cl.iberfit.m26.phone

import java.util.concurrent.atomic.AtomicReference

/** Journal access for a future native service. Requires trusted session
 * lifecycle authority, not a WebView boolean. Receipt expiry is not workout
 * termination; it blocks I/O until a fresh same-session proof. No offline grant,
 * sensor starts, network calls or auth token handling. */
internal class Connected360AccountAthleticSession(
    private val binding: Connected360NativeAccountBinding,
    initial: Connected360NativeAccountBinding.Lease,
    private val keys: Connected360FreeActivityNativeCipher.Keys,
    private val sessionStillCurrent: () -> Boolean,
    private val storage: (String) -> Connected360AthleticQaRepository.Storage,
) {
    enum class Access { READY, PROOF_REQUIRED, RETIRED }
    private val scope = initial
    private val receipt = AtomicReference<Connected360NativeAccountBinding.Lease?>(initial)
    init { check(access() == Access.READY) { "CL360_SESSION_NOT_READY" } }
    fun retire() { receipt.set(null) }
    private fun active(): Boolean {
        if (receipt.get() == null) return false
        if (!runCatching(sessionStillCurrent).getOrDefault(false)) { retire(); return false }
        return receipt.get() != null
    }
    fun access(): Access {
        if (!active()) return Access.RETIRED
        val r = receipt.get() ?: return Access.RETIRED
        val valid = binding.isCurrent(r)
        return if (receipt.get() !== r) {
            if (receipt.get() == null) Access.RETIRED else Access.PROOF_REQUIRED
        } else if (valid) Access.READY else Access.PROOF_REQUIRED
    }
    /** Never silently follow a login, account switch or project change. */
    fun renew(next: Connected360NativeAccountBinding.Lease): Boolean {
        if (!active()) return false
        val old = receipt.get() ?: return false
        if (next.projectRef != scope.projectRef || next.ownerId != scope.ownerId ||
            next.clientId != scope.clientId || next.sessionId != scope.sessionId) {
            retire(); return false
        }
        if (!binding.isCurrent(next)) return false
        return receipt.compareAndSet(old,next) && current(next)
    }
    /** These two operations are for the same serialized capture worker. A
     * network request may run between them; no lock or token crosses that gap. */
    internal fun beginContinuousRenewal(previous:Connected360NativeAccountBinding.Lease):String {
        check(current(previous))
        val challenge=binding.beginRenewal(previous)
        check(current(previous))
        return challenge
    }
    internal fun completeContinuousRenewal(previous:Connected360NativeAccountBinding.Lease,
        message:String,signature:String):Connected360NativeAccountBinding.Lease {
        check(current(previous))
        val next=binding.acceptRenewal(previous,message,signature)
        check(renew(next) && current(next)) { "CL360_SESSION_RENEWAL_CHANGED" }
        return next
    }
    private fun current(r: Connected360NativeAccountBinding.Lease): Boolean =
        active() && receipt.get() === r && binding.isCurrent(r) && receipt.get() === r
    // Opaque receipt identity for a service-side continuity fence. Never
    // infer uninterrupted capture from a replacement proof alone.
    internal fun captureReceipt(): Connected360NativeAccountBinding.Lease? {
        val r = receipt.get() ?: return null
        return if (current(r)) r else null
    }
    private fun <T> io(block: (Connected360AccountAthleticJournal) -> T): T {
        val r = receipt.get() ?: error("CL360_SESSION_RETIRED")
        check(current(r)) { "CL360_SESSION_PROOF_REQUIRED" }
        val journal = Connected360AccountAthleticJournal(binding,r,keys,storage) { current(r) }
        val result = block(journal)
        check(current(r)) { "CL360_SESSION_CHANGED" }
        return result
    }
    fun read() = io { it.read() }
    fun checkpoint(record: Connected360AthleticQaCore.Record) = io { it.checkpoint(record) }
}
