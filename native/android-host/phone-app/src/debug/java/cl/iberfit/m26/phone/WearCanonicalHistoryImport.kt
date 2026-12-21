package cl.iberfit.m26.phone

import cl.iberfit.m26.wear.experience.WearAutonomousTransfer
import cl.iberfit.m26.wear.experience.WearExclusiveCapture

/** Phone-side candidate: optional projection into the ORIGINAL indexed native
 * archive, not a second history and not a substitute for server import.
 * Call only with independently verified server receipt and fresh online lease. */
internal class WearCanonicalHistoryImport(private val binding:Connected360NativeAccountBinding,
    private val lease:Connected360NativeAccountBinding.Lease,private val keys:Connected360FreeActivityNativeCipher.Keys,
    private val authority:()->Boolean,private val accountStorage:(String)->Connected360AthleticQaRepository.Storage,
    private val archiveStorage:(String)->Connected360AthleticQaRepository.Storage,private val catalog:Connected360IndexedActivityArchive.Catalog) {
    private fun current()=authority()&&binding.isCurrent(lease)
    fun project(receipt:WearAutonomousTransfer.Receipt):Boolean=synchronized(Connected360OfflineCaptureDisk.lane){
        check(current());val p=receipt.payload;val r=WearAutonomousTransfer.request(p.grant);val record=p.recordValue()
        require(r.scope.project==lease.projectRef&&r.scope.account==lease.ownerId&&r.scope.client==lease.clientId&&r.side==WearExclusiveCapture.Side.WATCH&&r.activity==record.id)
        val previous=Connected360AccountAthleticJournal(binding,lease,keys,accountStorage){current()}.read()
        check(previous.current?.id!=record.id&&previous.history.none{it.id==record.id&&it!=record}){"WX_IMPORT_LOCAL_CONFLICT"}
        check(current());val inserted=Connected360IndexedActivityArchive(binding,lease,keys,{current()},archiveStorage,catalog).put(record)
        check(current());inserted
    }
}
