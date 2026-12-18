package cl.iberfit.m26.phone

import cl.iberfit.m26.wear.experience.WearAccountProofWire
import cl.iberfit.m26.wear.experience.WearStartIntent
import java.util.concurrent.atomic.AtomicBoolean

/** Native-only immutable selection after consuming a verified offer on the
 * session worker. It is NOT a capture grant. The Activity must confirm the
 * actual user gesture and the original verifier must admit a signed grant. */
internal class WearNativeStartApproval internal constructor(
    val account:WearAccountProofWire.Account,val offer:WearStartIntent.Offer,
){
    private val used=AtomicBoolean(false)
    private val revoked=AtomicBoolean(false)
    val workoutId get()=offer.request.workout
    val peer get()=offer.link.peer
    val channel get()=offer.link.channel
    val sport get()=offer.request.sport
    @Synchronized fun revoke(){revoked.set(true)}
    private fun inTime(now:Long)=now>=offer.began&&now-offer.began<WearStartIntent.TTL
    /** Claim after native foreground confirmation; do not infer a gesture from
     * a Data Layer message or from visibility alone. No retry after a claim. */
    @Synchronized fun claim(now:Long,selected:String?):Boolean =
        if(revoked.get()||selected!=peer||!inTime(now)){revoked.set(true);false}
        else used.compareAndSet(false,true)
    /** The original challenge and capture acceptance must independently match
     * a fresh signed lease. No token transfer and no background service bypass. */
    @Synchronized fun matches(now:Long,selected:String?,receipt:Connected360NativeAccountBinding.Lease):Boolean =
        (used.get()&&!revoked.get()&&inTime(now)&&selected==peer&&receipt.projectRef==WearAccountProofWire.PROJECT&&
            receipt.ownerId==account.owner&&receipt.clientId==account.client&&receipt.sessionId==account.session).also{if(!it)revoked.set(true)}
}
