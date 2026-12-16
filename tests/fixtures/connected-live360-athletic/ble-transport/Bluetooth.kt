package android.bluetooth
import android.content.Context
import java.util.UUID
open class BluetoothGattCallback{
    open fun onConnectionStateChange(gatt:BluetoothGatt,status:Int,newState:Int){}
    open fun onServicesDiscovered(gatt:BluetoothGatt,status:Int){}
    open fun onDescriptorWrite(gatt:BluetoothGatt,descriptor:BluetoothGattDescriptor,status:Int){}
    open fun onCharacteristicChanged(gatt:BluetoothGatt,characteristic:BluetoothGattCharacteristic){}
    open fun onCharacteristicChanged(gatt:BluetoothGatt,characteristic:BluetoothGattCharacteristic,value:ByteArray){}
}
class BluetoothDevice {
    companion object{const val TRANSPORT_LE=2}
    var attempts=0; var gatt:BluetoothGatt?=null;var nullConnect=false;var failConnect=false
    fun connectGatt(context:Context,auto:Boolean,callback:BluetoothGattCallback,transport:Int):BluetoothGatt?{
        attempts++;if(failConnect)error("connect failure");if(nullConnect)return null
        return BluetoothGatt(callback).also{gatt=it}
    }
}
class BluetoothGatt(val callback:BluetoothGattCallback){
    companion object{const val GATT_SUCCESS=0}
    var closed=false;var disconnected=false;var failClose=false;var discoveries=0
    fun discoverServices():Boolean{discoveries++;return true}
    fun getService(uuid:UUID)=BluetoothGattService()
    fun setCharacteristicNotification(c:BluetoothGattCharacteristic,enabled:Boolean)=true
    fun writeDescriptor(d:BluetoothGattDescriptor,value:ByteArray)=BluetoothStatusCodes.SUCCESS
    fun writeDescriptor(d:BluetoothGattDescriptor)=true
    fun disconnect(){disconnected=true}
    fun close(){if(failClose)error("close failure");closed=true}
}
class BluetoothGattService{fun getCharacteristic(uuid:UUID)=BluetoothGattCharacteristic(uuid)}
class BluetoothGattCharacteristic(val uuid:UUID){
    companion object{const val PROPERTY_NOTIFY=16}
    val properties=PROPERTY_NOTIFY;var value:ByteArray?=byteArrayOf(0,100)
    fun getDescriptor(uuid:UUID)=BluetoothGattDescriptor(uuid)
}
class BluetoothGattDescriptor(val uuid:UUID){companion object{val ENABLE_NOTIFICATION_VALUE=byteArrayOf(1,0)};var value:ByteArray?=null}
object BluetoothProfile{const val STATE_CONNECTED=2;const val STATE_DISCONNECTED=0}
object BluetoothStatusCodes{const val SUCCESS=0}
