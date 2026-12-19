package cl.iberfit.m26.wear.experience

import java.util.UUID
import cl.iberfit.m26.wear.experience.WearPhoneCommandGate as G
import cl.iberfit.m26.wear.experience.WearExperience as E

/** Monotonic round-trip bound makes remote pulse age conservative. Display
 * revisions are local presentation counters, separate from canonical command CAS. */
class WearWatchMetrics(private val binding:()->WearSportWatchLane.Binding?,private val clock:()->Long){
    class Outbound internal constructor(val peer:String,val payload:()->ByteArray?)
    data class View(val commandRevision:Long,val execution:String,val sport:G.Sport,val partial:Boolean,val snapshot:E.Snapshot)
    private data class Attempt(val b:WearSportWatchLane.Binding,val q:WearMetricsWire.Query,val at:Long,var sent:Boolean=false)
    private data class Cached(val a:Attempt,val f:WearMetricsWire.Frame,val received:Long)
    private var empty:Attempt?=null;private var a:Attempt?=null;private var c:Cached?=null;private var last:Long?=null;private var previous:WearSportWatchLane.Binding?=null
    private fun live():WearSportWatchLane.Binding? {
        val b=runCatching(binding).getOrNull();val n=clock()
        if(b==null||b!=previous||n<0||last?.let{n<it}==true){a=null;c=null;empty=null;last=null;previous=b}
        return b?.takeIf{n>=0}
    }
    @Synchronized fun clear(){a=null;c=null;empty=null;last=null;previous=null}
    @Synchronized fun request(demand:Boolean):Outbound? {
        val b=live()?:return null;if(!demand){clear();return null};val n=clock()
        if(a?.let{n-it.at<WearMetricsWire.TIMEOUT}==true||last?.let{n-it<WearMetricsWire.MIN_INTERVAL}==true)return null
        val p=Attempt(b,WearMetricsWire.Query(b.channel,UUID.randomUUID().toString()),n);a=p;last=n
        return Outbound(b.phone){synchronized(this){if(live()!=b||a!==p||p.sent||clock()-p.at !in 0 until WearMetricsWire.TIMEOUT)null else {p.sent=true;WearMetricsWire.encode(p.q)}}}
    }
    @Synchronized fun receive(source:String,path:String,raw:ByteArray):Boolean {
        val b=live()?:return false;val p=a?:return false;val n=clock()
        val r=if(path==WearMetricsWire.REPLY_PATH)WearMetricsWire.decodeReply(raw)else null
        if(!p.sent||p.b!=b||source!=b.phone||r?.query!=p.q||n-p.at !in 0 until WearMetricsWire.TIMEOUT)return false
        a=null;val f=r.frame;if(f==null){c=null;empty=p;return true}
        empty=null
        val old=c?.f
        if(old!=null&&old.execution==f.execution&&(f.sport!=old.sport||f.revision<old.revision||f.activeMs<old.activeMs||old.meters!=null&&(f.meters==null||f.meters<old.meters)||f.revision==old.revision&&f.phase!=old.phase)){c=null;return false}
        c=Cached(p,f,n);return true
    }
    @Synchronized fun answeredEmpty():Boolean {
        val b=live()?:return false;val p=empty?:return false
        return p.b==b&&clock()-p.at in 0 until WearMetricsWire.VIEW_AGE
    }
    @Synchronized fun view(localPending:Boolean):View? {
        val b=live()?:return null;val cached=c?:return null;val now=clock();val f=cached.f
        if(cached.a.b!=b||now<cached.received||now-cached.a.at>=WearMetricsWire.VIEW_AGE){c=null;return null}
        // Existing presenter uses a watch-local timestamp. Subtract the full
        // RTT plus phone-side measured sample age; never restart pulse freshness.
        val pulse=f.bpm?.let{val age=f.pulseAgeMs!!+(now-cached.a.at);if(age<=WearMetricsWire.PULSE_AGE&&age<=now)E.Pulse(it,now-age)else null}
        val pending=localPending||f.pending;val running=f.phase==G.Phase.RUNNING
        return View(f.revision,f.execution,f.sport,f.partial,E.Snapshot(if(running)E.Phase.RUNNING else E.Phase.PAUSED,E.Link.AUTHORIZED,
            E.Capabilities(pause=running&&!pending,resume=!running&&!pending,finish=!pending),E.Sport.valueOf(f.sport.name),f.activeMs,f.meters,pulse,true,pending))
    }
}
