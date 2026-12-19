package cl.iberfit.m26.phone

import cl.iberfit.m26.wear.experience.WearPhoneLink
import java.util.function.LongSupplier

/**
 * Native composition adapter; deliberately not registered in an Activity or WebView.
 * Scope source must be the original private occurrence reader, bound to the
 * current native document/account and explicit foreground consent.
 *
 * Never invoke the authority while holding a verifier/link lifecycle lock.
 * On lifecycle loss call retire promptly, including logout/document/peer changes.
 */
internal class WearGuidedPhoneAuthorityHost(
    verifier: Connected360NativeAccountBinding,
    seed: Connected360NativeAccountBinding.Lease,
    link: WearPhoneLink,
    selectVerifiedScope: () -> WearGuidedAuthority.Scope?,
    eligible: () -> Boolean,
    spkiBase64: String,
    pinnedSha256: String,
    wallMs: () -> Long,
    elapsedMs: () -> Long,
) {
    val authority = WearGuidedAuthority(spkiBase64, pinnedSha256, WearGuidedAuthority.Source {
        if (!eligible()) return@Source null
        val account = verifier.currentLinkReceipt(seed) ?: return@Source null
        val binding = link.binding() ?: return@Source null
        val scope = selectVerifiedScope() ?: return@Source null
        if (binding.scope.project != account.projectRef || binding.scope.account != account.ownerId ||
            binding.scope.client != account.clientId || scope.accountId != account.ownerId ||
            scope.clientId != account.clientId || verifier.currentLinkReceipt(seed) == null ||
            link.binding() != binding || selectVerifiedScope() != scope || !eligible()) return@Source null
        WearGuidedAuthority.Live(account.projectRef, scope, account.sessionId, account.continuity,
            binding.channel, binding.peer, binding.lease)
    }, LongSupplier { wallMs() }, LongSupplier { elapsedMs() })
    // Exact wire body for the existing authenticated issuer caller. No access
    // token is exported by this adapter and no request can be created by Wear.
    fun issuerBody(request: WearGuidedAuthority.Request): Map<String, String> = mapOf(
        "operation" to "guided-authority",
        "accountId" to request.scope.accountId,
        "clientId" to request.scope.clientId,
        "authSession" to request.authSession,
        "occurrenceId" to request.scope.occurrenceId,
        "sessionId" to request.scope.sessionId,
        "executionId" to request.scope.executionId,
        "channel" to request.channel,
        "peerHash" to request.peerHash,
        "bindingId" to request.bindingId,
        "nonce" to request.nonce,
    )
    fun retire() = authority.retire()
}
