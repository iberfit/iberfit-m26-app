package cl.iberfit.m26.phone;

import java.nio.charset.StandardCharsets;
import java.security.*;
import java.security.interfaces.ECPublicKey;
import java.security.spec.*;
import java.util.*;
import java.util.function.LongSupplier;

/** Native-only, in-memory, QA guided lease. No account tokens or signing keys. */
public final class WearGuidedAuthority {
    public static final String PROJECT = "gjztkdwfmunnzhtvxrsu";
    public static final long TTL = 60_000L, CHALLENGE_TTL = 30_000L;
    private static final String DOMAIN = "IBERFIT_GUIDED_AUTHORITY_V1";
    private static final long MAX_WALL = 8_640_000_000_000_000L;
    private static final String UUID_PATTERN = "[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}";

    public static boolean id(String s) { return s != null && s.matches(UUID_PATTERN); }
    private static boolean realAccountId(String s) {
        return id(s) && !s.equals("00000000-0000-4000-8000-000000000026") && !s.equals("00000000-0000-4000-8000-000000000027");
    }
    private static boolean bounded(String s, int max) {
        if(s==null || s.trim().isEmpty() || s.length()>max) return false;
        for(int i=0;i<s.length();i++) {
            char c=s.charAt(i);
            if(Character.isISOControl(c)) return false;
            if(Character.isHighSurrogate(c)) {
                if(++i>=s.length() || !Character.isLowSurrogate(s.charAt(i))) return false;
            } else if(Character.isLowSurrogate(c)) return false;
        }
        return true;
    }
    public static final class Scope {
        public final String accountId, clientId, occurrenceId, sessionId, executionId;
        public Scope(String accountId,String clientId,String occurrenceId,String sessionId,String executionId) {
            if(!realAccountId(accountId)||!realAccountId(clientId)||!id(occurrenceId)||!id(sessionId)||!id(executionId))
                throw new IllegalArgumentException("GUIDED_SCOPE");
            this.accountId=accountId;this.clientId=clientId;this.occurrenceId=occurrenceId;
            this.sessionId=sessionId;this.executionId=executionId;
        }
        @Override public boolean equals(Object x) {
            if(!(x instanceof Scope)) return false; Scope s=(Scope)x;
            return accountId.equals(s.accountId)&&clientId.equals(s.clientId)&&occurrenceId.equals(s.occurrenceId)&&sessionId.equals(s.sessionId)&&executionId.equals(s.executionId);
        }
        @Override public int hashCode(){return Objects.hash(accountId,clientId,occurrenceId,sessionId,executionId);}
    }
    /** Only produced by the trusted phone composition, never decoded from Wear. */
    public static final class Live {
        public final Scope scope;
        public final String authSession, channel, peer, linkLease;
        private final Object lineage;
        public Live(String project, Scope scope,String authSession,Object lineage,String channel,String peer,String linkLease) {
            if(!PROJECT.equals(project)||scope==null||!realAccountId(authSession)||lineage==null||!id(channel)||!bounded(peer,200)||!bounded(linkLease,200))
                throw new IllegalArgumentException("GUIDED_LIVE");
            this.scope=scope;this.authSession=authSession;this.lineage=lineage;
            this.channel=channel;this.peer=peer;this.linkLease=linkLease;
        }
        private boolean same(Live other) {
            return other!=null && lineage==other.lineage && scope.equals(other.scope) && authSession.equals(other.authSession)
                && channel.equals(other.channel) && peer.equals(other.peer) && linkLease.equals(other.linkLease);
        }
    }
    public interface Source { Live current(); }
    /** For the authenticated QA issuer only; no bearer secret, no raw node identifier. */
    public static final class Request {
        public final Scope scope;
        public final String authSession, channel, peerHash, bindingId, nonce;
        private Request(Live s,String bindingId,String nonce) {
            scope=s.scope;authSession=s.authSession;channel=s.channel;peerHash=sha(s.peer);
            this.bindingId=bindingId;this.nonce=nonce;
        }
        public String message(long issued,long expires) {
            return String.join("|",DOMAIN,PROJECT,scope.accountId,scope.clientId,authSession,scope.occurrenceId,scope.sessionId,
                    scope.executionId,channel,peerHash,bindingId,nonce,Long.toString(issued),Long.toString(expires));
        }
    }
    /** Exact private runtime authority; transport channel is not bindingId. */
    public static final class Grant {
        public final Scope scope;
        public final String peer,bindingId,channel,authSessionId;
        private final Live live;
        private final long deadline;
        private Grant(Live live,Request request,long deadline) {
            this.live=live;this.scope=live.scope;peer=live.peer;channel=live.channel;bindingId=request.bindingId;authSessionId=live.authSession;this.deadline=deadline;
        }
    }
    private static final class Pending {
        final Live live;final Request request;final long started;final Grant renewal;
        Pending(Live l,Request r,long e,Grant renewal){live=l;request=r;started=e;this.renewal=renewal;}
    }
    private final PublicKey key;
    private final Source source;
    private final LongSupplier wall,elapsed;
    private final SecureRandom random=new SecureRandom();
    private Pending pending;
    private Grant grant;
    private long previous=-1;
    private boolean clockFault;
    private long generation;
    public WearGuidedAuthority(String spkiBase64,String pinnedSha256,Source source,LongSupplier wall,LongSupplier elapsed) {
        this.key=pin(spkiBase64,pinnedSha256);this.source=Objects.requireNonNull(source);
        this.wall=Objects.requireNonNull(wall);this.elapsed=Objects.requireNonNull(elapsed);
    }
    private static String hex(byte[] data) {
        char[] alphabet="0123456789abcdef".toCharArray(),out=new char[data.length*2];
        for(int i=0;i<data.length;i++){out[2*i]=alphabet[(data[i]&255)>>>4];out[2*i+1]=alphabet[data[i]&15];}
        return new String(out);
    }
    private static byte[] digest(byte[] data) {
        try{return MessageDigest.getInstance("SHA-256").digest(data);}
        catch(GeneralSecurityException e){throw new IllegalStateException("GUIDED_DIGEST",e);}
    }
    private static String sha(String s){return hex(digest(s.getBytes(StandardCharsets.UTF_8)));}
    private static PublicKey pin(String spki,String hash) {
        try {
            if(spki==null||spki.length()>512||hash==null||!hash.matches("[a-f0-9]{64}"))throw new GeneralSecurityException();
            byte[] raw=Base64.getDecoder().decode(spki);
            if(!hex(digest(raw)).equals(hash))throw new GeneralSecurityException();
            ECPublicKey k=(ECPublicKey)KeyFactory.getInstance("EC").generatePublic(new X509EncodedKeySpec(raw));
            AlgorithmParameters parameters=AlgorithmParameters.getInstance("EC");
            parameters.init(new ECGenParameterSpec("secp256r1"));
            ECParameterSpec want=parameters.getParameterSpec(ECParameterSpec.class), actual=k.getParams();
            if(!want.getCurve().equals(actual.getCurve())||!want.getGenerator().equals(actual.getGenerator())||
               !want.getOrder().equals(actual.getOrder())||want.getCofactor()!=actual.getCofactor())throw new GeneralSecurityException();
            return k;
        } catch(GeneralSecurityException|RuntimeException failure){throw new IllegalArgumentException("GUIDED_KEY_PIN",failure);}
    }
    private long tick() {
        try{
            long e=elapsed.getAsLong();
            if(clockFault||e<0||e<previous||e>Long.MAX_VALUE-TTL){clockFault=true;retire();return -1;}
            previous=e;return e;
        }catch(RuntimeException failure){clockFault=true;retire();return -1;}
    }
    private Live sample() {try{return source.current();}catch(RuntimeException failure){return null;}}
    public synchronized void retire(){pending=null;grant=null;generation++;}
    /** Explicit native user gesture; never replace an in-flight challenge or live grant. */
    public synchronized Request begin(Scope expected) {
        if(current()!=null)return null;
        long e=tick();if(e<0)return null;
        if(pending!=null){
            if(e-pending.started<CHALLENGE_TTL&&pending.live.same(sample()))return null;
            pending=null;
        }
        long gen=generation;Live l=sample();if(l==null||!l.scope.equals(expected)||generation!=gen||tick()<0||generation!=gen)return null;
        byte[] nonce=new byte[32];random.nextBytes(nonce);
        Request r=new Request(l,UUID.randomUUID().toString(),hex(nonce));
        pending=new Pending(l,r,e,null);return r;
    }
    /** Native-owned overlapping renewal; no new gesture or binding if continuity
     * survives. The old deadline is not extended before an accepted signature. */
    public synchronized Request beginRenewal(Grant expected) {
        if(expected==null||current()!=expected)return null;
        long e=tick();if(e<0||e>=expected.deadline)return null;
        if(pending!=null&&e-pending.started<CHALLENGE_TTL)return null;
        byte[] nonce=new byte[32];random.nextBytes(nonce);
        Request r=new Request(expected.live,expected.bindingId,hex(nonce));
        pending=new Pending(expected.live,r,e,expected);return r;
    }
    /** Consume challenge even on invalid response. Only the exact signed statement is accepted. */
    public synchronized Grant accept(String message,String signatureHex) {
        Pending p=pending;pending=null;if(p==null)return null;long gen=generation;
        try {
            long e=tick(),w=wall.getAsLong();
            if(p.renewal!=null&&current()!=p.renewal)return null;
            if(e<0||e-p.started>=CHALLENGE_TTL||w<0||w>MAX_WALL||!p.live.same(sample())||
               message==null||message.length()>800||signatureHex==null||!signatureHex.matches("[a-f0-9]{128}"))return null;
            String[] f=message.split("\\|",-1);if(f.length!=14)return null;
            long issued=Long.parseLong(f[12]), expires=Long.parseLong(f[13]);
            if(issued<0||issued>MAX_WALL-TTL||expires!=issued+TTL||issued>w||w>=expires||
               !message.equals(p.request.message(issued,expires)))return null;
            byte[] raw=new byte[64];for(int i=0;i<64;i++)raw[i]=(byte)Integer.parseInt(signatureHex.substring(2*i,2*i+2),16);
            Signature check=Signature.getInstance("SHA256withECDSA");check.initVerify(key);
            check.update(message.getBytes(StandardCharsets.UTF_8));
            if(!check.verify(der(raw)))return null;
            long deadline=e+(expires-w);
            if(!p.live.same(sample())||generation!=gen)return null;
            long end=tick();
            if(end<0||end-p.started>=CHALLENGE_TTL||end>=deadline||generation!=gen||
               (p.renewal!=null&&(grant!=p.renewal||end>=p.renewal.deadline)))return null;
            grant=new Grant(p.live,p.request,deadline);return grant;
        }catch(GeneralSecurityException|RuntimeException failure){return null;}
    }
    private static byte[] integer(byte[] raw,int start) {
        int i=start;while(i<start+31&&raw[i]==0)i++;
        int n=start+32-i, padding=raw[i]<0?1:0;byte[] out=new byte[2+n+padding];
        out[0]=2;out[1]=(byte)(n+padding);System.arraycopy(raw,i,out,2+padding,n);return out;
    }
    private static byte[] der(byte[] raw) {
        byte[] r=integer(raw,0),s=integer(raw,32),out=new byte[2+r.length+s.length];
        out[0]=0x30;out[1]=(byte)(r.length+s.length);System.arraycopy(r,0,out,2,r.length);System.arraycopy(s,0,out,2+r.length,s.length);return out;
    }
    public synchronized Grant current(){
        long e=tick();Grant g=grant;
        if(g==null||e<0)return null;
        if(e>=g.deadline||!g.live.same(sample())||grant!=g){grant=null;return null;}
        e=tick();if(e<0||e>=g.deadline||grant!=g){grant=null;return null;}
        return g;
    }
}
