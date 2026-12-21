package cl.iberfit.m26.wear;
import cl.iberfit.m26.wear.WearCaptureMountGate;
import java.util.concurrent.*;
public class MountGateCheck {
 static int n=0;
 static void ok(boolean x,String label){if(!x)throw new AssertionError(label);n++;}
 public static void main(String[] args)throws Exception{
  WearCaptureMountGate g=new WearCaptureMountGate();Object a=new Object(),b=new Object(),s=new Object(),other=new Object();
  ok(g.legacyAllowed(1),"legacy unchanged without opt-in");
  ok(g.request(a,true,2)==null,"legacy already running");
  ok(g.request(null,false,3)==null,"visible token required");
  String r=g.request(a,false,4);ok(r!=null,"gesture accepted");ok(!g.legacyAllowed(4),"blocks late legacy command");
  ok(g.request(b,false,5)==null,"single mount request");
  ok(!g.claim(b,r,s,true,false,6),"wrong activity");
  ok(!g.claim(a,"bad",s,true,false,7),"wrong request");
  ok(!g.claim(a,r,s,false,false,8),"verified authority mandatory");
  ok(!g.claim(a,r,s,true,true,9),"legacy still busy");
  ok(!g.cancel(b,r,10),"replacement view cannot cancel");
  ok(g.cancel(a,r,11),"cancel before any owner");
  ok(g.legacyAllowed(11),"safe to restore legacy");
  String r2=g.request(a,false,12);ok(!r.equals(r2),"fresh request");
  ok(!g.claim(a,r,s,true,false,13),"old token rejected");
  ok(g.claim(a,r2,s,true,false,14),"one actual service claims");
  ok(g.owns(s)&&!g.owns(other),"owner exact");
  ok(!g.admitNativeOwner(other)&&g.admitNativeOwner(s),"native owner admission once");
  ok(!g.admitNativeOwner(s)&&!g.abortBeforeNativeOwner(s),"no pre-native abort after admission");
  ok(!g.claim(a,r2,other,true,false,15),"cannot replay");
  ok(!g.cancel(a,r2,16),"activity pause cannot cancel mounted capture");
  ok(!g.legacyAllowed(100000),"mounted never expires automatically");
  ok(!g.release(s,true),"must retire first");
  ok(!g.retire(other),"other service cannot retire");
  ok(g.retire(s),"begin retirement");
  ok(!g.release(other,true)&&!g.release(s,false),"no release without exact proof");
  ok(!g.legacyAllowed(100001),"shutdown uncertainty blocks legacy");
  ok(g.release(s,true)&&g.legacyAllowed(100002),"confirmed release");
  String delayed=g.request(a,false,100003);ok(!g.claim(a,delayed,s,true,false,105003),"expired request");
  ok(g.legacyAllowed(105003),"unclaimed expiry safe");
  String r3=g.request(a,false,105004);ok(g.claim(a,r3,s,true,false,105005),"new mount");
  ok(g.admitNativeOwner(s),"new owner admitted");g.destroyed(other);ok(g.owns(s),"unrelated destruction ignored");
  g.destroyed(s);ok(g.state(105006)==WearCaptureMountGate.State.QUARANTINED,"unexpected death quarantined");
  ok(!g.legacyAllowed(Long.MAX_VALUE)&&!g.release(s,true),"no time/reset bypass");
  WearCaptureMountGate failedPromote=new WearCaptureMountGate();String rp=failedPromote.request(a,false,1);
  ok(failedPromote.claim(a,rp,s,true,false,2)&&!failedPromote.abortBeforeNativeOwner(other),"failed promotion owner exact");
  ok(failedPromote.abortBeforeNativeOwner(s)&&failedPromote.legacyAllowed(3),"failure before native construction unwinds");
  WearCaptureMountGate clock=new WearCaptureMountGate();clock.request(a,false,100);
  ok(!clock.legacyAllowed(99)&&clock.state(101)==WearCaptureMountGate.State.QUARANTINED,"clock rollback blocks");
  WearCaptureMountGate race=new WearCaptureMountGate();ExecutorService pool=Executors.newFixedThreadPool(2);
  try{Future<String> x=pool.submit(()->race.request(a,false,100)),y=pool.submit(()->race.request(b,false,100));
      ok((x.get()==null)!=(y.get()==null),"only one concurrent request");}
  finally{pool.shutdownNow();}
  System.out.println("MOUNT_GATE "+n+"/"+n+" assertions");
 }
}
