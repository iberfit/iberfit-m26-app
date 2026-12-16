package cl.iberfit.m26.phone

private class Scenario(val gate:Connected360WearQaCaptureGate=Connected360WearQaCaptureGate()) {
    data class Cmd(val action:String,val id:String,val done:(Boolean)->Unit)
    val sent=mutableListOf<Cmd>(); val states=mutableListOf<String>(); var allowed=true; var serial=0; var disposed=0; val releases=mutableListOf<Boolean>()
    val s=Connected360AthleticQaWearSession(gate,{allowed},{"s${++serial}"},{a,i,d->sent.add(Cmd(a,i,d))},{states.add(it)},{disposed++},{releases.add(it)})
    fun last()=sent.last()
    fun reply(ok:Boolean)=last().done(ok)
}
fun main(){
    var n=0
    fun verify(name:String,value:Boolean){check(value){name};n++;println("OK $name")}
    val a=Scenario();a.s.resume()
    verify("first start exact execution",a.last().action=="start"&&a.last().id=="s1")
    verify("no data before start receipt",!a.s.permits("s1"))
    a.reply(true);verify("accepted start admits exact execution",a.s.permits("s1")&&!a.s.permits("other"))
    a.s.resume();verify("duplicate resume is inert",a.sent.size==1)
    val competitor=Scenario(a.gate);competitor.s.resume();verify("competing diagnostic rejected",competitor.sent.isEmpty()&&competitor.disposed==1)
    a.s.pause();verify("pause immediately retires samples",!a.s.permits("s1")&&a.last().action=="stop")
    val stop=a.last();a.s.resume();verify("resume waits for stop confirmation",a.sent.size==2)
    stop.done(true);verify("new segment only after acknowledged stop",a.last().action=="start"&&a.last().id=="s2")
    stop.done(true);verify("duplicate callback is inert",a.sent.size==3)
    a.reply(true);verify("old samples rejected after resume",a.s.permits("s2")&&!a.s.permits("s1"))
    a.s.close();verify("close denies data before remote response",!a.s.permits("s2")&&!a.gate.available())
    a.reply(true);verify("confirmed close releases owner and listener",a.gate.available()&&a.disposed==1)
    a.s.resume();verify("closed session cannot restart",a.sent.size==4)
    val b=Scenario();b.s.resume();val initial=b.last();b.s.pause();initial.done(true)
    verify("late start receipt cannot resurrect paused capture",!b.s.permits("s1")&&b.last().action=="stop")
    b.reply(true);b.s.resume();verify("paused discovery cleanup allows new segment",b.last().id=="s2")
    b.reply(false);verify("failed start requests exact stop",b.last().action=="stop"&&b.last().id=="s2")
    b.reply(false);verify("lost stop receipt retries once",b.sent.count{it.action=="stop"&&it.id=="s2"}==2)
    b.reply(false);verify("unconfirmed stop fences process",b.gate.isUncertain()&&!b.gate.available()&&b.disposed==1)
    b.s.resume();verify("uncertain session cannot restart",b.sent.size==5)
    val c=Scenario();c.s.resume();c.reply(true);c.allowed=false
    verify("revocation blocks samples immediately",!c.s.permits("s1"));c.s.revoke();verify("revocation requests stop",c.last().action=="stop");c.reply(true)
    verify("revoked session releases lease without restart",c.gate.available()&&c.disposed==1);c.allowed=true;c.s.resume();verify("revoked session remains closed to capture",c.sent.size==2)
    val d=Scenario();d.allowed=false;d.s.resume();verify("no consent never opens transport",d.sent.isEmpty()&&d.disposed==1)
    val e=Scenario();e.s.resume();e.reply(true);e.s.pause();e.reply(true)
    verify("paused session retains selection lease",!e.gate.available());e.s.close();verify("closing paused session releases without extra command",e.gate.available()&&e.sent.size==2)
    val f=Scenario();f.s.resume();f.reply(true);f.s.close();f.reply(false);f.reply(true)
    verify("one retry can recover remote receipt",f.gate.available()&&!f.gate.isUncertain())
    val g=Connected360WearQaCaptureGate();val owner=Any();verify("claim token",g.claim(owner));g.release(Any(),true);verify("foreign owner cannot release",!g.available());g.release(owner,true);verify("owner release",g.available())
    val h=Connected360AthleticQaWearSample
    fun bpm(provider:String?="wear_os_health_services",quality:String?="valid",contact:String?="unknown",device:String?="watch",v:Double?=128.0)=h.bpm(provider,quality,contact,device,v)
    verify("valid watch bpm",bpm()==128);verify("round fractional reading",bpm(v=128.6)==129)
    verify("reject another provider",bpm(provider="bluetooth_le") == null);verify("reject stale quality",bpm(quality="stale")==null)
    verify("reject poor contact",bpm(contact="not_detected")==null);verify("reject missing contact",bpm(contact=null)==null);verify("reject non-watch",bpm(device="phone")==null)
    verify("reject NaN and extremes",bpm(v=Double.NaN)==null&&bpm(v=24.9)==null&&bpm(v=240.1)==null);verify("unsupported contact valid",bpm(contact="unsupported")==128)
    verify("release callback confirms remote stop",a.releases==listOf(true))
    verify("release callback rejects missing remote stop",b.releases==listOf(false))
    verify("rejected competitor did not own capture",competitor.releases==listOf(true))
    println("TOTAL $n")
}
