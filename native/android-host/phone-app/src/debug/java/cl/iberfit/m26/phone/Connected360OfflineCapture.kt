package cl.iberfit.m26.phone

import java.security.MessageDigest
import java.security.SecureRandom
import java.util.UUID

/** Shared process lane for capture and recovery. No cross-process ownership. */
internal object Connected360OfflineCaptureDisk {
    val lane = Any()
    private val uuid = Regex("[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}")
    fun namespace(scope: Connected360NativeAccountBinding.Lease, workoutId: String): String {
        require(uuid.matches(workoutId))
        return "athletic-offline-v1-" + MessageDigest.getInstance("SHA-256")
            .digest("IBERFIT|offline|v1|${scope.namespace}|$workoutId".toByteArray(Charsets.UTF_8))
            .joinToString("") { "%02x".format(it.toInt() and 255) }
    }
}

/** DEBUG only. Separate, server-signed single-workout capability. A trusted
 * native gesture and local account lifecycle are mandatory at the call site.
 * The capability is memory-only: neither reboot nor process death restores it.
 * Offline remote revocation is inherently delayed; no remote/history access. */
internal class Connected360OfflineCaptureAuthorization(
    private val binding: Connected360NativeAccountBinding,
    private val receipt: Connected360NativeAccountBinding.Lease,
    private val workoutId: String,
    private val wallMs: () -> Long,
    private val elapsedMs: () -> Long,
    private val localSessionCurrent: () -> Boolean,
    random: SecureRandom = SecureRandom(),
) {
    companion object {
        const val MAX_DURATION_MS = 6 * 60 * 60 * 1000L
        private const val CHALLENGE_MS = 30_000L
        private val uuid = Regex("[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}")
        private fun hex(b: ByteArray) = b.joinToString("") { "%02x".format(it.toInt() and 255) }
    }
    private val started = elapsedMs()
    val challenge: String
    private var consumed = false
    init {
        require(uuid.matches(workoutId) && UUID.fromString(workoutId).toString() == workoutId)
        require(started in 0..Long.MAX_VALUE-MAX_DURATION_MS && binding.isCurrent(receipt) && localLive())
        challenge = hex(ByteArray(32).also(random::nextBytes))
    }
    private fun localLive() = runCatching(localSessionCurrent).getOrDefault(false)
    @Synchronized fun accept(message: String, signature: String): Grant {
        check(!consumed); consumed = true
        val e = elapsedMs(); val w = wallMs()
        require(e >= started && e-started < CHALLENGE_MS && e <= Long.MAX_VALUE-MAX_DURATION_MS)
        require(w in 0..8_640_000_000_000_000L && localLive() && binding.isCurrent(receipt))
        require(message.length in 1..512)
        val f = message.split('|'); require(f.size == 9)
        require(f.take(7) == listOf("IBERFIT_OFFLINE_CAPTURE_V1", receipt.projectRef, receipt.ownerId,
            receipt.clientId, receipt.sessionId, workoutId, challenge))
        val issued = f[7].toLong(); val expires = f[8].toLong()
        require(f[7] == issued.toString() && f[8] == expires.toString())
        require(issued in 0..w && expires in (issued+1)..(issued+MAX_DURATION_MS) && w < expires)
        require(binding.verifyOfflineCaptureSignature(receipt,message,signature) && localLive())
        val deadline = e + (expires-w)
        require(elapsedMs() in e until deadline)
        return Grant(receipt,workoutId,e,deadline,elapsedMs,localSessionCurrent)
    }
    internal class Grant internal constructor(
        internal val scope: Connected360NativeAccountBinding.Lease, internal val workoutId: String,
        private val from: Long, private val until: Long, private val elapsedMs: () -> Long,
        private val localSessionCurrent: () -> Boolean,
    ) {
        internal val namespace = Connected360OfflineCaptureDisk.namespace(scope, workoutId)
        private var retired = false
        private var last = from
        @Synchronized fun active(): Boolean {
            val n=elapsedMs()
            if (retired || n < last || n < from || n >= until || !runCatching(localSessionCurrent).getOrDefault(false)) retired=true
            else last=n
            return !retired
        }
        @Synchronized fun retire() { retired=true }
    }
}

/** Separate encrypted spool, one workout, no plaintext read API. No history
 * access, no upload, no resume after process death. A fresh online recovery
 * adapter must later reconcile the retained file; never overwrite it on start.
 * Caller must serialize sensor events and stop sensors immediately on failure. */
internal class Connected360OfflineCaptureSpool(
    private val grant: Connected360OfflineCaptureAuthorization.Grant,
    keys: Connected360FreeActivityNativeCipher.Keys,
    private val registerPending: (() -> Unit)? = null,
    storageForNamespace: (String) -> Connected360AthleticQaRepository.Storage,
) {
    private val storage=storageForNamespace(grant.namespace)
    private val cipher=Connected360FreeActivityNativeCipher(grant.scope.projectRef,grant.scope.ownerId,
        grant.scope.clientId,keys,grant.workoutId) { grant.active() }
    private var last: Connected360AthleticQaCore.Record?=null
    private var committed: ByteArray?=null
    private var failed=false
    init { synchronized(Connected360OfflineCaptureDisk.lane) { check(grant.active() && storage.read()==null) } }
    internal fun usesGrant(value:Connected360OfflineCaptureAuthorization.Grant)=grant===value
    fun checkpoint(record: Connected360AthleticQaCore.Record) = synchronized(Connected360OfflineCaptureDisk.lane) {
        check(!failed && grant.active() && record.id==grant.workoutId)
        try {
            val disk=storage.read()
            check(if(committed==null) disk==null else disk?.contentEquals(committed!!)==true)
            if(record==last) { check(grant.active()); return@synchronized }
            check(last?.state != Connected360AthleticQaCore.State.FINISHED)
            val next=Connected360AthleticQaCodec.Journal(current=last).checkpoint(record)
            // Durable discovery must precede the first spool write. Failure
            // retires capture; a marker alone never claims a finished record.
            if (committed==null) { registerPending?.invoke(); check(grant.active()) }
            val plain=Connected360AthleticQaCodec.encode(next)
            val sealed=try { cipher.seal(plain,committed==null) } finally { plain.fill(0) }
            val envelope=sealed.iv+sealed.ciphertext
            check(grant.active());storage.replace(envelope)
            check(storage.read()?.contentEquals(envelope)==true && grant.active())
            committed=envelope;last=record
        } catch(e:Exception) { failed=true;grant.retire();throw e }
    }
}
