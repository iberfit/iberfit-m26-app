package cl.iberfit.m26.wear

import cl.iberfit.m26.wear.experience.WearAccountProofWire
import java.security.MessageDigest

/** Persistent local consent is for a selected phone and exact account/client,
 * not a prior session or proof. Never use this fingerprint as authentication. */
internal object WearAccountConsentFingerprint {
    fun of(peer:String,a:WearAccountProofWire.Account):String {
        require(peer.isNotBlank()&&peer.length<=200&&peer.none(Char::isISOControl))
        val seed="IBERFIT|wear-consent|v1|${WearAccountProofWire.PROJECT}|${peer.length}:$peer|${a.owner}|${a.client}"
        return MessageDigest.getInstance("SHA-256").digest(seed.toByteArray(Charsets.UTF_8))
            .joinToString(""){"%02x".format(it.toInt() and 255)}
    }
}
