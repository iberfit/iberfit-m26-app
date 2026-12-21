package cl.iberfit.m26.wear.experience

/** Native-only pre-enrollment comparison; this is not a sporting grant. */
object WearDeviceApprovalWire {
    const val REQUEST="/iberfit/capture-device/v1/request"
    const val REPLY="/iberfit/capture-device/v1/reply"
    const val MAX_BYTES=106
    private val uuid=Regex("[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}")
    private val hex=Regex("[a-f0-9]{64}")
    data class Candidate(val channel:String,val pin:String) {
        init { require(uuid.matches(channel)&&hex.matches(pin)) }
        fun code()=pin.take(16).chunked(4).joinToString(" ").uppercase()
        fun encode()="WD1|$channel|$pin".toByteArray(Charsets.US_ASCII)
    }
    fun decode(raw:ByteArray):Candidate?=runCatching{
        require(raw.size==105&&raw.all{it.toInt() in 33..126})
        val f=raw.toString(Charsets.US_ASCII).split('|')
        require(f.size==3&&f[0]=="WD1");Candidate(f[1],f[2])
    }.getOrNull()
}
