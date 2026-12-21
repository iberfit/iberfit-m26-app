package cl.iberfit.m26.wear

import android.app.Activity
import android.widget.LinearLayout

/** QA-only signed-link host is absent from the release binary. */
internal class WearAccountLinkHost(activity:Activity,selected:()->String?) {
    fun mount(root:LinearLayout)=Unit
    fun resume()=Unit
    fun pause()=Unit
    fun peerChanged()=Unit
    fun destroy()=Unit
}
