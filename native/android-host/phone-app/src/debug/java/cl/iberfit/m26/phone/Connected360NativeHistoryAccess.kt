package cl.iberfit.m26.phone

/** One lease-bound history lane for the future native worker. No network or
 * cleanup. Retirement is irreversible; a fresh signed lease creates a new
 * instance. All results are fenced before returning to the caller. */
internal class Connected360NativeHistoryAccess(
    private val binding:Connected360NativeAccountBinding,
    private val lease:Connected360NativeAccountBinding.Lease,
    private val keys:Connected360FreeActivityNativeCipher.Keys,
    private val authority:()->Boolean,
    private val accountStorage:(String)->Connected360AthleticQaRepository.Storage,
    private val offlineStorage:(String)->Connected360AthleticQaRepository.Storage,
    private val archiveStorage:(String)->Connected360AthleticQaRepository.Storage,
    private val catalog:Connected360IndexedActivityArchive.Catalog,
) {
    private val retired=java.util.concurrent.atomic.AtomicBoolean(false)
    private fun current():Boolean {
        if(!retired.get() && (!binding.isCurrent(lease) || !runCatching(authority).getOrDefault(false))) retired.set(true)
        return !retired.get()
    }
    fun retire(){retired.set(true)}
    private fun guard()=check(current()){ "CL360_HISTORY_ACCESS_RETIRED" }
    init {guard()}
    private fun index()=Connected360IndexedActivityArchive(binding,lease,keys,{current()},archiveStorage,catalog)
    @Synchronized fun importLegacy(after:String?=null,limit:Int=10):String? {
        guard();val result=index().importLegacyPage(accountStorage,after,limit);guard();return result
    }
    @Synchronized fun recoverOffline(workoutId:String):Connected360OfflineCaptureRecovery.Result {
        guard();val result=Connected360OfflineCaptureRecovery(binding,lease,keys,{current()},offlineStorage,accountStorage)
            .recoverToIndexedArchive(workoutId,archiveStorage,catalog);guard();return result
    }
    @Synchronized fun exportPage(after:String?=null,limit:Int=10):String {
        guard();val result=Connected360NativeActivityExport(binding,lease,keys,{current()},archiveStorage,catalog).page(after,limit)
        guard();return result
    }
    /** Explicitly armed history read also reconciles its bounded pending page.
     * Missing/unfinished spools remain pending; no source is deleted. */
    @Synchronized fun recoverAndExportPage(after:String?=null,limit:Int=10):String {
        guard();val result=Connected360NativeActivityExport(binding,lease,keys,{current()},archiveStorage,catalog).page(after,limit) { id ->
            when(recoverOffline(id)) {
                Connected360OfflineCaptureRecovery.Result.ARCHIVED_RETAINED,
                Connected360OfflineCaptureRecovery.Result.ALREADY_ARCHIVED_RETAINED -> true
                else -> false
            }
        };guard();return result
    }

}
