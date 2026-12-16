package cl.iberfit.m26.phone
fun main(){
    var n=0
    fun verify(name:String,value:Boolean){check(value){name};n++;println("OK $name")}
    val fence=Connected360AuthenticatedPulseFence()
    verify("new segment accepts",fence.accepts());fence.retire()
    verify("retirement denies queued samples before ACK",!fence.accepts())
    val ack=Thread { fence.complete(true) };ack.start()
    verify("worker receives confirmed stop",fence.awaitStop(1000));ack.join()
    fence.complete(false);verify("duplicate completion cannot change receipt",fence.awaitStop(0))
    val missing=Connected360AuthenticatedPulseFence();verify("timeout is not a stop receipt",!missing.awaitStop(0));missing.complete(true)
    verify("late success cannot erase uncertainty",!missing.awaitStop(0)&&!missing.accepts())
    val rejected=Connected360AuthenticatedPulseFence();rejected.complete(false)
    verify("negative response is terminal",!rejected.awaitStop(0)&&!rejected.accepts())
    val fresh=Connected360AuthenticatedPulseFence();verify("old fence cannot admit new epoch",fresh.accepts()&&!fence.accepts())
    val interrupted=Connected360AuthenticatedPulseFence();var interruptedResult=true;var restored=false
    val waiting=Thread { Thread.currentThread().interrupt();interruptedResult=interrupted.awaitStop(1000);restored=Thread.currentThread().isInterrupted }
    waiting.start();waiting.join();verify("interrupted worker fails closed and preserves interruption",!interruptedResult&&restored&&!interrupted.accepts())
    println("TOTAL $n")
}
