package cl.iberfit.m26.phone
import android.content.Context
import android.app.Activity
import android.webkit.WebView
/** No release proof ingress. */
@Suppress("UNUSED_PARAMETER")
internal class Connected360NativeBindingQaChannel(context: Context, view: WebView, captureOnly: Boolean = false, trustedVisible: () -> Boolean) {
    fun armHistory() = false
    fun armWearLink() = false
    fun armCapture(activity: Activity) = false
    fun finishCapture(activity: Activity) = false
    fun retire() = Unit
    fun destroy() = Unit
}
