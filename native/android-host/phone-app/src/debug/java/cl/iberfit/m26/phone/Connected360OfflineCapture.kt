package cl.iberfit.m26.phone

import java.security.MessageDigest
import java.security.SecureRandom
import java.util.UUID
import cl.iberfit.m26.wear.experience.WearPhoneCommandGate as Gate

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
        private var exclusive: WearPhoneReservationBinding? = null
        private var captureStarted = false
        /** Native authenticated host attaches the independently signed reservation
         * after legacy handoff, before launching any physical service. */
        @Synchronized fun bindExclusive(value:WearPhoneReservationBinding,sport:Gate.Sport):Boolean {
            if(retired||exclusive!=null||captureStarted||!active()||!value.matches(scope,workoutId,sport))return false
            exclusive=value;return true
        }
        @Synchronized fun readyExclusive(sport:Gate.Sport):Boolean =
            !captureStarted&&active()&&exclusive?.matches(scope,workoutId,sport)==true
        @Synchronized fun beginExclusive(sport:Gate.Sport):Boolean {
            if(!readyExclusive(sport))return false
            val admission=checkNotNull(exclusive)
            if(!admission.consume(scope,workoutId,sport)){retire();return false}
            captureStarted=true
            if(!captureActive()){retire();return false}
            return true
        }
        @Synchronized fun captureActive():Boolean = captureStarted&&active()
        @Synchronized fun active(): Boolean {
            val n=elapsedMs()
            if (retired || n < last || n < from || n >= until || !runCatching(localSessionCurrent).getOrDefault(false)) retired=true
            else last=n
            if(!retired&&captureStarted&&exclusive?.active()!=true)retired=true
            if(retired)exclusive?.retire()
            return !retired
        }
        @Synchronized fun retire() { retired=true;exclusive?.retire() }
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
    private val nativeStorage=WearNativeSpoolStorage(cl.iberfit.m26.wear.experience.WearPhoneCommandGate.Scope(grant.scope.ownerId,grant.scope.clientId,grant.scope.projectRef),grant.workoutId,cipher,storage) { grant.active() }
    private var last: Connected360AthleticQaCore.Record?=null
    private var committed: ByteArray?=null
    private var failed=false
    init { synchronized(Connected360OfflineCaptureDisk.lane) { check(grant.active() && storage.read()==null) } }
    internal fun usesGrant(value:Connected360OfflineCaptureAuthorization.Grant)=grant===value
    fun checkpoint(record: Connected360AthleticQaCore.Record, evidence: WearNativeSpoolStorage.Evidence? = null) = synchronized(Connected360OfflineCaptureDisk.lane) {
        check(!failed && grant.captureActive() && record.id==grant.workoutId)
        try {
            val disk=storage.read()
            check(if(committed==null) disk==null else disk?.contentEquals(committed!!)==true)
            if(record==last) { check(evidence==null && grant.active()); return@synchronized }
            check(last?.state != Connected360AthleticQaCore.State.FINISHED)
            val next=Connected360AthleticQaCodec.Journal(current=last).checkpoint(record)
            // Durable discovery must precede the first spool write. Failure
            // retires capture; a marker alone never claims a finished record.
            if (committed==null) { registerPending?.invoke(); check(grant.active()) }
            val envelope=nativeStorage.checkpoint(committed,next,evidence)
            committed=envelope;last=record
        } catch(e:Exception) { failed=true;grant.retire();throw e }
    }
}
