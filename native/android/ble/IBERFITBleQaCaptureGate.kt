package cl.iberfit.nativebridge.ble

/** Process-local DEBUG guard across all HRS GATT transport instances. A failed
 * close fences further capture until process restart; it is not a hardware ACK. */
internal class IBERFITBleQaCaptureGate {
    private var owner: Any? = null
    private var uncertain = false
    @Synchronized fun claim(candidate: Any): Boolean {
        if (uncertain || owner != null) return false
        owner = candidate
        return true
    }
    @Synchronized fun permits(candidate: Any): Boolean = !uncertain && owner === candidate
    @Synchronized fun release(candidate: Any, closed: Boolean) {
        if (owner !== candidate) return
        if (!closed) uncertain = true
        owner = null
    }
    @Synchronized fun released(candidate: Any): Boolean = !uncertain && owner !== candidate
    @Synchronized fun fence(candidate: Any) { if (owner === candidate) uncertain = true }
}
