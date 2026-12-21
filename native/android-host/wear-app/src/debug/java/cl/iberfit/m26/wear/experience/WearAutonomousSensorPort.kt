package cl.iberfit.m26.wear.experience

import cl.iberfit.m26.phone.Connected360AthleticQaCore as Core
import cl.iberfit.m26.phone.Connected360GpsQaCore as GPS

/** Single serialized host lane; driver completions must be delivered on this same
 * lane, asynchronously. Never invoke from another thread or acquire a second lease.
 * Cancellation does not cancel a submitted start future: its outcome must settle. */
internal class WearAutonomousSensorPort(private val driver: Driver, private val sink: Sink,
    private val allowed: () -> Boolean, private val elapsed: () -> Long, private val wall: () -> Long): WearAutonomousWorkout.Sensors {
    interface Sink {
        fun started(epoch: Any): Boolean
        fun stopped(epoch: Any, confirmed: Boolean): Boolean
        fun interrupted(epoch: Any)
        fun pulse(epoch: Any, bpm: Int, recordedEpoch: Long, receiptElapsed: Long)
        fun fix(epoch: Any, fix: GPS.Fix, interactive: Boolean?)
        fun gap(epoch: Any)
    }
    interface Driver {
        interface Events {
            fun active()
            fun ended(userEnd: Boolean)
            fun interrupted()
            fun pulse(bpm: Double, atBootMs: Long)
            fun fix(fix: GPS.Fix, interactive: Boolean?)
            fun gap()
        }
        /** Register callback, check capability, permissions and idle state. True is
         * a fresh positive idle observation, not a guarantee against external apps. */
        fun prepare(sport: Core.Sport, events: Events, done: (Boolean) -> Unit)
        fun launch(done: (Boolean) -> Unit)
        fun cancelPending()
        /** End only this app's exercise. Do not call until launch future settled. */
        fun end(done: (Boolean) -> Unit)
        /** Positive proof that our exercise is absent; detach this registration and
         * stop any other owned sensor source. False retains the process lease. */
        fun cleanup(done: (Boolean) -> Unit)
    }
    private enum class Phase { PREPARE, LAUNCH, WAIT_ACTIVE, RUNNING, END, CLEANUP, BLOCKED }
    private class Segment(val epoch: Any) {
        var phase=Phase.PREPARE; var stop=false; var active=false; var ended=false
        var userEnd=false; var endOk=false; var failed=false; var startSettled=false
        var launchAttempted=false;var prepareSettled=false;var endAttempted=false;var endSettled=false;var cleanupSettled=false;var at=0L; var lastPulse=-1L
    }
    private var segment: Segment?=null
    private fun live(s: Segment)=segment===s
    private fun permitted()=runCatching(allowed).getOrDefault(false)
    private fun fail(s: Segment) {
        if(!live(s))return
        s.stop=true
        driver.cancelPending()
        if(!s.failed){s.failed=true;sink.interrupted(s.epoch)}
    }
    override fun start(epoch: Any, sport: Core.Sport) {
        check(segment==null){"WX_SENSOR_BUSY"}
        val s=Segment(epoch);segment=s
        if(!permitted()){fail(s);complete(s,true);return}
        try { driver.prepare(sport,object:Driver.Events {
            override fun active(){if(!live(s)||!s.launchAttempted||s.ended)return;s.active=true;activate(s)}
            override fun ended(userEnd:Boolean){
                if(!live(s)||!s.launchAttempted)return
                s.ended=true;s.userEnd=userEnd
                if(!s.stop||!userEnd)fail(s)
                if(s.startSettled&&s.phase!=Phase.END&&s.phase!=Phase.CLEANUP&&s.phase!=Phase.BLOCKED)cleanup(s)
                else if(s.phase==Phase.END&&s.endOk)cleanup(s)
            }
            override fun interrupted(){if(live(s)){fail(s);driveStop(s)}}
            override fun pulse(bpm:Double,atBootMs:Long){
                if(!samples(s))return
                val now=elapsed();val epochNow=wall()
                if(!bpm.isFinite()||bpm !in 25.0..240.0||atBootMs<s.at||atBootMs<=s.lastPulse||atBootMs>now||now-atBootMs>15_000||epochNow<=now-atBootMs)return
                s.lastPulse=atBootMs;sink.pulse(s.epoch,kotlin.math.round(bpm).toInt(),epochNow-(now-atBootMs),now)
            }
            override fun fix(fix:GPS.Fix,interactive:Boolean?){if(samples(s)&&fix.atMs>=s.at)sink.fix(s.epoch,fix,interactive)}
            override fun gap(){if(samples(s))sink.gap(s.epoch)}
        }) { ok ->
            if(live(s)&&s.phase==Phase.PREPARE){
                s.prepareSettled=true
                if(!ok||!permitted()){fail(s);cleanup(s)}
                else if(s.stop)cleanup(s)
                else launch(s)
            }
        }}catch(e:Exception){fail(s);block(s)}
    }
    private fun launch(s:Segment){
        s.phase=Phase.LAUNCH;s.launchAttempted=true
        try{driver.launch {ok ->
            if(live(s)&&s.phase==Phase.LAUNCH){
                s.startSettled=true;s.phase=Phase.WAIT_ACTIVE
                if(!ok||!permitted())fail(s)
                if(s.stop||s.ended)driveStop(s) else activate(s)
            }
        }}catch(e:Exception){fail(s);block(s)} // submission may have occurred; never assert idle
    }
    private fun activate(s:Segment){
        if(!live(s)||s.phase!=Phase.WAIT_ACTIVE||!s.active||s.stop)return
        if(!permitted()){fail(s);driveStop(s);return}
        s.at=elapsed();s.phase=Phase.RUNNING
        if(!runCatching{sink.started(s.epoch)}.getOrDefault(false)){fail(s);driveStop(s)}
    }
    private fun samples(s:Segment):Boolean{
        if(!live(s)||s.phase!=Phase.RUNNING||s.stop)return false
        if(!permitted()){fail(s);driveStop(s);return false};return true
    }
    override fun stop(epoch:Any){
        val s=segment?:return;if(s.epoch!==epoch)return
        s.stop=true;driver.cancelPending();driveStop(s)
    }
    private fun driveStop(s:Segment){
        if(!live(s)||!s.stop)return
        when(s.phase){
            Phase.PREPARE,Phase.LAUNCH,Phase.END,Phase.CLEANUP,Phase.BLOCKED->return
            Phase.WAIT_ACTIVE,Phase.RUNNING->{
                if(s.ended){cleanup(s);return}
                s.phase=Phase.END;s.endAttempted=true
                try{driver.end {ok->
                    if(live(s)&&s.phase==Phase.END){
                        s.endSettled=true;s.endOk=ok
                        if(!ok){fail(s);cleanup(s)} else if(s.ended)cleanup(s)
                    }
                }}catch(e:Exception){fail(s);block(s)}
            }
        }
    }
    private fun cleanup(s:Segment,retry:Boolean=false){
        if(!live(s)||s.phase==Phase.CLEANUP||s.phase==Phase.BLOCKED&&!retry)return
        if(s.launchAttempted&&!s.startSettled)return
        s.phase=Phase.CLEANUP;s.cleanupSettled=false
        try{driver.cleanup {ok->
            if(live(s)&&s.phase==Phase.CLEANUP){
                s.cleanupSettled=true
                if(ok){if(s.launchAttempted&&!(s.ended&&s.userEnd&&s.endOk))fail(s);complete(s,true)}
                else {fail(s);block(s)}
            }
        }}catch(e:Exception){fail(s);block(s)}
    }
    /** Recovery is never a synthetic ENDED event. Retry only a settled end
     * lacking callback, or an explicitly failed/settled cleanup. A pending
     * prepare/start/end/cleanup is still uncertain and retains the lease. */
    fun reconcileStopped(explicit:Boolean):Boolean {
        val s=segment?:return false
        if(!s.stop||!s.prepareSettled||s.launchAttempted&&!s.startSettled||s.endAttempted&&!s.endSettled)return false
        if(s.phase==Phase.END&&s.endSettled){fail(s);cleanup(s);return true}
        if(explicit&&s.phase==Phase.BLOCKED&&s.cleanupSettled){cleanup(s,true);return true}
        return false
    }
    private fun block(s:Segment){if(live(s)){s.phase=Phase.BLOCKED;sink.stopped(s.epoch,false)}}
    private fun complete(s:Segment,confirmed:Boolean){if(live(s)){segment=null;sink.stopped(s.epoch,confirmed)}}
}
