package cl.iberfit.m26.phone;

import cl.iberfit.m26.wear.experience.WearGuidedEnvelope;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.Objects;

/** A private receive-only port. Never register a general WebView bridge.
 * The CP31 runtime handles JSON shape, idempotency, and local-only commit. */
public final class WearGuidedPhoneRouter {
    public interface RuntimePort {
        CompletionStage<String> receive(WearGuidedAuthority.Grant expected,String verifiedPeer,String json);
    }
    public interface Sink { void send(String verifiedPeer,String path,byte[] frame); }
    private final WearGuidedAuthority authority;
    private final RuntimePort port;
    private final AtomicBoolean busy=new AtomicBoolean();
    public WearGuidedPhoneRouter(WearGuidedAuthority authority,RuntimePort port){
        this.authority=Objects.requireNonNull(authority);this.port=Objects.requireNonNull(port);
    }
    public static final class Reply {
        private final WearGuidedAuthority auth;
        private final WearGuidedAuthority.Grant grant;
        private final byte[] frame;
        private final AtomicBoolean consumed=new AtomicBoolean();
        private Reply(WearGuidedAuthority a,WearGuidedAuthority.Grant g,byte[] f){auth=a;grant=g;frame=f;}
        /** Last admission immediately before handoff to the Data Layer sender.
         * A platform async sender must separately recheck the grant before enqueue. */
        public boolean deliver(Sink sink){
            if(sink==null||!consumed.compareAndSet(false,true)||auth.current()!=grant)return false;
            sink.send(grant.peer,WearGuidedEnvelope.REPLY_PATH,frame.clone());return true;
        }
    }
    private static CompletionStage<Reply> rejected(){return CompletableFuture.completedFuture(null);}
    public CompletionStage<Reply> receive(String sourceNodeId,String path,byte[] raw){
        if(!WearGuidedEnvelope.REQUEST_PATH.equals(path))return rejected();
        WearGuidedEnvelope.Frame f=WearGuidedEnvelope.decode(raw,false);
        WearGuidedAuthority.Grant grant=authority.current();
        if(f==null||grant==null||!grant.peer.equals(sourceNodeId)||!grant.channel.equals(f.channel)||!busy.compareAndSet(false,true))return rejected();
        if(authority.current()!=grant){busy.set(false);return rejected();}
        try{
            CompletionStage<String> work=port.receive(grant,sourceNodeId,f.body);
            if(work==null){busy.set(false);return rejected();}
            CompletableFuture<Reply> result=new CompletableFuture<>();
            work.whenComplete((body,error)->{
                Reply reply=null;
                try{
                    if(error==null&&authority.current()==grant){
                        byte[] frame=WearGuidedEnvelope.encode(grant.channel,body,true);
                        if(frame!=null&&authority.current()==grant)reply=new Reply(authority,grant,frame);
                    }
                }finally{busy.set(false);result.complete(reply);}
            });
            return result;
        }catch(RuntimeException failure){busy.set(false);return rejected();}
    }
}
