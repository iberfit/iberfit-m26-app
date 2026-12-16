package cl.iberfit.m26.phone
/** Adapter around tested journal. Never reads or migrates athletic-qa-v1.enc.
 * A process-wide disk lane serializes read/modify/write across adapters and
 * renewed leases. Call only from a background I/O worker. No cross-process
 * guarantee: the future service must remain the sole process owning this store. */
internal class Connected360AccountAthleticJournal(
    private val binding:Connected360NativeAccountBinding,
    private val lease:Connected360NativeAccountBinding.Lease,
    keys:Connected360FreeActivityNativeCipher.Keys,
    storageForNamespace:(String)->Connected360AthleticQaRepository.Storage,
    private val authority:()->Boolean,
){
    constructor(binding:Connected360NativeAccountBinding,lease:Connected360NativeAccountBinding.Lease,keys:Connected360FreeActivityNativeCipher.Keys,storageForNamespace:(String)->Connected360AthleticQaRepository.Storage):this(binding,lease,keys,storageForNamespace,{true})
    private companion object { val diskLane = Any() }
    private val repo:Connected360AthleticQaRepository
    init {
        guard()
        val cipher=binding.cipher(lease,keys,authority)
        repo=Connected360AthleticQaRepository(storageForNamespace(lease.namespace),cipher)
        guard()
    }
    private fun guard(){check(binding.isCurrent(lease) && runCatching(authority).getOrDefault(false)){"CL360_BINDING_RETIRED"}}
    fun read():Connected360AthleticQaCodec.Journal = synchronized(diskLane) {guard();val result=repo.read();guard();result}
    // A pending write may complete only to the old owner's encrypted file;
    // never acknowledge or return plaintext after retirement. A replacement
    // lease cannot begin a disk operation until that write has settled.
    fun checkpoint(record:Connected360AthleticQaCore.Record):Connected360AthleticQaCodec.Journal = synchronized(diskLane) {guard();val result=repo.checkpoint(record,allowExactArchiveRetry=true);guard();result}
    /** Serialize inspection, exact archive retry and durable readback together. */
    fun reconcileFinished(record:Connected360AthleticQaCore.Record):Boolean = synchronized(diskLane) {
        guard(); require(record.state==Connected360AthleticQaCore.State.FINISHED)
        val previous=repo.read().history.firstOrNull { it.id==record.id }
        guard(); check(previous==null || previous==record) { "CL360_OFFLINE_RECOVERY_CONFLICT" }
        repo.checkpoint(record,allowExactArchiveRetry=true)
        guard(); check(repo.read().history.singleOrNull { it.id==record.id }==record) { "CL360_OFFLINE_RECOVERY_UNCONFIRMED" }
        guard(); previous==null
    }
}
