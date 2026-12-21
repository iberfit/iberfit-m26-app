package cl.iberfit.m26.wear.experience

import java.util.UUID

/** Phone-side boundary for future authenticated watch-originated commands.
 * Not a transport, identity provider, storage implementation or sensor ACK.
 * Journal reserve must be atomic across instances and process restarts, keyed
 * by account (NOT lease); terminal records must remain available for dedup.
 * Engine must check current authority and operation identity at its own write
 * boundary, using its existing canonical persistence/reconciliation contract.
 * All calls are intended for the phone's serialized worker, not the UI thread. */
class WearPhoneCommandGate(private val authority: () -> Authority?, private val journal: Journal,
    private val engine: Engine, private val clock: () -> Long) {
    enum class Action { START, PAUSE, RESUME, FINISH }
    enum class Phase { IDLE, RUNNING, PAUSED, FINISHED }
    enum class Sport { WALKING, RUNNING, CYCLING }
    enum class Outcome { APPLIED, REJECTED, UNKNOWN, BLOCKED }
    data class Scope(val account: String, val client: String, val project: String) {
        init { require(uuid(account)&&uuid(client)&&Regex("[a-z0-9]{20}").matches(project)) }
    }
    data class Authority(val scope: Scope, val lease: String, val peer: String, val revision: Long,
        val phase: Phase, val execution: String?, val sport: Sport?, val allowed: Set<Action>, val observedAt: Long) {
        init { require(safe(lease)&&safe(peer)&&revision>=0&&observedAt>=0)
            require(if(phase==Phase.IDLE) execution==null&&sport==null else uuid(execution)&&sport!=null) }
    }
    data class Command(val operationId: String, val scope: Scope, val lease: String, val expectedRevision: Long,
        val action: Action, val execution: String, val sport: Sport) {
        init { require(uuid(operationId)&&uuid(execution)&&safe(lease)&&expectedRevision>=0&&operationId!=execution) }
    }
    data class Entry(val command: Command, val peer: String, val receipt: Receipt?=null)
    /** A terminal receipt must come from the canonical engine's readback of
     * durable operation-specific evidence, never a Wear Data Layer ACK. */
    data class Receipt(val command: Command, val peer: String, val outcome: Outcome, val revision: Long,
        val phase: Phase, val execution: String?, val sport: Sport?)
    enum class Reservation { RESERVED, EXISTS, BUSY }
    interface Journal {
        fun find(scope: Scope, operationId: String): Entry?
        /** CAS: at most one unresolved operation per scope; never overwrite. */
        fun reserve(entry: Entry): Reservation
        /** CAS from exact unresolved entry; persist terminal receipt atomically. */
        fun settle(entry: Entry, receipt: Receipt): Boolean
    }
    interface RecoveryJournal: Journal { fun pending(scope: Scope): Entry? }
    interface Engine {
        /** Only called after durable reservation and authority recheck. Must use
         * canonical operation ID and revalidate authority at mutation boundary. */
        fun submit(command: Command, peer: String, stillCurrent: () -> Boolean)
        /** Read-only reconciliation; null = uncertain. No replay of mutation. */
        fun inspect(command: Command, peer: String): Receipt?
    }
    private fun current(): Authority? = try {
        val a=authority(); val now=clock()
        a?.takeIf { now>=it.observedAt && now-it.observedAt<=MAX_AGE_MS }
    } catch (_:Exception) { null }
    private fun matches(a: Authority?, c: Command, peer: String): Boolean =
        a!=null&&a.scope==c.scope&&a.lease==c.lease&&a.peer==peer
    private fun admissible(a: Authority?, c: Command, peer: String): Boolean {
        if(!matches(a,c,peer)||a==null||a.revision!=c.expectedRevision||c.action !in a.allowed)return false
        return when(c.action) {
            Action.START -> a.phase==Phase.IDLE&&a.execution==null
            Action.PAUSE -> a.phase==Phase.RUNNING&&a.execution==c.execution&&a.sport==c.sport
            Action.RESUME -> a.phase==Phase.PAUSED&&a.execution==c.execution&&a.sport==c.sport
            Action.FINISH -> a.phase in setOf(Phase.RUNNING,Phase.PAUSED)&&a.execution==c.execution&&a.sport==c.sport
        }
    }
    /** The peer argument MUST be taken from verified transport metadata, not JSON. */
    @Synchronized fun submit(c: Command, peer: String): Outcome {
        if(!matches(current(),c,peer))return Outcome.BLOCKED
        return try {
            val existing=journal.find(c.scope,c.operationId)
            if(existing!=null)return reconcile(c,peer)
            if(!admissible(current(),c,peer))return Outcome.BLOCKED
            val entry=Entry(c,peer)
            when(journal.reserve(entry)) {
                Reservation.BUSY -> return Outcome.BLOCKED
                Reservation.EXISTS -> return reconcile(c,peer)
                Reservation.RESERVED -> Unit
            }
            // Even a broken storage adapter must not allow execution without readback.
            if(journal.find(c.scope,c.operationId)!=entry||!admissible(current(),c,peer))return Outcome.UNKNOWN
            engine.submit(c,peer){admissible(current(),c,peer)}
            // Once dispatched, loss of authority is not proof of rejection.
            reconcile(c,peer).let { if(it==Outcome.BLOCKED)Outcome.UNKNOWN else it }
        }catch(_:Exception){Outcome.UNKNOWN}
    }
    @Synchronized fun reconcile(c: Command, peer: String): Outcome {
        if(!matches(current(),c,peer))return Outcome.BLOCKED
        return try {
            val entry=journal.find(c.scope,c.operationId)?:return Outcome.BLOCKED
            if(entry.command!=c||entry.peer!=peer)return Outcome.BLOCKED
            val r=entry.receipt?:engine.inspect(c,peer)?:return Outcome.UNKNOWN
            if(!validTerminal(r,c,peer)||!matches(current(),c,peer))return Outcome.UNKNOWN
            if(entry.receipt==null&&!journal.settle(entry,r)&&journal.find(c.scope,c.operationId)!=entry.copy(receipt=r))return Outcome.UNKNOWN
            if(journal.find(c.scope,c.operationId)!=entry.copy(receipt=r)||!matches(current(),c,peer))return Outcome.UNKNOWN
            r.outcome
        }catch(_:Exception){Outcome.UNKNOWN}
    }
    /** Trusted phone-only recovery, never expose as a watch message handler.
     * Inspector must authorize the current lease independently and read the old
     * operation by exact ID; it must not submit or acquire a new capture grant. */
    @Synchronized fun recoverPendingOnPhone(scope: Scope,
        inspect: (Entry, Authority, () -> Boolean) -> Receipt?): Outcome {
        val fresh=current()?.takeIf{it.scope==scope}?:return Outcome.BLOCKED
        fun live():Boolean = current()?.let{it.scope==scope&&it.lease==fresh.lease&&it.peer==fresh.peer}==true
        val store=journal as? RecoveryJournal ?:return Outcome.BLOCKED
        return try {
            val entry=store.pending(scope)?:return Outcome.BLOCKED
            if(!live())return Outcome.BLOCKED
            val r=inspect(entry,fresh,::live)?:return Outcome.UNKNOWN
            if(!live()||!validTerminal(r,entry.command,entry.peer))return Outcome.UNKNOWN
            if(!store.settle(entry,r)||store.find(scope,entry.command.operationId)!=entry.copy(receipt=r)||!live())return Outcome.UNKNOWN
            r.outcome
        }catch(_:Exception){Outcome.UNKNOWN}
    }
    companion object {
    internal fun validTerminal(r: Receipt, c: Command, peer: String): Boolean {
        if(r.command!=c||r.peer!=peer||r.revision<c.expectedRevision)return false
        val shape=if(r.phase==Phase.IDLE)r.execution==null&&r.sport==null else uuid(r.execution)&&r.sport!=null
        if(!shape)return false
        return when(r.outcome) {
            Outcome.REJECTED -> true // exact canonical terminal rejection, not a timeout
            Outcome.APPLIED -> r.revision>c.expectedRevision&&r.execution==c.execution&&r.sport==c.sport&&r.phase==when(c.action){
                Action.START,Action.RESUME->Phase.RUNNING;Action.PAUSE->Phase.PAUSED;Action.FINISH->Phase.FINISHED }
            else -> false
        }
    }

        const val MAX_AGE_MS=30_000L
        private fun uuid(v:String?):Boolean = v!=null&&runCatching{UUID.fromString(v).toString()==v}.getOrDefault(false)
        private fun safe(v:String):Boolean=v.isNotBlank()&&v.length<=200&&v.none(Char::isISOControl)
    }
}
