package cl.iberfit.m26.phone

import cl.iberfit.m26.wear.experience.WearExclusiveCapture as E
import cl.iberfit.m26.wear.experience.WearPhoneCommandGate as G
import cl.iberfit.m26.wear.experience.WearAutonomousTransfer as T
import cl.iberfit.m26.wear.experience.WearUnstartedRecovery as U
import cl.iberfit.m26.wear.experience.WearBoundRecovery as B
import cl.iberfit.m26.wear.experience.WearExclusiveReplayStore

/** One terminal decision per original native activity. Caller holds the original
 * global physical lease and fresh account/consent authority throughout each disk
 * operation. Positive idle includes no queued or pending registration. Original
 * spool reader returns null ONLY for proven absent storage; corruption throws.
 * No network or deletion here. */
internal class WearPhoneRecoveryProtocol(
    private val lease:Connected360NativeAccountBinding.Lease,private val device:String,private val activity:String,
    private val ledger:WearPhoneRecoveryLedger,private val fence:WearExclusiveReplayStore,
    private val issuer:E.Verifier,private val deviceVerifier:T.Verifier,private val receiptVerifier:T.Verifier,
    private val current:()->Boolean,private val idle:()->Boolean,
    private val readOriginal:()->Connected360AthleticQaCodec.Journal?,private val sign:(String)->T.Signed
) {
    private val scope=G.Scope(lease.ownerId,lease.clientId,lease.projectRef)
    private fun guard()=check(current()&&idle()){"WX_PHONE_RECOVERY_AUTHORITY"}
    private fun bytes(s:String)=s.toByteArray(Charsets.US_ASCII)
    private fun split(raw:ByteArray):List<String> {
        require(raw.all{it.toInt() in 33..126||it.toInt()==10})
        return try{raw.toString(Charsets.US_ASCII).split('\n').also{require(it.size==2)}}finally{raw.fill(0)}
    }
    private fun scoped(r:E.Request) { require(r.scope==scope&&r.device==device&&r.activity==activity&&r.side==E.Side.PHONE) }
    private data class Intent(val raw:ByteArray,val request:E.Request,val duration:Long)
    private fun intent():Intent {
        val raw=checkNotNull(ledger.readIntent());val f=split(raw.copyOf());val m=f[0].split('|')
        require(m.size==11&&m[0]=="IBERFIT_CAPTURE_RESERVE_REQUEST_V1")
        val r=E.Request(G.Scope(m[2],m[3],m[1]),m[4],m[5],E.Side.valueOf(m[6]),m[7],G.Sport.valueOf(m[8]),m[9])
        scoped(r);val d=m[10].toLong()
        deviceVerifier.verify(T.Signed(f[0],f[1]),WearPhoneReservationBinding.reservationMessage(r,d))
        return Intent(raw,r,d)
    }
    private data class Bound(val raw:ByteArray,val envelope:E.Envelope,val claims:E.Claims)
    private fun bound(i:Intent):Bound {
        val raw=checkNotNull(ledger.readGrant());val v=split(raw.copyOf());val e=E.Envelope(v[0],v[1]);val c=issuer.verify(e,i.request)
        require(c.request==i.request&&c.expires-c.issued==i.duration);return Bound(raw,e,c)
    }
    private fun storedSignature(terminal:String):T.Signed {
        val raw=ledger.sealProof(bytes(terminal)){
            guard();val s=sign(terminal);deviceVerifier.verify(s,terminal);bytes(s.message+"\n"+s.signature)
        }
        val v=split(raw);val s=T.Signed(v[0],v[1]);deviceVerifier.verify(s,terminal);guard();return s
    }
    fun cancelUnstarted():U.Proof {
        guard();val i=intent();val absent=readOriginal()==null
        check(ledger.readGrant()==null&&absent)
        val terminal=U.terminal(i.request)
        // No disk-lane callback under ledger lock: original global sensor
        // lease is held by caller; the grant-absence check prevents crossing.
        check(ledger.latchCancel(i.raw,bytes(terminal),{current()&&idle()},{absent}))
        guard();check(ledger.readGrant()==null&&readOriginal()==null)
        return U.Proof(i.request,storedSignature(terminal)).also{it.verify(deviceVerifier)}
    }
    /** Handles never-started bound grant, paused/running checkpoint and
     * FINISHED without valid end. Never synthesize end/date or mark completed. */
    fun recoverBound():B.Payload {
        guard();val i=intent();val b=bound(i);val original=readOriginal();val j=original?:Connected360AthleticQaCodec.Journal()
        val k=B.requireMatches(j,b.claims)
        if(k!=B.Kind.NO_CHECKPOINT)check(fence.owns(b.claims)||fence.retiredExact(b.claims))
        val wire=T.encode(Connected360AthleticQaCodec.encode(j))
        val terminal=B.terminal(b.envelope,wire,k)
        check(ledger.latchBound(b.raw,bytes(terminal)){current()&&idle()})
        guard();check(readOriginal()==original)
        check(fence.retireExact(b.claims)&&fence.retiredExact(b.claims))
        guard();check(readOriginal()==original)
        val p=B.Payload(b.envelope,wire,k,storedSignature(terminal));p.validate(issuer,deviceVerifier)
        check(readOriginal()==original&&fence.retiredExact(b.claims));guard();return p
    }
    fun sealCompleted():T.Payload {
        guard();val b=bound(intent());val j=checkNotNull(readOriginal());val r=j.history.single()
        check(j.current==null&&r.id==activity&&r.sport.name==b.claims.request.sport.name&&r.endedEpochMs!=null)
        check(fence.owns(b.claims)||fence.retiredExact(b.claims))
        val wire=T.encode(Connected360AthleticQaCodec.encode(j))
        val terminal="IBERFIT_PHONE_TERMINAL_V1|${T.digest(b.envelope.message)}|${T.digest(wire)}|STOPPED_RETIRED_FINISHED"
        check(ledger.latchBound(b.raw,bytes(terminal)){current()&&idle()})
        guard();check(readOriginal()==j&&fence.retireExact(b.claims)&&fence.retiredExact(b.claims))
        val p=T.Payload(b.envelope,wire,storedSignature(terminal));p.validate(issuer,deviceVerifier)
        check(readOriginal()==j&&fence.retiredExact(b.claims));guard();return p
    }
    /** Once proof is durable, retries do not require a live grant or the old
     * fence to remain the current high-water mark. A later reservation may
     * exist after the server committed but its response was lost. Re-read
     * original source and validate exact persisted proof; never sign here. */
    sealed class Pending {
        data class Cancel(val proof:U.Proof):Pending()
        data class Recovery(val payload:B.Payload):Pending()
        data class Completed(val payload:T.Payload):Pending()
    }
    fun pending():Pending? {
        check(current())
        val raw=ledger.readProof()?:return null
        val v=split(raw);val signed=T.Signed(v[0],v[1])
        deviceVerifier.verify(signed,signed.message)
        check(ledger.readLatch()?.contentEquals(bytes(signed.message))==true)
        val i=intent()
        if(signed.message==U.terminal(i.request)){
            check(ledger.readGrant()==null&&readOriginal()==null&&current())
            return Pending.Cancel(U.Proof(i.request,signed).also{it.verify(deviceVerifier)})
        }
        val b=bound(i);val original=readOriginal();val j=original?:Connected360AthleticQaCodec.Journal()
        val wire=T.encode(Connected360AthleticQaCodec.encode(j))
        val result=if(j.current==null&&j.history.singleOrNull()?.endedEpochMs!=null){
            val p=T.Payload(b.envelope,wire,signed);p.validate(issuer,deviceVerifier);Pending.Completed(p)
        }else{
            val k=B.requireMatches(j,b.claims)
            val p=B.Payload(b.envelope,wire,k,signed);p.validate(issuer,deviceVerifier);Pending.Recovery(p)
        }
        check(current()&&readOriginal()==original)
        return result
    }
    /** The independent receipt is durably stored only for exact existing signed
     * terminal. Randomized retry signatures do not replace earlier evidence.
     * Host must verify archive visibility before ever considering cleanup. */
    private fun settle(terminal:T.Signed,expected:String,received:T.Signed?):Boolean {
        check(current());deviceVerifier.verify(terminal,terminal.message)
        check(ledger.readLatch()?.contentEquals(bytes(terminal.message))==true)
        val expectedProof=bytes(terminal.message+"\n"+terminal.signature)
        check(ledger.readProof()?.contentEquals(expectedProof)==true)
        val old=ledger.readReceipt()
        if(old!=null){val v=split(old);receiptVerifier.verify(T.Signed(v[0],v[1]),expected);return current()}
        val r=received?:return false;receiptVerifier.verify(r,expected)
        val v=split(ledger.rememberReceipt(bytes(terminal.message),bytes(r.message+"\n"+r.signature)))
        receiptVerifier.verify(T.Signed(v[0],v[1]),expected);return current()
    }
    fun settled(p:U.Proof,received:T.Signed?=null):Boolean {
        scoped(p.request);p.verify(deviceVerifier);return settle(p.signed,U.receipt(p.request),received)
    }
    fun settled(p:B.Payload,received:T.Signed?=null):Boolean {
        scoped(p.validate(issuer,deviceVerifier).request);return settle(p.terminal,p.expectedReceipt(),received)
    }
    fun settled(p:T.Payload,received:T.Signed?=null):Boolean {
        scoped(p.validate(issuer,deviceVerifier).request);return settle(p.terminal,p.expectedReceipt(),received)
    }
}
