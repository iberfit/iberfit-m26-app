package cl.iberfit.m26.wear.experience;

import java.util.Objects;
import java.util.UUID;
import java.util.function.LongSupplier;

/**
 * Single outstanding guided request, fenced to a signed/enrolled phone link.
 * Does NOT decode sporting payloads, apply results, send COMMIT or infer APPLIED.
 * The trusted codec must strictly validate the canonical guided wire protocol.
 */
public final class WearGuidedWatchLane {
    public enum Kind { OFFER, SUBMIT, INSPECT }
    public static final long REPLY_TTL=5000L;
    private static final String UUID_PATTERN="[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}";
    private static boolean id(String x){return x!=null&&x.matches(UUID_PATTERN);}
    public static final class Binding {
        public final String peer,channel,accountId,clientId,occurrenceId,sessionId,executionId;
        /** The caller supplies a process-memory lineage from verified account and session, not JSON. */
        private final Object lineage;
        public Binding(String peer,String channel,String accountId,String clientId,String occurrenceId,String sessionId,String executionId,Object lineage){
            if(peer==null||peer.trim().isEmpty()||peer.length()>200||!id(channel)||!id(accountId)||!id(clientId)||
               !id(occurrenceId)||!id(sessionId)||!id(executionId)||lineage==null)throw new IllegalArgumentException("GUIDED_WATCH_BINDING");
            for(int i=0;i<peer.length();i++)if(Character.isISOControl(peer.charAt(i)))throw new IllegalArgumentException("GUIDED_WATCH_PEER");
            this.peer=peer;this.channel=channel;this.accountId=accountId;this.clientId=clientId;
            this.occurrenceId=occurrenceId;this.sessionId=sessionId;this.executionId=executionId;this.lineage=lineage;
        }
        boolean same(Binding o){return o!=null&&lineage==o.lineage&&peer.equals(o.peer)&&channel.equals(o.channel)&&accountId.equals(o.accountId)&&clientId.equals(o.clientId)&&occurrenceId.equals(o.occurrenceId)&&sessionId.equals(o.sessionId)&&executionId.equals(o.executionId);}
        boolean scope(Decoded r){return accountId.equals(r.accountId)&&clientId.equals(r.clientId)&&occurrenceId.equals(r.occurrenceId)&&sessionId.equals(r.sessionId)&&executionId.equals(r.executionId);}
    }
    public interface Source{Binding current();}
    public interface Codec{
        String request(Kind kind,String requestId,String operationId,String body);
        Decoded reply(String json);
    }
    /** Owner-scoped encrypted implementation must survive process death.
     * A consumed or uncertain operation cannot be replaced with another ID.
     * Only the original reducer's verified terminal settlement may clear it. */
    public interface OperationFence {
        String pending(Binding binding);
        boolean reserve(Binding binding,String operationId);
        boolean markDispatched(Binding binding,String operationId);
    }
    public static final class Decoded {
        public final Kind kind; public final String requestId,accountId,clientId,occurrenceId,sessionId,executionId,operationId;
        /** Only an independently validated value may be consumed by the original reducer. */
        public final Object value;
        public Decoded(Kind kind,String requestId,String accountId,String clientId,String occurrenceId,String sessionId,String executionId,String operationId,Object value){
            if(kind==null||!id(requestId)||!id(accountId)||!id(clientId)||!id(occurrenceId)||!id(sessionId)||!id(executionId)||(kind!=Kind.OFFER&&!id(operationId))||value==null)throw new IllegalArgumentException("GUIDED_WATCH_REPLY");
            this.operationId=operationId;this.kind=kind;this.requestId=requestId;this.accountId=accountId;this.clientId=clientId;this.occurrenceId=occurrenceId;this.sessionId=sessionId;this.executionId=executionId;this.value=value;
        }
    }
    public interface Sender{void send(String peer,String path,byte[] bytes);}
    private static final class Pending {
        final Kind kind;final String id,operationId;final Binding binding;final long started;final byte[] bytes;boolean issued;
        Pending(Kind k,String i,String op,Binding b,long s,byte[] raw){kind=k;id=i;operationId=op;binding=b;started=s;bytes=raw;}
    }
    private final Source source;private final Codec codec;private final LongSupplier elapsed;private final OperationFence fence;
    private Pending pending;private long last=-1;private boolean fault;
    public WearGuidedWatchLane(Source source,Codec codec,LongSupplier elapsed,OperationFence fence){this.source=Objects.requireNonNull(source);this.codec=Objects.requireNonNull(codec);this.elapsed=Objects.requireNonNull(elapsed);this.fence=Objects.requireNonNull(fence);}
    private long now(){try{long t=elapsed.getAsLong();if(fault||t<0||t<last){fault=true;retire();return -1;}last=t;return t;}catch(RuntimeException e){fault=true;retire();return -1;}}
    private Binding live(){try{return source.current();}catch(RuntimeException e){return null;}}
    private boolean current(Pending p){long t=now();if(t<0||t-p.started>=REPLY_TTL||!p.binding.same(live())||pending!=p)return false;t=now();return t>=0&&t-p.started<REPLY_TTL&&pending==p;}
    public synchronized void retire(){pending=null;}
    public synchronized boolean busy(){if(pending!=null&&!current(pending))retire();return pending!=null;}
    /** Transport request id is newly generated; an existing durable operation id stays in body.
     * A timeout never implies the phone failed to stage SUBMIT. No automatic resubmit. */
    public synchronized String begin(Kind kind,String operationId,String body){
        if(kind==null||(kind==Kind.OFFER?operationId!=null:!id(operationId))||body==null||body.length()>WearGuidedEnvelope.REQUEST_MAX||busy())return null;
        long t=now();Binding b=live();if(t<0||b==null)return null;
        try{
            String outstanding=fence.pending(b);
            if(kind==Kind.SUBMIT&&outstanding!=null)return null;
            if(kind==Kind.INSPECT&&outstanding!=null&&!outstanding.equals(operationId))return null;
            if(kind==Kind.OFFER&&outstanding!=null)return null;
            String req=UUID.randomUUID().toString();String json=codec.request(kind,req,operationId,body);
            byte[] bytes=WearGuidedEnvelope.encode(b.channel,json,false);
            if(bytes==null||!b.same(live())||now()<0)return null;
            // Reservation precedes any transport handoff. A late or lost reply
            // remains unresolved even if the transport lane is retired.
            if(kind==Kind.SUBMIT&&!fence.reserve(b,operationId))return null;
            if(!b.same(live())||now()<0)return null;
            pending=new Pending(kind,req,operationId,b,t,bytes);return req;
        }catch(RuntimeException e){return null;}
    }
    public synchronized boolean send(String requestId,Sender sender){
        Pending p=pending;
        if(p==null||sender==null||!p.id.equals(requestId)||p.issued||!current(p))return false;
        try{
            if(p.kind==Kind.SUBMIT&&!fence.markDispatched(p.binding,p.operationId))return false;
            if(!current(p))return false;
            p.issued=true;
            sender.send(p.binding.peer,WearGuidedEnvelope.REQUEST_PATH,p.bytes.clone());return true;}
        catch(RuntimeException e){return false;} // ambiguous SUBMIT remains unresolved outside this lane
    }
    public synchronized Decoded receive(String actualPeer,String path,byte[] bytes){
        Pending p=pending;
        if(p==null||!p.issued||!WearGuidedEnvelope.REPLY_PATH.equals(path)||!p.binding.peer.equals(actualPeer)||!current(p))return null;
        WearGuidedEnvelope.Frame f=WearGuidedEnvelope.decode(bytes,true);
        if(f==null||!p.binding.channel.equals(f.channel))return null;
        try{
            Decoded r=codec.reply(f.body);
            if(r==null||r.kind!=p.kind||!r.requestId.equals(p.id)||!p.binding.scope(r)||(p.kind!=Kind.OFFER&&!p.operationId.equals(r.operationId))||!current(p))return null;
            pending=null;return r;
        }catch(RuntimeException e){return null;}
    }
}
