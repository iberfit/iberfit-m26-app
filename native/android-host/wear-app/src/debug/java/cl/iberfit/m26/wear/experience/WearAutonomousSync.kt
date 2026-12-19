package cl.iberfit.m26.wear.experience

import cl.iberfit.nativebridge.wear.IBERFITWearCaptureLease

/** Serialized disk/network worker, one in-flight call, event-driven retries.
 * Host supplies fresh scoped authority, device key, and positive native idle
 * proof including absence of a pending start. Never use a peer ACK as receipt. */
internal class WearAutonomousSync(private val scope:WearPhoneCommandGate.Scope,private val device:String,
    private val journal:WearAutonomousStore,private val outbox:WearAutonomousOutbox,
    private val replay:WearExclusiveCapture.ReplayFence,private val lease:IBERFITWearCaptureLease,
    private val issuer:WearExclusiveCapture.Verifier,private val deviceVerifier:WearAutonomousTransfer.Verifier,
    private val receiptVerifier:WearAutonomousTransfer.Verifier,private val current:()->Boolean,
    private val elapsed:()->Long) {
    init{require(journal.owns(scope))}
    enum class Result { EMPTY, NEEDS_RECOVERY, OFFLINE, RETRY_LATER, PENDING, CONFIRMED, BLOCKED }
    private var nextAttempt=0L;private var failures=0;private var last=0L;private var running=false
    private fun guard()=check(current()){"WX_SYNC_AUTHORITY"}
    private fun scoped(e:WearExclusiveCapture.Envelope):WearExclusiveCapture.Claims {
        val c=WearAutonomousTransfer.claims(e,issuer);require(c.request.scope==scope&&c.request.device==device&&c.request.side==WearExclusiveCapture.Side.WATCH);return c
    }
    /** Mandatory before the host calls workout.start. No start on uncertainty.
     * The original signed envelope is retained even if the process dies. */
    @Synchronized fun bindBeforeStart(e:WearExclusiveCapture.Envelope,grant:WearExclusiveCapture.Grant){
        guard();val c=scoped(e);require(c==grant.claims);check(!running);outbox.bind(e);guard()
    }
    @Synchronized fun start(e:WearExclusiveCapture.Envelope,grant:WearExclusiveCapture.Grant,workout:WearAutonomousWorkout,gesture:()->Boolean):Boolean {
        if(!current()||!gesture()||running)return false
        bindBeforeStart(e,grant);val admission=WearExclusiveWatchAdmission(grant)
        // Workout acquires the shared lease before calling consume. Re-read
        // the slot there: an already-returned bind must not cross a latch.
        val guarded=object:WearAutonomousWorkout.Admission{
            override fun consume(a:WearAutonomousWorkout.Assignment):Boolean {
                if(outbox.state()!=WearAutonomousOutbox.State(slot=WearAutonomousOutbox.Slot(e)))return false
                return admission.consume(a)
            }
            override fun active(a:WearAutonomousWorkout.Assignment)=admission.active(a)
        }
        return workout.start(admission.assignment(),guarded,gesture)
    }
    /** Host holds same process lease and must retire every live admission for
     * these exact claims (or prove all are absent after process death).
     * Missing end time, interrupted/never-started records are retained. */
    @Synchronized fun sealFinished(confirmedIdle:()->Boolean,retireExact:(WearExclusiveCapture.Claims)->Boolean,sign:(String)->WearAutonomousTransfer.Signed):Boolean {
        guard();check(!running);val s=outbox.snapshot()?:return false;val c=scoped(s.grant)
        if(s.closing)return false
        if(s.payload!=null){s.payload.validate(issuer,deviceVerifier);return true}
        val owner=Any();if(!lease.acquire(owner))return false
        try {
            guard();val fence=replay as? WearBoundRecovery.Fence
            if(!confirmedIdle()||!(replay.owns(c)||fence?.retiredExact(c)==true))return false
            val j=journal.snapshot();if(j.current!=null)return false
            val r=j.history.singleOrNull{it.id==c.request.activity}?:return false
            if(r.endedEpochMs==null)return false
            if(!retireExact(c)||!confirmedIdle())return false
            // New native runtime uses durable retirement even for normal finish.
            // Legacy fixture fences retain the previous ownership contract.
            if(fence!=null){if(!fence.retireExact(c)||!fence.retiredExact(c))return false}
            else if(!replay.owns(c))return false
            guard();val p=WearAutonomousTransfer.make(s.grant,r,sign);p.validate(issuer,deviceVerifier)
            check(journal.snapshot()==j&&confirmedIdle()&&(fence?.retiredExact(c)?:replay.owns(c)));guard();outbox.ready(s,p);guard();return true
        }finally{lease.release(owner)}
    }
    /** Explicit non-completion path. A bound authorization is retired on
     * disk, not just in one Grant object. The shared native lease prevents
     * a still-active or pending exercise from crossing the recovery latch. */
    @Synchronized fun sealBoundRecovery(confirmedIdle:()->Boolean,
        retireLocal:(WearExclusiveCapture.Claims)->Boolean,
        sign:(String)->WearAutonomousTransfer.Signed):WearBoundRecovery.Payload? {
        guard();if(running)return null
        val fence=replay as? WearBoundRecovery.Fence?:return null
        val owner=Any();if(!lease.acquire(owner))return null
        try{
            guard();if(!confirmedIdle())return null
            var s=outbox.snapshot()?:return null;val c=scoped(s.grant)
            if(s.payload!=null||s.ack!=null)return null
            val j=journal.snapshot()
            s.recovery?.let{p->
                p.validate(issuer,deviceVerifier)
                if(!s.closing||!fence.retiredExact(c)||!confirmedIdle())return null
                if(j!=p.journalValue()&&!(s.recoveryAck!=null&&j==cl.iberfit.m26.phone.Connected360AthleticQaCodec.Journal()))return null
                return p
            }
            val k=runCatching{WearBoundRecovery.requireMatches(j,c)}.getOrNull()?:return null
            // A nonempty checkpoint must have consumed this exact fence, or
            // a prior recovery attempt must already have retired that fence.
            if(k!=WearBoundRecovery.Kind.NO_CHECKPOINT&&!fence.owns(c)&&!fence.retiredExact(c))return null
            if(!retireLocal(c)||!confirmedIdle())return null
            outbox.latchRecovery(s);s=checkNotNull(outbox.snapshot())
            if(!fence.retireExact(c)||!fence.retiredExact(c)||!confirmedIdle()||journal.snapshot()!=j)return null
            guard();val p=WearBoundRecovery.make(s.grant,j,sign);p.validate(issuer,deviceVerifier)
            check(fence.retiredExact(c)&&confirmedIdle()&&journal.snapshot()==j)
            guard();outbox.sealRecovery(s,p);guard();return p
        }finally{lease.release(owner)}
    }
    /** The ACK is encrypted first; prune exact checkpoint only after verified
     * server archival. Crashes on either side of prune are retryable. */
    @Synchronized fun applyBoundRecovery(expected:WearBoundRecovery.Payload,reply:WearAutonomousTransfer.Signed?,
        confirmedIdle:()->Boolean):Boolean {
        guard();if(running)return false
        val fence=replay as? WearBoundRecovery.Fence?:return false
        val owner=Any();if(!lease.acquire(owner))return false
        try{
            var s=outbox.snapshot()?:return false
            if(!s.closing||s.recovery!=expected)return false
            val c=expected.validate(issuer,deviceVerifier);scoped(s.grant)
            if(!fence.retiredExact(c)||!confirmedIdle())return false
            if(s.recoveryAck==null){
                val received=reply?:return false
                val receipt=runCatching{WearBoundRecovery.Receipt.verify(expected,received,receiptVerifier)}.getOrNull()?:return false
                if(journal.snapshot()!=expected.journalValue())return false
                guard();outbox.ackRecovery(s,receipt);s=checkNotNull(outbox.snapshot())
            }
            val receipt=WearBoundRecovery.Receipt.verify(expected,checkNotNull(s.recoveryAck),receiptVerifier)
            guard();if(!fence.retiredExact(c)||!confirmedIdle())return false
            journal.archiveRecovery(receipt);guard()
            outbox.clearRecovery(s,receipt){journal.snapshot()==cl.iberfit.m26.phone.Connected360AthleticQaCodec.Journal()&&confirmedIdle()&&fence.retiredExact(c)}
            guard();return true
        }finally{lease.release(owner)}
    }
    /** Separate disk planning from transport. Service owns the in-flight
     * operation token and timeout. No network runs on the sensor/disk lane. */
    data class Plan(val result:Result,val payload:WearAutonomousTransfer.Payload?=null,val acknowledged:Boolean=false)
    @Synchronized fun plan(online:Boolean):Plan {
        if(!current()||running)return Plan(Result.BLOCKED)
        return try {
            val state=outbox.state();val s=state.slot?:return Plan(if(state.intent!=null)Result.NEEDS_RECOVERY else Result.EMPTY)
            scoped(s.grant);if(s.closing)return Plan(Result.NEEDS_RECOVERY)
            val p=s.payload?:return Plan(Result.NEEDS_RECOVERY);p.validate(issuer,deviceVerifier)
            if(s.ack!=null)return Plan(Result.PENDING,p,true)
            if(!online)return Plan(Result.OFFLINE)
            val now=elapsed();if(now<last||now<0)return Plan(Result.BLOCKED);last=now
            if(now<nextAttempt)return Plan(Result.RETRY_LATER)
            Plan(Result.PENDING,p)
        }catch(_:Exception){Plan(Result.BLOCKED)}
    }
    /** Only the exact stored payload can be settled. A verified receipt can
     * be applied even when network has just disappeared. */
    @Synchronized fun settle(expected:WearAutonomousTransfer.Payload,received:WearAutonomousTransfer.Signed?):Result {
        if(!current()||running)return Result.BLOCKED
        try{
            var s=outbox.snapshot()?:return Result.BLOCKED;scoped(s.grant)
            if(s.closing||s.payload!=expected)return Result.BLOCKED
            expected.validate(issuer,deviceVerifier)
            if(s.ack==null){
                val now=elapsed();if(now<last||now<0)return Result.BLOCKED;last=now
                val receipt=received?.let{runCatching{WearAutonomousTransfer.Receipt.verify(expected,it,receiptVerifier)}.getOrNull()}
                if(receipt==null){failures=(failures+1).coerceAtMost(7);val delay=(1000L shl failures).coerceAtMost(120000L);nextAttempt=now.coerceAtMost(Long.MAX_VALUE-delay)+delay;return Result.PENDING}
                guard();outbox.acknowledge(s,receipt);s=checkNotNull(outbox.snapshot())
            }
            val receipt=WearAutonomousTransfer.Receipt.verify(expected,checkNotNull(s.ack),receiptVerifier)
            guard();journal.archive(receipt);guard()
            outbox.clear(s,receipt){val j=journal.snapshot();j.current?.id!=expected.recordValue().id&&j.history.none{it.id==expected.recordValue().id}}
            failures=0;nextAttempt=0;return Result.CONFIRMED
        }catch(_:Exception){return Result.BLOCKED}
    }
    /** Historical synchronous wrapper for existing tests/callers. Native owner
     * must use plan/settle; no socket work on its disk lane. */
    @Synchronized fun sweep(online:()->Boolean,send:(WearAutonomousTransfer.Payload)->WearAutonomousTransfer.Signed?):Result {
        val p=plan(runCatching(online).getOrDefault(false));val payload=p.payload?:return p.result
        if(p.acknowledged)return settle(payload,null)
        running=true
        val received=try{runCatching{send(payload)}.getOrNull()}finally{running=false}
        return settle(payload,received)
    }
}
