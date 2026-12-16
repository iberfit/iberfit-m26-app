package cl.iberfit.m26.phone

/** Main-thread callers, shared by explicit DEBUG watch controls. A failed remote
 * stop is not a grant for another capture. Process death is NOT a stop receipt. */
internal class Connected360WearQaCaptureGate {
    private var owner: Any? = null
    private var uncertain = false
    @Synchronized fun claim(token: Any): Boolean {
        if (owner != null || uncertain) return false
        owner = token; return true
    }
    @Synchronized fun release(token: Any, confirmed: Boolean) {
        if (owner !== token) return
        owner = null
        if (!confirmed) uncertain = true
    }
    @Synchronized fun available() = owner == null && !uncertain
    @Synchronized fun isUncertain() = uncertain
}
internal object Connected360WearQaCapture {
    val gate = Connected360WearQaCaptureGate()
}
