package cl.iberfit.m26.phone

private var checks=0
private fun ok(value:Boolean,label:String){check(value){label};checks++;println("PASS $label")}
private class Fixture {
    var now=1000L;var allowed=true;var posting=true;var failures=0
    val queued=ArrayDeque<()->Unit>();val values=mutableListOf<Triple<Int,Long,Long>>()
    val segment=Connected360AuthenticatedBleSegment({allowed},{if(posting){queued.add(it);true}else false},
        {b,r,t->values.add(Triple(b,r,t))},{failures++},now,{now})
    fun emit(b:Int=140,contact:Boolean?=true,recorded:Long=5000,receipt:Long=now)=segment.measurement(b,contact,recorded,receipt)
    fun drain(){while(queued.isNotEmpty())queued.removeFirst()()}
}
fun main(){
    val f=Fixture();f.emit();f.drain();ok(f.values.isEmpty(),"pre-READY sample denied")
    f.segment.connected();f.emit();f.drain();ok(f.values==listOf(Triple(140,5000L,1000L)),"valid sample delivered on worker")
    f.emit(24);f.emit(241);f.emit(contact=false);f.emit(recorded=0);f.emit(receipt=999);f.drain();ok(f.values.size==1,"invalid bpm/contact/time denied")
    f.emit(contact=null);f.drain();ok(f.values.size==2,"unsupported contact remains usable")
    f.emit();f.allowed=false;f.drain();ok(f.values.size==2&&!f.segment.healthy(),"queued sample denied after permission or selection change")
    f.allowed=true;f.emit();f.segment.retire();f.drain();ok(f.values.size==2&&!f.segment.healthy(),"retire fences queued callbacks")
    f.segment.connected();f.emit();f.segment.failure();f.drain();ok(f.failures==0&&f.values.size==2,"retired segment cannot reactivate")
    val g=Fixture();g.segment.connected();g.emit();g.segment.failure();g.segment.failure();g.drain();ok(g.values.isEmpty()&&g.failures==1&&!g.segment.healthy(),"fault is sticky and suppresses queued samples")
    val h=Fixture();h.now+=19_999;ok(h.segment.healthy(),"bounded connection window")
    h.now++;ok(!h.segment.healthy(),"connection deadline expires")
    h.segment.connected();h.emit();h.drain();ok(h.values.isEmpty()&&h.failures==1&&!h.segment.healthy(),"late READY cannot revive timed-out connection")
    val i=Fixture();i.segment.connected();i.posting=false;i.emit();ok(!i.segment.healthy(),"worker rejection fails closed")
    val j=Fixture();j.now--;ok(!j.segment.healthy(),"clock rollback denied")
    println("BLE_SEGMENT_CHECKS=$checks")
}
