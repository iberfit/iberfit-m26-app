package cl.iberfit.nativebridge.ble
import android.content.Context
import android.bluetooth.*
private var checks=0
private fun ok(value:Boolean,label:String){check(value){label};checks++;println("PASS $label")}
private class Listener:IBERFITBleHeartRateTransportListener{
    val states=mutableListOf<IBERFITBleHeartRateTransportState>();val errors=mutableListOf<String>();var samples=0
    override fun onTransportStateChanged(state:IBERFITBleHeartRateTransportState){states.add(state)}
    override fun onHeartRateMeasurement(value:ByteArray,receivedAtEpochMs:Long){samples++}
    override fun onTransportError(code:String,message:String?,recoverable:Boolean){errors.add(code)}
}
fun main(){
    val a=BluetoothDevice();val b=BluetoothDevice();val l=Listener();val m=Listener()
    val ta=IBERFITAndroidBleHeartRateTransport(Context(),a,"a");val tb=IBERFITAndroidBleHeartRateTransport(Context(),b,"b")
    ta.setListener(l);tb.setListener(m);ta.connect();tb.connect()
    ok(a.attempts==1&&b.attempts==0&&m.errors==listOf("QA_HRS_BUSY"),"concurrent HRS transport never opens GATT")
    ok(!ta.qaLocallyReleased() && tb.qaLocallyReleased(),"only owner is held")
    tb.disconnect();ok(!a.gatt!!.closed,"non-owner stop leaves active transport intact")
    val old=a.gatt!!;val hr=BluetoothGattCharacteristic(IBERFITBleHeartRateProtocol.HEART_RATE_MEASUREMENT_UUID)
    old.callback.onConnectionStateChange(old,0,2);ok(old.discoveries==1,"current GATT callback accepted")
    old.callback.onCharacteristicChanged(old,hr,byteArrayOf(0,100));ok(l.samples==1,"active sample delivered")
    ta.disconnect();ok(old.closed&&old.disconnected,"disconnect closes exact handle")
    ok(ta.qaLocallyReleased(),"successful local GATT close confirms release")
    tb.connect();ok(b.attempts==1,"new owner acquires after close")
    old.callback.onCharacteristicChanged(old,hr,byteArrayOf(0,100));ok(l.samples==1,"late old sample ignored")
    old.callback.onConnectionStateChange(old,0,2);ok(old.discoveries==1,"late old connect ignored")
    tb.disconnect();ta.connect();val next=a.gatt!!;ok(next!==old,"new GATT handle allocated")
    old.callback.onCharacteristicChanged(old,hr,byteArrayOf(0,100));ok(l.samples==1,"prior handle ignored even after same transport reconnect")
    next.callback.onCharacteristicChanged(next,hr,byteArrayOf(0,100));ok(l.samples==2,"new handle delivers sample")
    ta.disconnect()
    b.nullConnect=true;tb.connect();ok(m.errors.last()=="GATT_CONNECT_RETURNED_NULL","null connect is reported")
    b.nullConnect=false;ta.connect();ok(a.attempts==3,"null connect releases ownership")
    a.gatt!!.failClose=true;ta.disconnect();tb.connect();ok(m.errors.last()=="QA_HRS_BUSY"&&b.attempts==2,"failed close fences further debug capture")
    ok(!ta.qaLocallyReleased()&&!tb.qaLocallyReleased(),"uncertain gate never reports clean release")
    val releaseA=BluetoothDevice();val releaseB=BluetoothDevice();val ra=IBERFITAndroidBleHeartRateTransport(Context(false),releaseA,"ra");val rb=IBERFITAndroidBleHeartRateTransport(Context(false),releaseB,"rb")
    ra.connect();rb.connect();ok(releaseA.attempts==1&&releaseB.attempts==1,"release path ignores debug fence")
    ra.disconnect();rb.disconnect();ok(!ra.qaLocallyReleased(),"production transport cannot issue QA release confirmation")
    println("BLE_TRANSPORT_STUB_CHECKS=$checks")
}
