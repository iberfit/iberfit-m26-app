package cl.iberfit.m26.wear.experience

import java.security.MessageDigest

/** V2 envelope for the existing link state machine. The digest binds the
 * frame to the independently verified account/session on each side. It is
 * NOT a signature/MAC or device attestation; selected Data Layer peer and
 * independently authorized consent remain mandatory. No raw account IDs. */
object WearBoundLinkWire {
    const val REQUEST_PATH="/iberfit/link/v2/request"
    const val REPLY_PATH="/iberfit/link/v2/reply"
    const val MAX_BYTES=WearLinkWire.MAX_BYTES+69
    private fun tag(raw:ByteArray,a:WearAccountProofWire.Account):ByteArray {
        val md=MessageDigest.getInstance("SHA-256")
        md.update("IBERFIT|link-context|v2|${WearAccountProofWire.PROJECT}|${a.owner}|${a.client}|${a.session}|".toByteArray(Charsets.US_ASCII))
        return md.digest(raw)
    }
    fun wrap(raw:ByteArray,a:WearAccountProofWire.Account):ByteArray?=runCatching {
        requireNotNull(WearLinkWire.decode(raw));raw+"|${WearAccountProofWire.hex(tag(raw,a))}".toByteArray(Charsets.US_ASCII)
    }.getOrNull()
    private fun parts(raw:ByteArray):Pair<ByteArray,String>?=runCatching {
        require(raw.size in 66..MAX_BYTES&&raw.all{it.toInt() in 33..126})
        val i=raw.size-65;require(raw[i]==124.toByte());val body=raw.copyOfRange(0,i)
        val t=raw.copyOfRange(i+1,raw.size).toString(Charsets.US_ASCII)
        require(WearAccountProofWire.hex64.matches(t));requireNotNull(WearLinkWire.decode(body));body to t
    }.getOrNull()
    fun direction(raw:ByteArray):Boolean?=parts(raw)?.first?.let{WearLinkWire.decode(it)}?.let(WearLinkWire::request)
    fun unwrap(raw:ByteArray,a:WearAccountProofWire.Account):ByteArray? {
        val (body,t)=parts(raw)?:return null
        return body.takeIf{MessageDigest.isEqual(WearAccountProofWire.hex(tag(body,a)).toByteArray(Charsets.US_ASCII),t.toByteArray(Charsets.US_ASCII))}
    }
}
