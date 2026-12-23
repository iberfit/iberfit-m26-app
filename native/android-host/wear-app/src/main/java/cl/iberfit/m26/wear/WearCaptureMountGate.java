package cl.iberfit.m26.wear;

import java.util.UUID;

/** One process-wide mount gate, in addition to the original Health Services
 * capture lease. A gesture may reserve the service before it is created;
 * a consumed reservation never expires into legacy admission. */
public final class WearCaptureMountGate {
    public enum State { IDLE, REQUESTED, MOUNTED, RETIRING, QUARANTINED }
    private State state=State.IDLE;
    private Object visible, service;
    private boolean nativeAdmitted;
    private String ticket;
    private long began,last=-1;
    private static final long TTL=5000;
    private boolean time(long now){
        if(now<0||now<last){quarantine();return false;}
        last=now;
        if(state==State.REQUESTED&&now-began>=TTL) reset();
        return true;
    }
    private void reset(){state=State.IDLE;visible=null;service=null;ticket=null;nativeAdmitted=false;}
    private void quarantine(){state=State.QUARANTINED;visible=null;ticket=null;}
    public synchronized State state(long now){time(now);return state;}
    public synchronized boolean legacyAllowed(long now){return time(now)&&state==State.IDLE;}
    public synchronized String request(Object view,boolean legacyBusy,long now){
        if(!time(now)||state!=State.IDLE||view==null||legacyBusy)return null;
        visible=view;ticket=UUID.randomUUID().toString();began=now;state=State.REQUESTED;return ticket;
    }
    public synchronized boolean cancel(Object view,String token,long now){
        if(!time(now)||state!=State.REQUESTED||view==null||visible!=view||!ticket.equals(token))return false;
        reset();return true;
    }
    public synchronized boolean claim(Object view,String token,Object owner,boolean verified,boolean legacyBusy,long now){
        if(!time(now)||state!=State.REQUESTED||view==null||visible!=view||owner==null||!ticket.equals(token)||!verified||legacyBusy)return false;
        visible=null;ticket=null;service=owner;state=State.MOUNTED;return true;
    }
    /** Before the first native-owner construction/admission, failure to
     * promote the Service is safe to unwind: no native operation was allowed. */
    public synchronized boolean admitNativeOwner(Object owner){
        if(state!=State.MOUNTED||owner==null||service!=owner||nativeAdmitted)return false;
        nativeAdmitted=true;return true;
    }
    public synchronized boolean abortBeforeNativeOwner(Object owner){
        if(state!=State.MOUNTED||owner==null||service!=owner||nativeAdmitted)return false;
        reset();return true;
    }
    public synchronized boolean owns(Object owner){return owner!=null&&service==owner&&(state==State.MOUNTED||state==State.RETIRING);}
    public synchronized boolean retire(Object owner){
        if(!owns(owner))return false;
        state=State.RETIRING;return true;
    }
    public synchronized boolean release(Object owner,boolean confirmedNativeIdle){
        if(state!=State.RETIRING||owner==null||service!=owner||!nativeAdmitted||!confirmedNativeIdle)return false;
        reset();return true;
    }
    /** Service destruction is not a physical sensor stop acknowledgement. */
    public synchronized void destroyed(Object owner){
        if(owner!=null&&service==owner&&state!=State.IDLE)quarantine();
    }
}
