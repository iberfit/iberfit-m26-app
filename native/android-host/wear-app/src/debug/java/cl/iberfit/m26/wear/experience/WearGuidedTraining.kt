package cl.iberfit.m26.wear.experience

import java.util.UUID

/** Presentation + command intent only. Existing phone session engine owns ordering,
 * prescription, persistent journal, authorization, feedback and actual mutations.
 * One instance per authenticated host lifetime; all calls serialized on main thread. */
class WearGuidedTraining {
    enum class Group { SERIES, BISERIE, TRISERIE, CIRCUITO, AMRAP, TABATA }
    enum class Phase { WORK, REST, PAUSED, FEEDBACK, FINISHED }
    enum class Action { RECORD, SKIP, CONTINUE_REST, PAUSE, RESUME, OPEN_FEEDBACK }
    enum class Profile { REPS, TIMED, OTHER }
    enum class LoadBasis { TOTAL, PER_HAND, PER_SIDE, PER_IMPLEMENT, BODYWEIGHT, ASSISTANCE }
    enum class Resolution { RECORDED, SKIPPED }
    enum class Outcome { APPLIED, REJECTED, UNKNOWN }
    data class Scope(val account: String, val client: String, val occurrence: String, val execution: String, val session: String, val sourceRevision: Long) {
        init { require(listOf(account,client,occurrence,execution,session).all(::id) && sourceRevision>=0) }
    }
    data class Coordinate(val block: String, val exercise: String, val setNumber: Int) {
        init { require(id(block)&&id(exercise)&&setNumber in 1..100) }
    }
    data class Step(val coordinate: Coordinate, val title: String, val group: Group, val totalSets: Int,
        val profile: Profile, val target: String?, val loadTarget: String?, val restSeconds: Int, val groupOrder: Int=0, val groupSize: Int=1) {
        init { require(title.isNotBlank()&&safe(title,100)&&totalSets in coordinate.setNumber..100&&restSeconds in 0..3600)
            require(target==null||safe(target,40)); require(loadTarget==null||safe(loadTarget,80))
            require(groupSize in 1..50&&groupOrder in 0 until groupSize)
            require(when(group){Group.SERIES->groupSize==1;Group.BISERIE->groupSize==2;Group.TRISERIE->groupSize==3;else->true}) }
    }
    data class Observed(val reps: Int?=null,val seconds: Int?=null,val loadKg: Double?=null,val loadBasis: LoadBasis?=null,val rpe: Double?=null,val rir: Int?=null) {
        fun validFor(profile: Profile): Boolean = when(profile) {
            Profile.REPS -> reps!=null&&reps in 1..10000&&seconds==null
            Profile.TIMED -> seconds!=null&&seconds in 1..86400&&reps==null
            Profile.OTHER -> false
        } && ((loadKg==null)==(loadBasis==null)) && (loadKg==null||loadKg.isFinite()&&loadKg in 0.0..10000.0) &&
            (loadBasis!=LoadBasis.BODYWEIGHT||loadKg==0.0) && (rpe!=null&&rpe.isFinite()&&rpe in 1.0..10.0) && (rir==null||rir in 0..10) && (profile!=Profile.TIMED||loadKg==null)
    }
    /** Rest projection is a bounded remaining duration measured at local monotonic receipt.
     * No remote wall clock or timer may autonomously advance a series. */
    data class Rest(val remainingMs: Long,val receivedElapsedMs: Long) { init { require(remainingMs in 0..3600000&&receivedElapsedMs>=0) } }
    data class Snapshot(val scope: Scope,val revision: Long,val occurrenceRevision: Long,val executionRevision: Long,
        val phase: Phase,val step: Step?,val next: Step?,val rest: Rest?,val authorized: Boolean,val connected: Boolean,
        val capabilities: Set<Action>,val resolved: Map<Coordinate,Resolution> = emptyMap(),val receivedElapsedMs: Long) {
        init { require(revision>=0&&occurrenceRevision>=0&&executionRevision>=1&&receivedElapsedMs>=0)
            require(resolved.size<=50000)
            require((phase==Phase.REST)==(rest!=null)); require(rest==null||rest.receivedElapsedMs==receivedElapsedMs)
            require(phase!=Phase.WORK||step!=null); require(phase!=Phase.WORK||step?.coordinate !in resolved)
            require(phase !in setOf(Phase.FINISHED,Phase.FEEDBACK)||step==null&&next==null)
            require(next==null||next.coordinate!=step?.coordinate) }
    }
    data class Request(val operationId: String,val scope: Scope,val revision: Long,val occurrenceRevision: Long,val executionRevision: Long,
        val action: Action,val coordinate: Coordinate?,val observed: Observed?,val reason: String?=null)
    data class Receipt(val operationId: String,val scope: Scope,val outcome: Outcome)
    data class Frame(val phase: Phase?,val step: Step?,val next: Step?,val remainingSeconds: Long?,val actions: Set<Action>,val token: Long,val pending: Boolean,val notice: String?)
    private var snapshot: Snapshot?=null
    private var scope: Scope?=null
    private var pending: Request?=null
    private var token=0L
    private var notice: String?=null
    private var highestRevision=-1L
    private var highestExecutionRevision=-1L
    private var highestOccurrenceRevision=-1L
    private var latestReceipt=-1L
    // Session/authority change invalidates all previous screen callbacks and requests.
    fun bind(expected: Scope?) { if(scope!=expected){scope=expected;snapshot=null;pending=null;notice=null;highestRevision=-1;highestExecutionRevision=-1;highestOccurrenceRevision=-1;latestReceipt=-1;token++} }
    fun update(value: Snapshot,now: Long): Boolean {
        if(scope!=value.scope||now<0||value.receivedElapsedMs>now||value.revision<=highestRevision)return false
        if(value.executionRevision<highestExecutionRevision||value.occurrenceRevision<highestOccurrenceRevision||value.receivedElapsedMs<latestReceipt)return false
        // A revoked snapshot carries no viewable private data; don't retain the older snapshot.
        highestRevision=value.revision
        highestExecutionRevision=value.executionRevision;highestOccurrenceRevision=value.occurrenceRevision;latestReceipt=value.receivedElapsedMs
        snapshot=if(value.authorized)value.copy(capabilities=value.capabilities.toSet(),resolved=value.resolved.toMap()) else null
        token++;return true
    }
    fun frame(now: Long): Frame {
        val s=snapshot?:return Frame(null,null,null,null,emptySet(),token,pending!=null,notice)
        val fresh=now>=s.receivedElapsedMs&&now-s.receivedElapsedMs<=15000
        val actions=if(!fresh||!s.connected||pending!=null)emptySet() else when(s.phase){
            Phase.WORK -> setOf(Action.RECORD,Action.SKIP,Action.PAUSE).filterTo(mutableSetOf()){it!=Action.RECORD||s.step?.profile!=Profile.OTHER}
            Phase.REST -> setOf(Action.CONTINUE_REST,Action.PAUSE)
            Phase.PAUSED -> setOf(Action.RESUME)
            Phase.FEEDBACK -> setOf(Action.OPEN_FEEDBACK)
            Phase.FINISHED -> emptySet()
        }.intersect(s.capabilities)
        val rest=s.rest?.takeIf{fresh}?.let{((it.remainingMs-(now-it.receivedElapsedMs)).coerceAtLeast(0)+999)/1000}
        return Frame(s.phase,s.step,s.next,rest,actions,token,pending!=null,if(!fresh)"Actualiza desde el teléfono" else notice)
    }
    /** OPEN_FEEDBACK is a navigation intent only. No completion or feedback fabricated. */
    fun request(action: Action,renderedToken: Long,now: Long,observed: Observed?=null,confirmed: Boolean=false,reason: String?=null): Request? {
        val s=snapshot?:return null
        if(renderedToken!=token||action !in frame(now).actions)return null
        if(action==Action.RECORD){if(observed?.validFor(s.step?.profile?:Profile.OTHER)!=true)return null}
        else if(observed!=null)return null
        if(action==Action.SKIP){if(!confirmed||reason.isNullOrBlank()||!safe(reason,500))return null}
        else if(reason!=null)return null
        val cmd=Request(UUID.randomUUID().toString(),s.scope,s.revision,s.occurrenceRevision,s.executionRevision,action,s.step?.coordinate,observed,reason?.trim())
        pending=cmd;notice=null;token++;return cmd
    }
    /** Only a verified, terminal receipt + refreshed authority can release pending.
     * Unknown outcomes must be reconciled by the existing durable command journal. */
    fun acknowledge(receipt: Receipt): Boolean {
        val p=pending?:return false;val s=snapshot?:return false
        if(receipt.operationId!=p.operationId||receipt.scope!=p.scope||s.scope!=p.scope||receipt.outcome==Outcome.UNKNOWN||s.revision<=p.revision)return false
        if(receipt.outcome==Outcome.APPLIED){
            val effect=when(p.action){
                Action.RECORD -> s.resolved[p.coordinate]==Resolution.RECORDED&&s.executionRevision>p.executionRevision
                Action.SKIP -> s.resolved[p.coordinate]==Resolution.SKIPPED&&s.executionRevision>p.executionRevision
                Action.CONTINUE_REST -> s.phase!=Phase.REST
                Action.PAUSE -> s.phase==Phase.PAUSED&&s.executionRevision>p.executionRevision
                Action.RESUME -> s.phase in setOf(Phase.WORK,Phase.REST)&&s.executionRevision>p.executionRevision
                Action.OPEN_FEEDBACK -> s.phase in setOf(Phase.FEEDBACK,Phase.FINISHED)
            };if(!effect)return false
        }
        pending=null;notice=if(receipt.outcome==Outcome.REJECTED)"Acción rechazada. Revisa el entrenamiento en el teléfono." else null;token++;return true
    }
    companion object {
        private val identifier=Regex("[A-Za-z0-9][A-Za-z0-9._:-]{0,199}")
        private fun id(s:String)=identifier.matches(s)
        private fun safe(s:String,max:Int)=s.length<=max&&s.none(Char::isISOControl)
    }
}
