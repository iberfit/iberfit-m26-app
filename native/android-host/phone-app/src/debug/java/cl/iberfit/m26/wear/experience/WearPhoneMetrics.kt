package cl.iberfit.m26.wear.experience

/** Bind to the exact current session and canonical worker. Snapshot sampled at
 * dispatch, not queue time; a delayed or revoked response is never emitted. */
class WearPhoneMetrics(private val binding:()->WearSportPhoneRouter.Binding?,private val clock:()->Long,
    private val sample:(WearSportPhoneRouter.Binding)->WearMetricsWire.Frame?) {
    class Outbound internal constructor(val peer:String,val payload:()->ByteArray?)
    private var last:Long?=null
    @Synchronized fun receive(source:String,path:String,raw:ByteArray):Outbound? {
        val q=if(path==WearMetricsWire.REQUEST_PATH)WearMetricsWire.decodeQuery(raw)else null
        val b=runCatching(binding).getOrNull()?:return null
        val now=clock();if(q==null||source!=b.peer||q.channel!=b.channel||now<0||last?.let{now<it||now-it<WearMetricsWire.MIN_INTERVAL}==true)return null
        last=now
        var sent=false
        return Outbound(source){synchronized(this){
            if(sent||binding()!=b||clock()<now||clock()-now>=WearMetricsWire.TIMEOUT)null else {
                sent=true;val frame=sample(b);if(binding()!=b||clock()<now||clock()-now>=WearMetricsWire.TIMEOUT)null else WearMetricsWire.encode(WearMetricsWire.Reply(q,frame))
            }
        }}
    }
}
