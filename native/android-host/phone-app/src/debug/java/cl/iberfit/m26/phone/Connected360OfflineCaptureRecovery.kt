package cl.iberfit.m26.phone

/** DEBUG-only recovery of one known workout into the account journal. Requires a
 * fresh verified online proof and a trusted native lifecycle authority. A new
 * session for the same owner/client may recover retained ciphertext. Does not
 * enumerate files, resume sensors, expose plaintext, upload or delete anything.
 * Call on the sole process's serialized disk worker, never the UI thread. */
internal class Connected360OfflineCaptureRecovery(
    private val binding: Connected360NativeAccountBinding,
    private val lease: Connected360NativeAccountBinding.Lease,
    private val keys: Connected360FreeActivityNativeCipher.Keys,
    private val authority: () -> Boolean,
    private val offlineStorage: (String) -> Connected360AthleticQaRepository.Storage,
    private val accountStorage: (String) -> Connected360AthleticQaRepository.Storage,
) {
    enum class Result { MISSING, INCOMPLETE_RETAINED, ARCHIVED_RETAINED, ALREADY_ARCHIVED_RETAINED }
    private var retired = false
    private fun current(): Boolean {
        if (retired) return false
        if (!runCatching(authority).getOrDefault(false) || !binding.isCurrent(lease)) retired = true
        return !retired
    }
    private fun guard() { check(current()) { "CL360_OFFLINE_RECOVERY_RETIRED" } }
    /** Historical operation receipt, NOT current service/sensor state. Trusted phone-only,
     * under fresh verified identity and serialized disk lane; never called from Wear wire. */
    internal fun inspectWearTransition(entry:cl.iberfit.m26.wear.experience.WearPhoneCommandGate.Entry,
        stillCurrent:()->Boolean):cl.iberfit.m26.wear.experience.WearPhoneCommandGate.Receipt? = synchronized(Connected360OfflineCaptureDisk.lane) {
        val c=entry.command
        val scope=cl.iberfit.m26.wear.experience.WearPhoneCommandGate.Scope(lease.ownerId,lease.clientId,lease.projectRef)
        fun live()=current() && runCatching(stillCurrent).getOrDefault(false)
        if(!live() || entry.receipt!=null || c.scope!=scope || c.expectedRevision==Long.MAX_VALUE)return@synchronized null
        val phase=when(c.action){
            cl.iberfit.m26.wear.experience.WearPhoneCommandGate.Action.PAUSE->cl.iberfit.m26.wear.experience.WearPhoneCommandGate.Phase.PAUSED
            cl.iberfit.m26.wear.experience.WearPhoneCommandGate.Action.FINISH->cl.iberfit.m26.wear.experience.WearPhoneCommandGate.Phase.FINISHED
            else->return@synchronized null // RESUME persistence cannot prove sensors started
        }
        val source=offlineStorage(Connected360OfflineCaptureDisk.namespace(lease,c.execution))
        val raw=source.read()?:return@synchronized null
        if(!live())return@synchronized null
        val cipher=Connected360FreeActivityNativeCipher(lease.projectRef,lease.ownerId,lease.clientId,keys,c.execution){live()}
        val proof=WearNativeSpoolStorage(scope,c.execution,cipher,source){live()}.proof(raw,entry)
        if(proof!=cl.iberfit.m26.wear.experience.WearCheckpointEvidence.Proof.PERSISTED_STOPPED || !live())return@synchronized null
        cl.iberfit.m26.wear.experience.WearPhoneCommandGate.Receipt(c,entry.peer,
            cl.iberfit.m26.wear.experience.WearPhoneCommandGate.Outcome.APPLIED,c.expectedRevision+1,phase,c.execution,c.sport)
    }
    fun recover(workoutId: String): Result = recoverInternal(workoutId,null)
    /** Opt-in archive path; preserves the old journal and source unchanged. */
    fun recoverToArchive(workoutId: String, archiveStorage: (String) -> Connected360AthleticQaRepository.Storage): Result =
        recoverInternal(workoutId) { record -> Connected360FinishedActivityArchive(binding,lease,keys,{ current() },archiveStorage).put(record) }
    /** New opt-in indexed path; registration is durable before the record. */
    fun recoverToIndexedArchive(workoutId: String, archiveStorage: (String) -> Connected360AthleticQaRepository.Storage,
                                catalog: Connected360IndexedActivityArchive.Catalog): Result =
        recoverInternal(workoutId) { record -> Connected360IndexedActivityArchive(binding,lease,keys,{ current() },archiveStorage,catalog).put(record) }
    private fun recoverInternal(workoutId: String, archivePut: ((Connected360AthleticQaCore.Record) -> Boolean)?): Result = synchronized(Connected360OfflineCaptureDisk.lane) {
        guard()
        val namespace = Connected360OfflineCaptureDisk.namespace(lease, workoutId)
        val source = offlineStorage(namespace)
        val raw = source.read()
        guard()
        if (raw == null) return@synchronized Result.MISSING
        require(raw.size in 29..WearNativeSpoolStorage.MAX_ENVELOPE)
        val cipher = Connected360FreeActivityNativeCipher(lease.projectRef, lease.ownerId,
            lease.clientId, keys, workoutId) { current() }
        val scope = cl.iberfit.m26.wear.experience.WearPhoneCommandGate.Scope(lease.ownerId,lease.clientId,lease.projectRef)
        val decoded = WearNativeSpoolStorage(scope,workoutId,cipher,source) { current() }.decode(raw)
        guard()
        // The spool is strictly single-workout. An interrupted/nonfinal record
        // needs an explicit recovery flow, not synthetic completion or time.
        val record = decoded.current ?: decoded.history.single()
        require(record.id == workoutId && (if (decoded.current != null) decoded.history.isEmpty() else decoded.history.size == 1))
        if (record.state != Connected360AthleticQaCore.State.FINISHED) return@synchronized Result.INCOMPLETE_RETAINED
        val journal = Connected360AccountAthleticJournal(binding, lease, keys, accountStorage) { current() }
        guard()
        check(source.read()?.contentEquals(raw) == true) { "CL360_OFFLINE_RECOVERY_SOURCE_CHANGED" }
        val inserted = if (archivePut == null) journal.reconcileFinished(record) else {
            val previous = journal.read()
            check(previous.current?.id != record.id) { "CL360_OFFLINE_RECOVERY_ACTIVE_CONFLICT" }
            check(previous.history.none { it.id == record.id && it != record }) { "CL360_OFFLINE_RECOVERY_CONFLICT" }
            guard()
            archivePut(record)
        }
        guard()
        // Retain original bytes even after successful local archival: there is
        // no authenticated remote acknowledgement or cleanup policy yet.
        if (inserted) Result.ARCHIVED_RETAINED else Result.ALREADY_ARCHIVED_RETAINED
    }
}
