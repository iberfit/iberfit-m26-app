package cl.iberfit.m26.wear

import android.content.Context
import android.content.pm.ApplicationInfo
import cl.iberfit.nativebridge.runtime.IBERFITWearPeerSession
import cl.iberfit.nativebridge.runtime.IBERFITWearPreferredPeer
import cl.iberfit.nativebridge.runtime.IBERFITWearQaDurableSelection

/** Explicit watch-side DEBUG device consent, not an account association.
 * No credentials or health data. Existing release transport is unchanged. */
internal class Connected360WearQaPhoneConsent(context: Context) {
    private val app = context.applicationContext
    private val selection by lazy { IBERFITWearQaDurableSelection(app, "iberfit_wear_qa_phone_consent_v2") }
    fun enabled(): Boolean = (app.applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE) != 0 || cl.iberfit.nativebridge.runtime.IBERFITLegacySportAdmission.productionEnabled(app)
    fun load(): String? = if (!enabled()) null else selection.load()
    fun permits(source: String): Boolean = !enabled() || IBERFITWearPreferredPeer.authorized(load(), source)
    fun save(node: String): Boolean = enabled() && IBERFITWearPeerSession.validId(node) && selection.save(node)
    fun clear(): Boolean = enabled() && selection.clear()
}
