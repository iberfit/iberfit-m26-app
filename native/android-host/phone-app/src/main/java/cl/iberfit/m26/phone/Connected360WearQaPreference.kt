package cl.iberfit.m26.phone

import android.content.Context
import android.content.pm.ApplicationInfo
import cl.iberfit.nativebridge.runtime.IBERFITWearQaDurableSelection

/** Local DEBUG-only preference; not a verified bilateral pairing.
 * Private app storage, excluded from device backup by the host manifest. */
internal class Connected360WearQaPreference(context: Context) {
    private val app = context.applicationContext
    private val selection by lazy { IBERFITWearQaDurableSelection(app, "iberfit_wear_qa_selection_v2") }
    private fun enabled(): Boolean = (app.applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE) != 0 || cl.iberfit.nativebridge.runtime.IBERFITLegacySportAdmission.productionEnabled(app)
    fun load(): String? = if (enabled()) selection.load() else null
    fun save(node: String): Boolean = enabled() && Connected360WearQaCapture.gate.available() && selection.save(node)
    fun clear(): Boolean = enabled() && (Connected360WearQaCapture.gate.available() || Connected360WearQaCapture.gate.isUncertain()) && selection.clear()
}
