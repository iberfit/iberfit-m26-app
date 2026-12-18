package cl.iberfit.m26.wear.experience

import cl.iberfit.m26.phone.Connected360AthleticQaCore as Core
import cl.iberfit.m26.phone.Connected360GpsQaCore as GPS
import java.util.concurrent.Executor
import java.util.concurrent.atomic.AtomicBoolean

/** Bridge for native driver (main Handler) and canonical host (service worker).
 * Both executors MUST be FIFO, asynchronous, alive through cleanup, non-inline.
 * No blocking wait between lanes. A rejected post is an uncertain operation;
 * owner watchdog must retain its lease and enter recovery, not recreate driver. */
internal class WearSensorLaneBridge(private val native:Executor,private val worker:Executor,
    private val driver:WearAutonomousSensorPort.Driver,private val idle:WearNativeIdleEvidence?=null,private val onControl:()->Unit={}):WearAutonomousSensorPort.Driver {
    private val poisoned=AtomicBoolean(false)
    fun healthy()=!poisoned.get()&&(idle?.healthy()!=false)
    private fun poison(){poisoned.set(true);idle?.poison()}
    private fun back(b:()->Unit){try{worker.execute{try{b()}catch(_:Exception){poison()}}}catch(_:Exception){poison()}}
    private fun forward(failure:()->Unit,b:()->Unit){
        idle?.invalidate() // before the native operation can be enqueued
        try{native.execute{try{b()}catch(_:Exception){poison();back(failure)}}}catch(_:Exception){poison();back(failure)}
    }
    private fun result(done:(Boolean)->Unit):(Boolean)->Unit={ok->back{done(ok&&healthy());onControl()}}
    override fun prepare(sport:Core.Sport,events:WearAutonomousSensorPort.Driver.Events,done:(Boolean)->Unit){
        forward({done(false)}){if(!healthy()){back{done(false)}}else driver.prepare(sport,object:WearAutonomousSensorPort.Driver.Events{
            override fun active()=back{events.active();onControl()}
            override fun ended(userEnd:Boolean)=back{events.ended(userEnd&&healthy());onControl()}
            override fun interrupted()=back{events.interrupted();onControl()}
            override fun pulse(bpm:Double,atBootMs:Long)=back{if(healthy())events.pulse(bpm,atBootMs)}
            override fun fix(fix:GPS.Fix,interactive:Boolean?)=back{if(healthy())events.fix(fix,interactive)}
            override fun gap()=back{events.gap()}
        },result(done))}
    }
    override fun launch(done:(Boolean)->Unit)=forward({done(false)}){if(!healthy())back{done(false)}else driver.launch(result(done))}
    override fun cancelPending()=forward({}){driver.cancelPending()}
    override fun end(done:(Boolean)->Unit)=forward({done(false)}){driver.end(result(done))}
    override fun cleanup(done:(Boolean)->Unit)=forward({done(false)}){driver.cleanup(result(done))}
}
