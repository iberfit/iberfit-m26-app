package cl.iberfit.m26.phone

import cl.iberfit.m26.wear.experience.WearPhoneLink
import cl.iberfit.m26.wear.experience.WearPhoneCommandGate
import java.util.UUID

/** Native-only adapter; no session token or consent is persisted here.
 * The existing verifier must receive a new signed receipt before expiry.
 * The host independently owns the account/session and device consent fence. */
internal class WearRenewingAccountProof(private val verifier:Connected360NativeAccountBinding,
    receipt:Connected360NativeAccountBinding.Lease,private val lifecycleCurrent:()->Boolean){
    private var receipt:Connected360NativeAccountBinding.Lease?=receipt.takeIf{verifier.isCurrent(it)}
    private val proof=WearPhoneLink.Proof(WearPhoneCommandGate.Scope(receipt.ownerId,receipt.clientId,receipt.projectRef),UUID.randomUUID().toString())
    @Synchronized fun retire(){receipt=null}
    @Synchronized fun current():WearPhoneLink.Proof?{
        val previous=receipt?:return null
        val next=runCatching{if(lifecycleCurrent())verifier.currentLinkReceipt(previous) else null}.getOrNull()
        if(next==null){retire();return null}
        receipt=next
        // The lifecycle callback is independent of the transport heartbeat.
        if(!runCatching(lifecycleCurrent).getOrDefault(false)||!verifier.isCurrent(next)){retire();return null}
        return proof
    }
}
