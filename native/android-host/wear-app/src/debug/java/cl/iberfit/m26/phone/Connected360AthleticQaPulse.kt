package cl.iberfit.m26.phone

/** Only summary metrics survive a checkpoint. The live reading and segment
 * clock are never restored. Average is sample-weighted, not time-weighted. */
internal data class Connected360AthleticQaPulse(val count:Int=0,val sum:Long=0,val min:Int=0,val max:Int=0, val bleCount:Int=0, val wearCount:Int=0) {
    init {
        require(count in 0..21601)
        require(bleCount in 0..count && wearCount in 0..count-bleCount)
        if(count==0) require(sum==0L&&min==0&&max==0)
        else {
            require(min in 25..240&&max in min..240)
            require(sum in min.toLong()*count..max.toLong()*count)
            if(count==1)require(min==max&&sum==min.toLong())
            else require(sum in (min.toLong()*(count-1)+max)..(max.toLong()*(count-1)+min))
        }
    }
    val average:Double? get()=if(count==0)null else sum.toDouble()/count
    enum class Source { UNKNOWN, BLE_DIRECT, WEAR_OS }
    val unknownCount:Int get()=count-bleCount-wearCount
    fun add(bpm:Int,source:Source=Source.UNKNOWN)=Connected360AthleticQaPulse(count+1,sum+bpm,if(count==0)bpm else minOf(min,bpm),maxOf(max,bpm),
        bleCount+(if(source==Source.BLE_DIRECT)1 else 0), wearCount+(if(source==Source.WEAR_OS)1 else 0))
    fun extends(old:Connected360AthleticQaPulse):Boolean {
        if(count==old.count)return this==old
        if(count<old.count||bleCount<old.bleCount||wearCount<old.wearCount||unknownCount<old.unknownCount)return false
        val added=count-old.count
        return sum-old.sum in min.toLong()*added..max.toLong()*added && (old.count==0||min<=old.min&&max>=old.max)
    }
}

/** Exact segment receipt binding and bounded, quality-checked sampling. */
internal class Connected360AthleticQaPulseSegment(private val start:Long) {
    private var lastReceipt:Long?=null
    private var lastEpoch:Long?=null
    private var current:Int?=null
    fun accept(bpm:Int,recordedEpoch:Long,wallNow:Long,receipt:Long,now:Long):Boolean {
        if(bpm !in 25..240||recordedEpoch<=0||recordedEpoch>wallNow||wallNow-recordedEpoch>15_000||receipt<start||receipt>now||now-receipt>5_000)return false
        if(lastReceipt?.let{receipt-it<1_000}==true||lastEpoch?.let{recordedEpoch<=it}==true)return false
        lastReceipt=receipt;lastEpoch=recordedEpoch;current=bpm;return true
    }
    fun live(now:Long):Int?=current?.takeIf{lastReceipt?.let{now-it in 0..15_000}==true}
    fun invalidate(){current=null}
}
