package cl.iberfit.m26.phone

import android.Manifest
import android.annotation.SuppressLint
import android.bluetooth.BluetoothManager
import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import cl.iberfit.nativebridge.ble.*

/** Reuse the existing DEBUG GATT transport and SIG parser, not a second BLE
 * stack. Exact saved selection is frozen at admission; no scan or fallback. */
@SuppressLint("MissingPermission")
internal class Connected360AuthenticatedBlePort(
    context: Context,
    private val selected: IBERFITBlePreferredDevice,
    private val worker: Handler,
    sample: (Int, Long, Long) -> Unit,
    failed: () -> Unit,
) {
    private val app = context.applicationContext
    private val store = IBERFITBlePreferredDeviceStore(app)
    private val segment = Connected360AuthenticatedBleSegment(::allowed,{ task -> worker.post { task() } },sample,failed,
        SystemClock.elapsedRealtime(),SystemClock::elapsedRealtime)
    private var transport: IBERFITAndroidBleHeartRateTransport? = null // worker only
    private fun allowed(): Boolean = (Build.VERSION.SDK_INT < 31 ||
        app.checkSelfPermission(Manifest.permission.BLUETOOTH_CONNECT) == PackageManager.PERMISSION_GRANTED) &&
        store.load() == selected
    fun healthy() = segment.healthy()
    fun start() {
        check(Looper.myLooper() == worker.looper && worker.looper != Looper.getMainLooper())
        check(transport == null && allowed())
        val adapter = requireNotNull(app.getSystemService(BluetoothManager::class.java)?.adapter)
        check(adapter.isEnabled)
        val device = adapter.getRemoteDevice(selected.address)
        check(allowed())
        val t = IBERFITAndroidBleHeartRateTransport(app,device,selected.stableId)
        transport = t
        t.setListener(object: IBERFITBleHeartRateTransportListener {
            override fun onTransportStateChanged(state: IBERFITBleHeartRateTransportState) {
                when(state) {
                    IBERFITBleHeartRateTransportState.READY -> segment.connected()
                    IBERFITBleHeartRateTransportState.DISCONNECTED -> segment.failure()
                    else -> Unit
                }
            }
            override fun onHeartRateMeasurement(value: ByteArray, receivedAtEpochMs: Long) {
                val receipt = SystemClock.elapsedRealtime()
                val parsed = IBERFITBleHeartRateParser.parse(value) ?: return
                segment.measurement(parsed.heartRateBpm,parsed.sensorContactDetected,receivedAtEpochMs,receipt)
            }
            override fun onTransportError(code: String, message: String?, recoverable: Boolean) { segment.failure() }
        })
        t.connect()
        check(segment.healthy())
    }
    fun stop(): Boolean {
        check(Looper.myLooper() == worker.looper && worker.looper != Looper.getMainLooper())
        segment.retire()
        val t = transport ?: return true
        t.setListener(null)
        return runCatching { t.disconnect(); t.qaLocallyReleased() }.getOrDefault(false)
    }
}
