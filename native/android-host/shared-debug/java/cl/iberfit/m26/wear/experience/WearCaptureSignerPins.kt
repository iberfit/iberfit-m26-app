package cl.iberfit.m26.wear.experience

import java.util.Base64

/** Shared DEBUG-only trust root. No network-supplied signing key or token.
 * Both independent P-256 verifiers must validate or neither is returned. */
internal class WearCaptureSignerPins private constructor(
    val issuer:WearExclusiveCapture.Verifier,
    val receipt:WearAutonomousTransfer.Verifier
) {
    companion object {
        fun load(grantSpki:String,grantPin:String,receiptSpki:String,receiptPin:String):WearCaptureSignerPins?=runCatching {
            require(grantPin.matches(Regex("[a-f0-9]{64}"))&&receiptPin.matches(Regex("[a-f0-9]{64}"))&&grantPin!=receiptPin)
            fun bytes(s:String):ByteArray {
                require(s.length in 1..512)
                val raw=Base64.getDecoder().decode(s)
                require(Base64.getEncoder().encodeToString(raw)==s)
                return raw
            }
            val issuer=WearExclusiveCapture.Verifier.pinned(bytes(grantSpki),grantPin)
            val receipt=WearAutonomousTransfer.Verifier.pinned(bytes(receiptSpki),receiptPin)
            WearCaptureSignerPins(issuer,receipt)
        }.getOrNull()
    }
}
