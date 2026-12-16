package cl.iberfit.nativebridge.heartrate
private var checks = 0
private fun verify(ok: Boolean, label: String) { check(ok) { label }; checks++; println("PASS $label") }
private class Source(id: String, priority: Int, val failAtStart: Boolean = false) : IBERFITHeartRateProvider {
    override val descriptor = IBERFITHeartRateProviderDescriptor(id,id,"test",priority)
    private var target: IBERFITHeartRateProviderListener? = null
    private var state = IBERFITHeartRateProviderState.IDLE
    var starts = 0; var stops = 0
    override fun snapshot() = IBERFITHeartRateProviderSnapshot(descriptor, IBERFITHeartRateProviderCapabilities(true),state,true,false)
    override fun setListener(listener: IBERFITHeartRateProviderListener?) { target=listener }
    override fun start(context: IBERFITHeartRateSessionContext) { starts++; state=IBERFITHeartRateProviderState.ACTIVE; if(failAtStart) fail() }
    override fun pause() {}
    override fun resume() {}
    override fun stop() { stops++; check(stops<=3) { "recursive stop" }; fail(); state=IBERFITHeartRateProviderState.IDLE }
    fun fail() { state=IBERFITHeartRateProviderState.ERROR; target?.onProviderStateChanged(snapshot()); target?.onProviderError(IBERFITHeartRateProviderError(descriptor.providerId,"FAIL",null,true)) }
}
private class Probe : IBERFITHeartRateSessionListener {
    var errors=0; var changes=0; var stopOnChange: (() -> Unit)? = null
    override fun onPrimaryProviderChanged(change: IBERFITHeartRateProviderChange) { changes++; stopOnChange?.invoke() }
    override fun onProviderStateChanged(snapshot: IBERFITHeartRateProviderSnapshot) {}
    override fun onHeartRateSample(sample: IBERFITHeartRateSample) {}
    override fun onProviderError(error: IBERFITHeartRateProviderError) { errors++ }
}
private fun context(id:String) = IBERFITHeartRateSessionContext("s-$id",id,1)
fun main() {
    val one=Source("one",100);val p=Probe();val m=IBERFITHeartRateSessionManager(listOf(one))
    verify(m.start(context("a"),p),"start accepted");m.stop();verify(one.stops==1,"stop reentrant callback cannot stop twice");verify(m.currentExecutionId()==null && p.errors==0,"detached stop cannot publish stale error")
    val a=Source("a",100);val b=Source("b",50);val q=Probe();val n=IBERFITHeartRateSessionManager(listOf(a,b));n.start(context("b"),q);a.fail()
    verify(n.currentPrimaryProviderId()=="b" && b.starts==1 && a.stops==1,"failover starts second source exactly once")
    a.fail();verify(n.currentPrimaryProviderId()=="b" && b.stops==0,"late error from old source ignored");b.fail();verify(n.currentExecutionId()==null && a.starts==1 && b.stops==1,"both failed sources terminate without oscillation")
    val x=Source("x",100,true);val y=Source("y",50,true);val o=IBERFITHeartRateSessionManager(listOf(x,y));verify(!o.start(context("c"),Probe()),"synchronous failure not reported accepted");verify(x.starts==1 && y.starts==1 && x.stops==1 && y.stops==1,"synchronous failures bounded")
    val z=Source("z",100);val t=IBERFITHeartRateSessionManager(listOf(z));val observer=Probe();observer.stopOnChange={ t.stop() };verify(!t.start(context("d"),observer) && z.starts==0,"listener cancellation prevents late provider start")
    println("MANAGER_REENTRANCY_CHECKS=$checks")
}
