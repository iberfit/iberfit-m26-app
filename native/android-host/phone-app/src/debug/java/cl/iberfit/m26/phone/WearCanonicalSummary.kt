package cl.iberfit.m26.phone

import cl.iberfit.m26.wear.experience.WearFinalSummary as S
import cl.iberfit.m26.wear.experience.WearPhoneCommandGate as G
import cl.iberfit.m26.wear.experience.WearCheckpointEvidence as E

/** Fresh online lease; exact finalized native spool and terminal receipt.
 * Read only, no archival, no replay, no upload. */
internal class WearCanonicalSummary(private val binding:Connected360NativeAccountBinding,private val lease:Connected360NativeAccountBinding.Lease,
    private val keys:Connected360FreeActivityNativeCipher.Keys,private val authority:()->Boolean,
    private val storage:(String)->Connected360AthleticQaRepository.Storage){
    fun read(entry:G.Entry,stillCurrent:()->Boolean):S.Totals?=synchronized(Connected360OfflineCaptureDisk.lane){
        runCatching {
            val c=entry.command;val r=entry.receipt?:return@runCatching null
            fun live()=authority()&&binding.isCurrent(lease)&&stillCurrent()
            if(!live()||c.scope!=G.Scope(lease.ownerId,lease.clientId,lease.projectRef)||c.action!=G.Action.FINISH||r.outcome!=G.Outcome.APPLIED||!G.validTerminal(r,c,entry.peer)||c.expectedRevision==Long.MAX_VALUE||r.revision!=c.expectedRevision+1)return@runCatching null
            val disk=storage(Connected360OfflineCaptureDisk.namespace(lease,c.execution));val raw=disk.read()?:return@runCatching null
            if(!live())return@runCatching null
            val cipher=Connected360FreeActivityNativeCipher(lease.projectRef,lease.ownerId,lease.clientId,keys,c.execution){live()}
            val spool=WearNativeSpoolStorage(c.scope,c.execution,cipher,disk,::live)
            if(spool.proof(raw,entry.copy(receipt=null))!=E.Proof.PERSISTED_STOPPED)return@runCatching null
            val d=spool.decode(raw);val record=d.history.singleOrNull()?:return@runCatching null
            if(d.current!=null||record.id!=c.execution||record.sport.name!=c.sport.name||record.state!=Connected360AthleticQaCore.State.FINISHED||record.endedEpochMs==null||disk.read()?.contentEquals(raw)!=true||!live())return@runCatching null
            S.Totals(record.activeMs,record.meters.takeIf{record.fixes>=2},record.pulse.average?.takeIf{record.pulse.unknownCount==0},record.partial||record.fixes<2||record.pulse.unknownCount>0)
        }.getOrNull()
    }
}
