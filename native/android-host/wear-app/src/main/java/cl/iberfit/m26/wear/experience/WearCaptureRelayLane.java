package cl.iberfit.m26.wear.experience;

import java.nio.charset.StandardCharsets;
import java.util.Base64;
import java.util.Set;
import java.util.HashSet;
import java.util.Arrays;
import java.util.Collections;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.TimeUnit;
import java.util.function.BooleanSupplier;

/** Bounded correlated Data Layer exchange. No account token, URL or
 * authorization in the lane. Caller supplies independently verified peer
 * and channel. A reply is not sporting evidence until pinned verification. */
public final class WearCaptureRelayLane {
    public static final String REQUEST_PATH="/iberfit/capture-broker/v1/request";
    public static final String REPLY_PATH="/iberfit/capture-broker/v1/reply";
    public static final int MAX_BYTES=12000;
    private static final Set<String> OPS=Collections.unmodifiableSet(new HashSet<>(Arrays.asList("reserve","complete","cancel-unstarted","recover-bound","enroll-challenge","enroll-finish")));
    private static boolean peer(String p){return p!=null&&p.matches("[A-Za-z0-9_-]{1,128}");}
    private static boolean id(String p){return p!=null&&p.matches("[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}");}
    public static final class Binding {
        public final String peer,channel;
        public Binding(String peer,String channel){if(!peer(peer)||!id(channel))throw new IllegalArgumentException();this.peer=peer;this.channel=channel;}
        public boolean same(Binding x){return x!=null&&peer.equals(x.peer)&&channel.equals(x.channel);}
    }
    public static final class Frame {
        public final boolean reply;public final String channel,requestId,operation;
        private final byte[] json;
        private Frame(boolean reply,String channel,String requestId,String operation,byte[] json){
            if(!id(channel)||!id(requestId)||!OPS.contains(operation)||json==null||json.length<2||json.length>(reply?4096:8192))throw new IllegalArgumentException();
            this.reply=reply;this.channel=channel;this.requestId=requestId;this.operation=operation;this.json=json.clone();
        }
        public byte[] body(){return json.clone();}
        public byte[] encode(){
            byte[] b= ("CB1|"+(reply?"R":"Q")+"|"+channel+"|"+requestId+"|"+operation+"|"+Base64.getUrlEncoder().withoutPadding().encodeToString(json)).getBytes(StandardCharsets.US_ASCII);
            if(b.length>MAX_BYTES)throw new IllegalArgumentException();return b;
        }
        public static Frame request(String channel,String operation,byte[] json){return new Frame(false,channel,UUID.randomUUID().toString(),operation,json);}
        public Frame reply(byte[] json){if(reply)throw new IllegalStateException();return new Frame(true,channel,requestId,operation,json);}
        public static Frame decode(byte[] wire){
            try{
                if(wire==null||wire.length<1||wire.length>MAX_BYTES)return null;
                for(byte b:wire)if(b<33||b>126)return null;
                String[] f=new String(wire,StandardCharsets.US_ASCII).split("\\|",-1);
                if(f.length!=6||!f[0].equals("CB1")||!(f[1].equals("Q")||f[1].equals("R"))||!f[5].matches("[A-Za-z0-9_-]+"))return null;
                byte[] b=Base64.getUrlDecoder().decode(f[5]);
                if(!Base64.getUrlEncoder().withoutPadding().encodeToString(b).equals(f[5]))return null;
                return new Frame(f[1].equals("R"),f[2],f[3],f[4],b);
            }catch(RuntimeException e){return null;}
        }
    }
    public interface Sender { boolean send(String peer,String path,byte[] bytes); }
    public interface BindingSource { Binding current(); }
    private final BindingSource source;private final Sender sender;
    private Pending pending;private boolean retired;
    private static final class Pending {
        final Binding binding;final Frame frame;final BooleanSupplier guard;final CompletableFuture<byte[]> answer=new CompletableFuture<>();
        Pending(Binding b,Frame f,BooleanSupplier g){binding=b;frame=f;guard=g;}
    }
    public WearCaptureRelayLane(BindingSource source,Sender sender){if(source==null||sender==null)throw new IllegalArgumentException();this.source=source;this.sender=sender;}
    private boolean live(Pending p){try{return !retired&&pending==p&&p.guard.getAsBoolean()&&p.binding.same(source.current());}catch(RuntimeException e){return false;}}
    /** Worker thread only; delivery failure/timeout means unknown, not rejected. */
    public byte[] exchange(String op,byte[] json,long timeoutMs,BooleanSupplier guard){
        if(timeoutMs<100||timeoutMs>19000||guard==null)return null;
        Pending p;
        synchronized(this){
            if(retired||pending!=null)return null;
            try{Binding b=source.current();if(b==null||!guard.getAsBoolean())return null;p=new Pending(b,Frame.request(b.channel,op,json),guard);pending=p;}
            catch(RuntimeException e){return null;}
        }
        try{
            synchronized(this){if(!live(p))return null;}
            if(!sender.send(p.binding.peer,REQUEST_PATH,p.frame.encode()))return null;
            byte[] result=p.answer.get(timeoutMs,TimeUnit.MILLISECONDS);
            synchronized(this){return result!=null&&live(p)?result.clone():null;}
        }catch(InterruptedException e){Thread.currentThread().interrupt();return null;}
        catch(Exception e){return null;}
        finally{synchronized(this){if(pending==p)pending=null;}}
    }
    public synchronized boolean receive(String senderPeer,String path,byte[] raw){
        Pending p=pending;
        if(p==null||!REPLY_PATH.equals(path)||!p.binding.peer.equals(senderPeer)||!live(p))return false;
        Frame f=Frame.decode(raw);
        if(f==null||!f.reply||!f.channel.equals(p.frame.channel)||!f.requestId.equals(p.frame.requestId)||!f.operation.equals(p.frame.operation))return false;
        return p.answer.complete(f.body());
    }
    public synchronized void retire(){retired=true;if(pending!=null)pending.answer.complete(null);}
}
