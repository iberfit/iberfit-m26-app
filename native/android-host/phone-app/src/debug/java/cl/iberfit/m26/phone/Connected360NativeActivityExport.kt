package cl.iberfit.m26.phone

/** Local DEBUG projection only; not a registered bridge or an attestation.
 * Scope comes from the current signed lease, never from a request body.
 * Archive and outer authority must belong to the same lease. */
internal class Connected360NativeActivityExport(
    private val binding: Connected360NativeAccountBinding,
    private val lease: Connected360NativeAccountBinding.Lease,
    keys: Connected360FreeActivityNativeCipher.Keys,
    private val authority: () -> Boolean,
    archiveStorage: (String) -> Connected360AthleticQaRepository.Storage,
    catalog: Connected360IndexedActivityArchive.Catalog,
) {
    private var retired=false
    private fun current():Boolean {
        if(!retired && (!binding.isCurrent(lease)||!runCatching(authority).getOrDefault(false)))retired=true
        return !retired
    }
    private fun guard()=check(current()){ "CL360_NATIVE_EXPORT_RETIRED" }
    private val archive=Connected360IndexedActivityArchive(binding,lease,keys,{current()},archiveStorage,catalog)
    @Synchronized fun page(after:String?=null,limit:Int=10,recoverPending:((String)->Boolean)?=null):String {
        guard(); var page=archive.discover(after,limit);guard()
        if(recoverPending!=null) {
            var changed=false
            // No catalog lock is held across recovery; spool -> catalog is
            // the only nested lock order. Bound work by the requested page.
            for(entry in page.entries) if(entry.record==null) {
                guard();if(recoverPending(entry.id)) changed=true;guard()
            }
            if(changed) { page=archive.discover(after,limit);guard() }
        }
        val rows=page.entries.joinToString(","){entry->
            val r=entry.record
            check(r==null||r.id==entry.id)
            """{"activityId":"${entry.id}","record":${if(r==null)"null" else record(r)}}"""
        }
        val next=page.next?.let{"\"$it\""}?:"null"
        val json="""{"schema":"iberfit.native-activity-page.v1","projectRef":"${lease.projectRef}","ownerId":"${lease.ownerId}","clientId":"${lease.clientId}","entries":[$rows],"next":$next}"""
        guard();return json
    }
    companion object {
        internal fun record(r:Connected360AthleticQaCore.Record):String {
            require(r.state==Connected360AthleticQaCore.State.FINISHED)
            val h=r.pulse
            return """{"sport":"${r.sport.name.lowercase(java.util.Locale.ROOT)}","startedAt":${r.startedEpochMs},"endedAt":${r.endedEpochMs},"activeMs":${r.activeMs},"meters":${r.meters},"fixes":${r.fixes},"partial":${r.partial},"pulse":{"count":${h.count},"sum":${h.sum},"min":${h.min},"max":${h.max},"bleCount":${h.bleCount},"wearCount":${h.wearCount}}}"""
        }
    }
}
