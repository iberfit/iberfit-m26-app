package cl.iberfit.m26.wear.experience

/** Host binds this to CP09 Data Layer ports on a serialized worker. A send
 * success is queue admission only. Suppliers recheck authority at dispatch. */
fun interface WearSessionTransport {
    fun send(lane:WearSportDataLayerPort.Lane,peer:String,payload:()->ByteArray?,uncertain:()->Unit):Boolean
}
