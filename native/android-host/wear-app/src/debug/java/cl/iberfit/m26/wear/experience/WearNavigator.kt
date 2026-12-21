package cl.iberfit.m26.wear.experience

import cl.iberfit.m26.wear.experience.WearExperience.Action
import cl.iberfit.m26.wear.experience.WearExperience.Screen
import cl.iberfit.m26.wear.experience.WearExperience.Snapshot
import cl.iberfit.m26.wear.experience.WearExperience.Phase
import cl.iberfit.m26.wear.experience.WearExperience.Sport
import cl.iberfit.m26.wear.experience.WearExperience.View

/** Pure presentation controller. One instance per trusted host lifetime. Main thread only.
 * The host owns authorization, execution identity, persistence and command acknowledgements. */
class WearNavigator {
    enum class HistoryState { UNAVAILABLE, LOADING, EMPTY, READY, ERROR }
    data class HistoryItem(val sport: Sport, val title: String, val detail: String)
    data class Input(val revision: Long, val scope: String?, val execution: String?, val snapshot: Snapshot,
        val historyState: HistoryState = HistoryState.UNAVAILABLE, val history: List<HistoryItem> = emptyList(),
        val athletic: WearProjectionBridge.Evidence? = null, val commandRevision:Long? = null) {
        init {
            require(commandRevision==null||commandRevision>=0)
            require(revision >= 0 && (scope == null || scope.isNotBlank()) && (execution == null || execution.isNotBlank()))
            require(history.size <= 32 && (historyState == HistoryState.READY) == history.isNotEmpty())
            require(history.all { it.title.isNotBlank() && it.title.length <= 64 && it.detail.length <= 100 &&
                it.title.none(Char::isISOControl) && it.detail.none(Char::isISOControl) })
        }
    }
    data class Request(val id: Long, val action: Action, val sport: Sport?, val scope: String?, val execution: String?, val commandRevision:Long? = null)
    data class Frame(val view: View, val selected: Sport?, val historyState: HistoryState, val history: List<HistoryItem>,
        val token: Long, val commandPending: Boolean, val notice: String?, val athletic: WearAthleticMetrics.Page? = null, val recovery:Boolean = false)
    data class Result(val accepted: Boolean, val request: Request? = null)
    private var input = Input(0,null,null,Snapshot())
    private var requested = Screen.HOME
    private var selection: Sport? = null
    private var pending: Request? = null
    private var pendingRevision = 0L
    private var sequence = 0L
    private var token = 0L
    private var notice: String? = null
    private var initialized = false
    private fun invalidate() { token++ }
    /** Authority retirement clears private data and pending UI state. The durable
     * host journal, not this reset, owns unresolved commands. Preserve sequence
     * and invalidate tokens to reject callbacks from the previous lease. */
    fun invalidateCallbacks() { invalidate() }
    fun resetAuthority() {
        input=Input(0,null,null,Snapshot()); requested=Screen.HOME; selection=null
        pending=null; pendingRevision=0; notice=null; initialized=false; invalidate()
    }
    fun update(next: Input): Boolean {
        if (initialized && next.revision <= input.revision) return false
        val old = input
        initialized = true
        val scopeChanged = next.scope != old.scope
        val executionChanged = next.execution != old.execution
        // Reject unscoped active/finished records, preventing leaked metrics or fabricated authority.
        if (scopeChanged) { selection=null; pending=null; requested=Screen.HOME; notice=null }
        if (executionChanged && !scopeChanged) { if (next.execution != null && next.snapshot.phase != Phase.IDLE) requested=Screen.WORKOUT; notice=null }
        val scoped = if(next.scope == null) next.copy(snapshot=Snapshot(link=next.snapshot.link),historyState=HistoryState.UNAVAILABLE,history=emptyList(),athletic=null)
            else if(next.snapshot.phase != Phase.IDLE && next.execution == null) next.copy(snapshot=Snapshot(link=next.snapshot.link,permissionsReady=next.snapshot.permissionsReady),historyState=HistoryState.UNAVAILABLE,history=emptyList(),athletic=null)
            else next.copy(history=next.history.toList(),athletic=next.athletic?.let { it.copy(supported=it.supported.toSet()) })
        input=scoped
        if(scopeChanged || executionChanged || old.commandRevision!=scoped.commandRevision || old.snapshot.copy(activeMs=null,meters=null,pulse=null) != scoped.snapshot.copy(activeMs=null,meters=null,pulse=null) || old.historyState != scoped.historyState || old.history != scoped.history) invalidate()
        return true
    }
    fun frame(now: Long): Frame {
        val s=input.snapshot
        val effective=s.copy(sport=if(s.phase==Phase.IDLE) selection else s.sport, pending=s.pending || pending!=null)
        val p=WearExperience.project(requested,effective,now)
        val actions=p.actions.filterTo(linkedSetOf()) { action ->
            when(action) {
                Action.START -> input.scope!=null && s.phase==Phase.IDLE && selection!=null && input.execution==null
                Action.PAUSE,Action.RESUME,Action.FINISH -> input.scope!=null && input.execution!=null
                Action.AUTHORIZE,Action.RETRY,Action.OPEN_PHONE -> pending==null && !s.pending
                else -> true
            }
        }
        val hs=if(s.capabilities.history && input.scope!=null) input.historyState else HistoryState.UNAVAILABLE
        val athletic=WearProjectionBridge.metrics(input,now)
        fun validated(metric:WearAthleticMetrics.Metric, fallback:String):String {
            val value=athletic?.primary?.firstOrNull { it.metric==metric } ?: return fallback
            return if(value.availability==WearAthleticMetrics.Availability.READY)
                listOf(value.number,if(metric==WearAthleticMetrics.Metric.DISTANCE)value.unit else "").filter { it.isNotEmpty() }.joinToString(" ") else "—"
        }
        val display=p.copy(actions=actions,time=validated(WearAthleticMetrics.Metric.TIME,p.time),
            distance=validated(WearAthleticMetrics.Metric.DISTANCE,p.distance),heartRate=validated(WearAthleticMetrics.Metric.PULSE,p.heartRate))
        return Frame(display,selection,hs,if(hs==HistoryState.READY) input.history else emptyList(),token,pending!=null,notice,athletic,effective.recovery)
    }
    /** One expiry wake for fresh secondary samples, never a periodic timer. */
    fun nextMetricWake(now:Long):Long? {
        if (input.snapshot.phase!=Phase.RUNNING || WearProjectionBridge.metrics(input,now)==null) return null
        val e=input.athletic?:return null
        return listOfNotNull(e.speed,e.steps).filter { it.scope==e.scope && it.receivedElapsedMs in 0..now && now-it.receivedElapsedMs<=10_000 }.minOfOrNull { 10_001-(now-it.receivedElapsedMs) }
    }
    /** UI token invalidates old callbacks. Destructive actions require a fresh explicit confirmation. */
    fun click(action: Action, renderedToken: Long, now: Long, sport: Sport? = null, confirmed: Boolean = false): Result {
        val f=frame(now)
        if (renderedToken!=f.token || action !in f.view.actions) return Result(false)
        if(action==Action.FINISH && !confirmed) return Result(false)
        when(action) {
            Action.SPORTS -> { requested=Screen.SPORTS; selection=null }
            Action.SELECT_SPORT -> { if(sport==null) return Result(false); selection=sport; requested=Screen.PREPARE }
            Action.HISTORY -> requested=Screen.HISTORY
            Action.CONNECTION -> requested=Screen.CONNECTION
            Action.BACK -> { requested=if(f.view.screen==Screen.PREPARE) Screen.SPORTS else Screen.HOME; if(requested==Screen.HOME) selection=null }
            else -> {
                if(pending!=null || input.snapshot.pending) return Result(false)
                val command=Request(++sequence,action,if(input.snapshot.phase==Phase.IDLE) selection else input.snapshot.sport,input.scope,input.execution,input.commandRevision)
                pending=command; pendingRevision=input.revision; notice=null; invalidate(); return Result(true,command)
            }
        }
        notice=null; invalidate(); return Result(true)
    }
    /** Ack does not create a new phase, saved record or synced status. Only authoritative update does. */
    fun acknowledge(id: Long, success: Boolean): Boolean {
        val p=pending ?: return false
        if(p.id!=id || p.scope!=input.scope) return false
        if(p.action in setOf(Action.START,Action.PAUSE,Action.RESUME,Action.FINISH)) {
            // No duplicate command after an ambiguous result: host must first refresh authority.
            if(input.revision<=pendingRevision || input.snapshot.pending) return false
            if(success && when(p.action) {
                Action.START -> input.execution==null || input.snapshot.phase!=Phase.RUNNING || input.snapshot.sport!=p.sport
                Action.PAUSE -> input.execution!=p.execution || input.snapshot.phase!=Phase.PAUSED
                Action.RESUME -> input.execution!=p.execution || input.snapshot.phase!=Phase.RUNNING
                Action.FINISH -> input.execution!=p.execution || input.snapshot.phase!=Phase.FINISHED
                else -> false
            }) return false
        }
        pending=null; notice=if(success) null else "No se confirmó la acción. Comprueba el teléfono."; invalidate(); return true
    }
}
