package cl.iberfit.m26.wear.experience

import java.util.Locale
import kotlin.math.roundToLong

/** Read-only metrics for the existing phone-authoritative workout. No sensor start,
 * storage, network, new sport IDs or commands. Host must derive evidence from the
 * authenticated execution, not from untrusted device advertisements or WebView. */
object WearAthleticMetrics {
    enum class Metric { TIME, DISTANCE, PULSE, AVERAGE_PACE, AVERAGE_SPEED, LIVE_PACE, LIVE_SPEED, STEPS }
    enum class Availability { UNSUPPORTED, WAITING, STALE, INVALID, READY }
    enum class Source { PHONE_GPS, WATCH_GPS, WATCH_HEALTH, PHONE_SENSOR, BLE }
    data class Scope(val account: String, val execution: String, val sport: WearExperience.Sport) {
        init { require(account.isNotBlank() && execution.isNotBlank()) }
    }
    data class Sample(val scope: Scope, val source: Source, val receivedElapsedMs: Long, val value: Double)
    data class Input(val scope: Scope?, val snapshot: WearExperience.Snapshot, val revision: Long,
        val authorized: Boolean = false, val metrics: Set<Metric> = emptySet(),
        val speed: Sample? = null, val steps: Sample? = null) {
        init { require(revision >= 0) }
    }
    data class Value(val metric: Metric, val label: String, val number: String, val unit: String, val availability: Availability)
    data class Page(val revision: Long, val primary: List<Value>, val secondary: List<Value>)
    private const val MAX_MS = 21_600_000L
    private const val MAX_DISTANCE = 1_000_000.0
    private const val LIVE_AGE = 10_000L
    private fun maxSpeed(s: WearExperience.Sport) = when(s) {
        WearExperience.Sport.WALKING -> 4.0
        WearExperience.Sport.RUNNING -> 12.0
        WearExperience.Sport.CYCLING -> 35.0
    }
    private fun decimal(v: Double) = String.format(Locale.ROOT,"%.1f",v).replace('.',',')
    private fun clock(seconds: Long) = String.format(Locale.ROOT,"%02d:%02d",seconds/60,seconds%60)
    private fun duration(ms: Long): String { val s=ms/1000; return if(s>=3600) String.format(Locale.ROOT,"%d:%02d:%02d",s/3600,s/60%60,s%60) else clock(s) }
    private fun pace(mps: Double): String? { if(!mps.isFinite() || mps<=0) return null; val seconds=1000/mps; return if(seconds in 1.0..5999.0) clock(seconds.roundToLong()) else null }
    private fun label(m: Metric) = when(m) {
        Metric.TIME -> "Tiempo activo"; Metric.DISTANCE -> "Distancia"; Metric.PULSE -> "Frecuencia cardíaca"
        Metric.AVERAGE_PACE -> "Ritmo medio"; Metric.AVERAGE_SPEED -> "Velocidad media"
        Metric.LIVE_PACE -> "Ritmo actual"; Metric.LIVE_SPEED -> "Velocidad actual"; Metric.STEPS -> "Pasos"
    }
    private fun unit(m: Metric) = when(m) {
        Metric.TIME,Metric.STEPS -> ""; Metric.DISTANCE -> "km"; Metric.PULSE -> "lpm"
        Metric.AVERAGE_PACE,Metric.LIVE_PACE -> "min/km"; Metric.AVERAGE_SPEED,Metric.LIVE_SPEED -> "km/h"
    }
    private fun make(m: Metric, a: Availability, n: String = "—") = Value(m,label(m),n,unit(m),a)
    fun project(i: Input, expected: Scope?, now: Long): Page {
        // The expected scope is the current host authority, independent of the sample envelope.
        val scope=i.scope
        if(expected==null || scope!=expected || !i.authorized || i.snapshot.sport!=scope.sport ||
            i.snapshot.phase==WearExperience.Phase.IDLE || now<0) return Page(i.revision,emptyList(),emptyList())
        val s=i.snapshot
        val active=s.phase==WearExperience.Phase.RUNNING
        val liveReady=active && s.link==WearExperience.Link.AUTHORIZED && s.permissionsReady
        val time=s.activeMs?.takeIf{it in 0..MAX_MS}
        val distance=s.meters?.takeIf{it.isFinite()&&it in 0.0..MAX_DISTANCE && time!=null && it<=maxSpeed(scope.sport)*(time/1000.0+30)}
        fun cumulative(m:Metric,rawPresent:Boolean, value:String?)=when { value!=null -> make(m,Availability.READY,value); rawPresent -> make(m,Availability.INVALID); else -> make(m,Availability.WAITING) }
        fun live(m:Metric,sample:Sample?,sources:Set<Source>,convert:(Double)->String?):Value {
            if(!liveReady || sample==null) return make(m,Availability.WAITING)
            if(sample.scope!=scope || sample.source !in sources || sample.receivedElapsedMs !in 0..now) return make(m,Availability.INVALID)
            if(now-sample.receivedElapsedMs>LIVE_AGE) return make(m,Availability.STALE)
            val v=convert(sample.value) ?: return make(m,Availability.INVALID)
            return make(m,Availability.READY,v)
        }
        fun metric(m:Metric):Value {
            if(m !in i.metrics) return make(m,Availability.UNSUPPORTED)
            return when(m) {
                Metric.TIME -> cumulative(m,s.activeMs!=null,time?.let(::duration))
                Metric.DISTANCE -> cumulative(m,s.meters!=null,distance?.let{String.format(Locale.ROOT,"%.2f",it/1000).replace('.',',')})
                Metric.PULSE -> { val p=s.pulse; when {
                    !liveReady || p==null -> make(m,Availability.WAITING)
                    p.bpm !in 1..250 || p.receivedElapsedMs !in 0..now -> make(m,Availability.INVALID)
                    now-p.receivedElapsedMs>LIVE_AGE -> make(m,Availability.STALE)
                    else -> make(m,Availability.READY,p.bpm.toString())
                } }
                Metric.AVERAGE_PACE,Metric.AVERAGE_SPEED -> {
                    // Require adequate baseline; no meaningless division or warm-up spikes.
                    val v=if(time!=null && distance!=null && time>=10_000 && distance>=20) distance/(time/1000.0) else null
                    if(v==null) make(m,if((s.activeMs!=null&&time==null)||(s.meters!=null&&distance==null)) Availability.INVALID else Availability.WAITING)
                    else if(v>maxSpeed(scope.sport)) make(m,Availability.INVALID)
                    else if(m==Metric.AVERAGE_SPEED) make(m,Availability.READY,decimal(v*3.6))
                    else pace(v)?.let{make(m,Availability.READY,it)}?:make(m,Availability.WAITING)
                }
                Metric.LIVE_PACE,Metric.LIVE_SPEED -> live(m,i.speed,setOf(Source.PHONE_GPS,Source.WATCH_GPS,Source.WATCH_HEALTH)) { v ->
                    if(!v.isFinite() || v !in 0.0..maxSpeed(scope.sport)) null
                    else if(m==Metric.LIVE_SPEED) decimal(v*3.6) else pace(v)
                }
                Metric.STEPS -> live(m,i.steps,setOf(Source.WATCH_HEALTH,Source.PHONE_SENSOR)) { v ->
                    // Host supplies session steps, not daily or lifetime pedometer counter.
                    if(v.isFinite() && v in 0.0..150_000.0 && v==v.toLong().toDouble() && time!=null && v<=5*(time/1000.0+30)) v.toLong().toString() else null
                }
            }
        }
        val paceMetric=if(scope.sport==WearExperience.Sport.CYCLING) Metric.AVERAGE_SPEED else Metric.AVERAGE_PACE
        val instant=if(scope.sport==WearExperience.Sport.CYCLING) Metric.LIVE_SPEED else Metric.LIVE_PACE
        val primary=listOf(Metric.TIME,Metric.DISTANCE,Metric.PULSE).map(::metric).filter{it.availability!=Availability.UNSUPPORTED}
        val secondary=(listOf(paceMetric,instant)+if(scope.sport==WearExperience.Sport.WALKING) listOf(Metric.STEPS) else emptyList()).map(::metric).filter{it.availability!=Availability.UNSUPPORTED}
        return Page(i.revision,primary,secondary)
    }
}
