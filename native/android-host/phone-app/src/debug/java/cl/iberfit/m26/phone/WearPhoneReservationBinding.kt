package cl.iberfit.m26.phone

import cl.iberfit.m26.wear.experience.WearExclusiveCapture as Exclusive
import cl.iberfit.m26.wear.experience.WearPhoneCommandGate as Gate
import cl.iberfit.m26.wear.experience.WearAutonomousTransfer as Transfer
import cl.iberfit.m26.wear.experience.WearExclusiveReplayStore

/** The exact verified PHONE reservation is durably bound before sensor start.
 * Never grant capture from a persisted envelope after a process restart.
 * Host must create store in its scoped no-backup directory with distinct Keystore
 * key purpose and a current independent account authority. */
internal class WearPhoneReservationBinding private constructor(
    private val envelope:Exclusive.Envelope,
    private val grant:Exclusive.Grant,
    private val issuer:Exclusive.Verifier,
    private val ledger:WearPhoneRecoveryLedger,
    private val fence:WearExclusiveReplayStore
) {
    private val claims=issuer.verify(envelope,grant.claims.request)
    init { require(claims==grant.claims&&claims.request.side==Exclusive.Side.PHONE) }
    private val scope=claims.request.scope
    private val admission=WearExclusivePhoneAdmission(grant)
    private val bytes=(envelope.message+"\n"+envelope.signature).toByteArray(Charsets.US_ASCII)
    private var consumed=false
    private var retired=false
    fun matches(lease:Connected360NativeAccountBinding.Lease,id:String,sport:Gate.Sport):Boolean =
        scope.project==lease.projectRef&&scope.account==lease.ownerId&&scope.client==lease.clientId&&
            claims.request.session==lease.sessionId&&claims.request.activity==id&&claims.request.sport==sport
    @Synchronized fun consume(lease:Connected360NativeAccountBinding.Lease,id:String,sport:Gate.Sport):Boolean {
        if(retired||consumed||!matches(lease,id,sport))return false
        consumed=true
        val ok=runCatching{ledger.consumeGrant(bytes){admission.consume(scope,id,sport)&&fence.owns(claims)&&admission.active(scope,id,sport)}}.getOrDefault(false)
        if(!ok){retired=true;admission.retire()}
        return ok
    }
    @Synchronized fun active():Boolean = !retired&&consumed&&admission.active(scope,claims.request.activity,claims.request.sport)&&runCatching{ledger.activeGrant(bytes)&&fence.owns(claims)}.getOrDefault(false)
    @Synchronized fun retire(){retired=true;admission.retire()}
    // All terminal paths use WearPhoneRecoveryProtocol with an independent
    // fresh account authority, common ledger latch and original spool readback.
    companion object {
        /** Existing native gesture worker: persist the signed request first,
         * then request a reservation via bounded authenticated transport.
         * Neither request nor envelope may be restored as a live Grant.
         * StoreFactory must provide distinct AAD scope/Keystore purpose. */
        fun reserveFor(legacy:Connected360OfflineCaptureAuthorization.Grant,sport:Gate.Sport,device:String,
            duration:Long,elapsed:()->Long,current:()->Boolean,gestureConfirmed:()->Boolean,
            ledger:WearPhoneRecoveryLedger,
            fence:WearExclusiveReplayStore,issuer:Exclusive.Verifier,deviceVerifier:Transfer.Verifier,
            sign:(String)->Transfer.Signed,
            send:(Exclusive.Request,Long,Transfer.Signed)->Exclusive.Envelope?):WearPhoneReservationBinding? {
            if(!current()||!gestureConfirmed()||!legacy.active())return null
            return try {
                val l=legacy.scope;val scope=Gate.Scope(l.ownerId,l.clientId,l.projectRef)
                val challenge=Exclusive.Challenge(scope,l.sessionId,device,Exclusive.Side.PHONE,legacy.workoutId,sport,elapsed,current)
                val message=reservationMessage(challenge.request,duration)
                val proof=sign(message);deviceVerifier.verify(proof,message)
                val intent=(message+"\n"+proof.signature).toByteArray(Charsets.US_ASCII)
                check(ledger.beginIntent(intent)&&current()&&legacy.active())
                val e=checkNotNull(send(challenge.request,duration,proof))
                val grant=challenge.accept(e,issuer,fence)
                check(grant.claims.expires-grant.claims.issued==duration)
                val result=WearPhoneReservationBinding(e,grant,issuer,ledger,fence)
                check(ledger.bindGrant(intent,result.bytes)&&current()&&legacy.active())
                check(legacy.bindExclusive(result,sport))
                result
            }catch(_:Exception){legacy.retire();null}
        }
        fun storageScope(scope:Gate.Scope,device:String,purpose:String="grant"):String {
            require(Regex("[0-9a-f]{64}").matches(device)&&purpose in setOf("grant","intent"))
            return Transfer.digest("IBERFIT|phone-reservation-scope|v1|${scope.project}|${scope.account}|${scope.client}|$device|$purpose")
        }
        /** P-256 enrolled device signs the exact domain/challenge and duration. */
        fun reservationMessage(r:Exclusive.Request,duration:Long):String {
            require(duration in 1L..Exclusive.MAX_DURATION)
            return (listOf("IBERFIT_CAPTURE_RESERVE_REQUEST_V1")+r.fields()+duration.toString()).joinToString("|")
        }
    }
}
