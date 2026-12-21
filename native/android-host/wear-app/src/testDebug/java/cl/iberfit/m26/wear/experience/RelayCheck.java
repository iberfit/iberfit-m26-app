package cl.iberfit.m26.wear.experience;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.concurrent.*;
import java.util.concurrent.atomic.*;
import static cl.iberfit.m26.wear.experience.WearCaptureRelayLane.*;
public class RelayCheck{
 static int assertions;static void check(boolean b){assertions++;if(!b)throw new AssertionError("check "+assertions);}
 static final String A="11111111-1111-4111-8111-111111111111",B="22222222-2222-4222-8222-222222222222";
 static byte[] bytes(String s){return s.getBytes(StandardCharsets.UTF_8);}
 public static void main(String[] args)throws Exception{
  byte[] body=bytes("{\"request\":\"value\"}");Frame f=Frame.request(A,"reserve",body);
  check(!f.reply);check(f.channel.equals(A));check(Arrays.equals(Frame.decode(f.encode()).body(),body));
  check(Frame.decode(f.reply(bytes("{}")).encode()).reply);
  body[0]=1;check(f.body()[0]=='{');byte[] copy=f.body();copy[0]=1;check(f.body()[0]=='{');
  check(Frame.decode(bytes("CB1|Q|bad"))==null);
  check(Frame.decode(bytes(new String(f.encode(),StandardCharsets.US_ASCII)+"="))==null);
  check(Frame.decode(new byte[MAX_BYTES+1])==null);
  check(Frame.decode(bytes(new String(f.encode(),StandardCharsets.US_ASCII).replace("|reserve|","|token|")))==null);
  AtomicReference<Binding> binding=new AtomicReference<>(new Binding("watch_1",A));AtomicBoolean guard=new AtomicBoolean(true);
  AtomicReference<Frame> sent=new AtomicReference<>();AtomicReference<CountDownLatch> latch=new AtomicReference<>(new CountDownLatch(1));
  WearCaptureRelayLane lane=new WearCaptureRelayLane(binding::get,(peer,path,raw)->{
   check(peer.equals("watch_1"));check(path.equals(REQUEST_PATH));sent.set(Frame.decode(raw));latch.get().countDown();return true;
  });
  ExecutorService e=Executors.newSingleThreadExecutor();
  try{
   Future<byte[]> a=e.submit(()->lane.exchange("reserve",bytes("{}"),2000,guard::get));
   check(latch.get().await(1,TimeUnit.SECONDS));Frame q=sent.get();
   check(lane.exchange("complete",bytes("{}"),100,guard::get)==null);
   check(!lane.receive("other",REPLY_PATH,q.reply(bytes("{}")).encode()));
   check(!lane.receive("watch_1",REQUEST_PATH,q.reply(bytes("{}")).encode()));
   check(!lane.receive("watch_1",REPLY_PATH,Frame.request(A,"reserve",bytes("{}")).reply(bytes("{}")).encode()));
   check(!lane.receive("watch_1",REPLY_PATH,q.encode()));
   check(lane.receive("watch_1",REPLY_PATH,q.reply(bytes("{\"ok\":1}")).encode()));
   check(Arrays.equals(a.get(1,TimeUnit.SECONDS),bytes("{\"ok\":1}")));
   check(!lane.receive("watch_1",REPLY_PATH,q.reply(bytes("{}")).encode()));
   latch.set(new CountDownLatch(1));Future<byte[]> b=e.submit(()->lane.exchange("complete",bytes("{}"),150,guard::get));check(latch.get().await(1,TimeUnit.SECONDS));
   Frame timed=sent.get();check(b.get(1,TimeUnit.SECONDS)==null);
   check(!lane.receive("watch_1",REPLY_PATH,timed.reply(bytes("{}")).encode()));
   latch.set(new CountDownLatch(1));Future<byte[]> c=e.submit(()->lane.exchange("complete",bytes("{}"),150,guard::get));check(latch.get().await(1,TimeUnit.SECONDS));
   binding.set(new Binding("watch_1",B));check(!lane.receive("watch_1",REPLY_PATH,sent.get().reply(bytes("{}")).encode()));check(c.get(1,TimeUnit.SECONDS)==null);
   binding.set(new Binding("watch_1",A));
   latch.set(new CountDownLatch(1));Future<byte[]> d=e.submit(()->lane.exchange("recover-bound",bytes("{}"),150,guard::get));check(latch.get().await(1,TimeUnit.SECONDS));
   guard.set(false);check(!lane.receive("watch_1",REPLY_PATH,sent.get().reply(bytes("{}")).encode()));check(d.get(1,TimeUnit.SECONDS)==null);
   guard.set(true);latch.set(new CountDownLatch(1));Future<byte[]> h=e.submit(()->lane.exchange("cancel-unstarted",bytes("{}"),2000,guard::get));check(latch.get().await(1,TimeUnit.SECONDS));
   lane.retire();check(h.get(1,TimeUnit.SECONDS)==null);check(lane.exchange("reserve",bytes("{}"),100,guard::get)==null);
  }finally{e.shutdownNow();}
  System.out.println("CAPTURE_RELAY "+assertions+"/"+assertions+" assertions");
 }
}
