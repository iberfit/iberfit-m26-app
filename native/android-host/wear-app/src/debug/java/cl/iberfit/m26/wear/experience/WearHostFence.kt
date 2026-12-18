package cl.iberfit.m26.wear.experience

/** UI authority fence, not authentication. The native host must bind only a
 * verified account lease, revoke on authority changes, and recheck on dispatch.
 * All calls confined to the main thread. No disk, timers, network or sensors. */
class WearHostFence(private val maxAgeMs:Long=MAX_AGE_MS) {
    init { require(maxAgeMs in 1..MAX_AGE_MS) }
    data class Authority(val scope:String,val lease:String) {
        init { require(scope.isNotBlank()&&scope.length<=200&&lease.isNotBlank()&&lease.length<=200) }
    }
    // Identity comparison rejects copied tickets and callbacks from another host.
    class Ticket internal constructor(internal val authority:Authority, internal val epoch:Long)
    private var authority:Authority?=null
    private var foreground=false
    private var epoch=0L
    private var ticket:Ticket?=null
    private var receivedAt:Long?=null
    private var latestRevision=-1L
    private var latestObserved=-1L
    private var closed=false
    fun bind(next:Authority?):Boolean {
        if(closed||authority==next)return false
        authority=next;latestRevision=-1;latestObserved=-1;invalidate();return true
    }
    fun visible(value:Boolean) {
        if(closed||foreground==value)return
        foreground=value;invalidate()
    }
    private fun invalidate(){epoch++;ticket=null;receivedAt=null}
    fun acquire():Ticket? {
        val a=authority?:return null
        if(closed||!foreground)return null
        return ticket?:Ticket(a,epoch).also{ticket=it}
    }
    fun accepts(t:Ticket,input:WearNavigator.Input,observedAt:Long,now:Long):Boolean {
        if(closed||!foreground||ticket!==t||t.epoch!=epoch||authority!=t.authority||input.scope!=t.authority.scope||now<0||observedAt !in 0..now||now-observedAt>maxAgeMs||observedAt<latestObserved||input.revision<=latestRevision)return false
        val before=receivedAt
        if(before!=null&&now<before)return false
        latestRevision=input.revision;latestObserved=observedAt;receivedAt=observedAt;return true
    }
    enum class Outcome { APPLIED, REJECTED, UNKNOWN }
    fun valid(t:Ticket,now:Long):Boolean = ticket===t&&fresh(now)
    fun fresh(now:Long):Boolean {
        val at=receivedAt?:return false
        return !closed&&foreground&&authority!=null&&now>=at&&now-at<=maxAgeMs
    }
    fun nextWake(now:Long,pulse:WearExperience.Pulse?):Long? {
        if(!fresh(now))return null
        val at=checkNotNull(receivedAt)
        val authorityDelay=maxAgeMs-(now-at)+1
        val pulseDelay=pulse?.receivedElapsedMs?.takeIf{it in 0..now&&now-it<=PULSE_AGE_MS}?.let{PULSE_AGE_MS-(now-it)+1}
        return minOf(authorityDelay,pulseDelay?:authorityDelay)
    }
    fun close(){closed=true;foreground=false;authority=null;invalidate()}
    companion object { const val MAX_AGE_MS=30_000L; const val PULSE_AGE_MS=10_000L }
}
