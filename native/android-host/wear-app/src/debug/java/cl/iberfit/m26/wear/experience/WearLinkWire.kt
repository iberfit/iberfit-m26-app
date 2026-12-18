package cl.iberfit.m26.wear.experience

import java.util.UUID

/** DEBUG candidate. Transport authenticates the selected node (metadata, same
 * package/signature); the phone independently verifies its account. Neither
 * nonce nor channel is a bearer credential. No identity or health data on wire.
 * Explicit native gestures arm both sides. No persistence of live authority. */
object WearLinkWire {
    const val REQUEST_PATH = "/iberfit/link/v1/request"
    const val REPLY_PATH = "/iberfit/link/v1/reply"
    const val MAX_BYTES = 256
    enum class Kind { HELLO, OFFER, CONFIRM, READY, RENEW, RENEWED }
    data class Frame(val kind: Kind, val nonce: String, val channel: String? = null, val sequence: Long? = null) {
        init {
            require(WearSportWire.uuid(nonce))
            require(if (kind in setOf(Kind.RENEW, Kind.RENEWED)) sequence != null && sequence in 1 until Long.MAX_VALUE else sequence == null)
            require(if (kind == Kind.HELLO) channel == null else channel != null && WearSportWire.uuid(channel) && channel != nonce)
        }
    }
    fun encode(f: Frame): ByteArray = (listOf("WL1", f.kind.name, f.nonce, f.channel ?: "-") + listOfNotNull(f.sequence?.toString())).joinToString("|").toByteArray(Charsets.US_ASCII)
    fun decode(raw: ByteArray): Frame? = runCatching {
        require(raw.size in 1..MAX_BYTES && raw.all { it.toInt() in 33..126 })
        val p = raw.toString(Charsets.US_ASCII).split('|'); require(p.size in 4..5 && p[0] == "WL1")
        val seq = p.getOrNull(4)?.let { require(it.matches(Regex("[1-9][0-9]{0,18}"))); it.toLong() }
        Frame(Kind.valueOf(p[1]), p[2], p[3].takeUnless { it == "-" }, seq)
    }.getOrNull()
    fun request(f: Frame) = f.kind in setOf(Kind.HELLO, Kind.CONFIRM, Kind.RENEW)
}

/** Local monotonic deadline. Only a validated correlated renewal may refresh it. */
internal class WearLinkDeadline(private val clock:()->Long){
    private var start=clock().also{require(it>=0)}
    private var last=start
    private var expired=false
    fun live():Boolean {
        if(expired)return false
        val valid=runCatching{val n=clock();if(n<last||n-start>=TTL_MS)false else{last=n;true}}.getOrDefault(false)
        if(!valid)expired=true
        return valid
    }
    fun age():Long? = if(live()) last-start else null
    fun renew():Boolean { if(!live())return false;start=last;return true }
    companion object {const val TTL_MS=20_000L}
}
class WearLinkOutbound internal constructor(val peer:String,val path:String,private val frame:WearLinkWire.Frame,private val valid:()->Boolean){
    private var issued=false
    @Synchronized fun payload():ByteArray?{
        if(issued||!runCatching(valid).getOrDefault(false))return null
        issued=true;return WearLinkWire.encode(frame)
    }
}
internal fun linkSelected(peer:String,get:()->String?):Boolean=runCatching{get()==peer}.getOrDefault(false)
