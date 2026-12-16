package cl.iberfit.m26.phone

import android.content.Context
import android.webkit.WebView

/** Release has no GPS proof channel or service. */
@Suppress("UNUSED_PARAMETER")
internal class Connected360FreeGpsQaChannel(context: Context, view: WebView, trustedVisible: () -> Boolean) {
    fun arm() = false
    fun retire() = Unit
    fun destroy() = Unit
}
