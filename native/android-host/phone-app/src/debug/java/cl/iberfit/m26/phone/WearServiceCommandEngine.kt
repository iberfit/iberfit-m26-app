package cl.iberfit.m26.phone

import cl.iberfit.m26.wear.experience.WearPhoneCommandGate as Gate

/** DEBUG only. A single authenticated service admission owns this adapter.
 * No capture grant, new service, second workout store or automatic START.
 * The host enqueues on the SAME serialized worker as notification/sensor events.
 * Journal terminal evidence is written only after the real coordinator returns
 * success (its controller verifies the encrypted checkpoint). A crash between
 * the two writes deliberately leaves UNKNOWN: no inference from phase alone.
 */
internal class WearServiceCommandEngine(
    private val scope: Gate.Scope, private val lease: String, private val peer: String,
    private val execution: String, private val sport: Gate.Sport,
    private val journal: Gate.Journal,
    private val coordinator: Connected360OfflineServiceOrchestrator,
    private val enqueue: (() -> Unit) -> Boolean,
    private val admissionCurrent: () -> Boolean,
    // Revision must be owned by the same serialized canonical host, including
    // phone notification actions. Never derive it from the incoming request.
    private val revision: () -> Long,
    private val recordTransition: (expected: Long, next: Gate.Phase) -> Long?,
    // Host reconciles its notification and shuts down terminal/failed services
    // even if the command receipt cannot be written. Runs on service worker.
    private val onWorkerResult: () -> Unit,
) : Gate.Engine {
    private fun scoped(c:Gate.Command,p:String)=c.scope==scope&&c.lease==lease&&p==peer&&c.execution==execution&&c.sport==sport
    private fun live()=runCatching(admissionCurrent).getOrDefault(false)
    override fun submit(command:Gate.Command,peer:String,stillCurrent:()->Boolean) {
        if(!scoped(command,peer)||!live()||command.action==Gate.Action.START)return
        // Submission success is NOT an execution receipt. A late worker must
        // recheck the original reservation and authority before mutation.
        enqueue { execute(command,peer,stillCurrent) }
    }
    private fun execute(c:Gate.Command,p:String,stillCurrent:()->Boolean) {
        var attempted=false
        try {
            val e=Gate.Entry(c,p)
            if(!live()||!stillCurrent()||journal.find(scope,c.operationId)!=e||revision()!=c.expectedRevision)return
            val before=coordinator.status()
            val target=when(c.action){
                Gate.Action.PAUSE->if(before==Connected360OfflineServiceOrchestrator.State.RUNNING)Gate.Phase.PAUSED else return
                Gate.Action.RESUME->if(before==Connected360OfflineServiceOrchestrator.State.PAUSED)Gate.Phase.RUNNING else return
                Gate.Action.FINISH->if(before in setOf(Connected360OfflineServiceOrchestrator.State.RUNNING,Connected360OfflineServiceOrchestrator.State.PAUSED))Gate.Phase.FINISHED else return
                Gate.Action.START->return
            }
            if(!live()||!stillCurrent()||revision()!=c.expectedRevision)return
            attempted=true
            val applied=coordinator.applyWear(e,journal){live()&&stillCurrent()&&revision()==c.expectedRevision}
            if(!applied)return
            val expected=Connected360OfflineServiceOrchestrator.State.valueOf(target.name)
            if(coordinator.status()!=expected)return
            // FINISH retires the capture grant by design. admissionCurrent must
            // be the independent account/peer authority, not grant.active().
            val next=recordTransition(c.expectedRevision,target)?:return
            if(c.expectedRevision==Long.MAX_VALUE||next!=c.expectedRevision+1||revision()!=next||!live())return
            val r=Gate.Receipt(c,p,Gate.Outcome.APPLIED,next,target,execution,sport)
            // Commit only this operation's evidence. No generic phase matching
            // after a crash; an absent receipt remains uncertain indefinitely.
            if(journal.settle(e,r))check(journal.find(scope,c.operationId)==e.copy(receipt=r))
        }catch(_:Exception){ /* uncertain, never replay */ }
        finally { if(attempted) onWorkerResult() }
    }
    override fun inspect(command:Gate.Command,peer:String):Gate.Receipt? {
        if(!scoped(command,peer)||!live())return null
        return journal.find(scope,command.operationId)?.takeIf { it.command==command&&it.peer==peer }?.receipt?.takeIf{live()}
    }
}
