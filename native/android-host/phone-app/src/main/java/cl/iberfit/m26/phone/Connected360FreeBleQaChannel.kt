package cl.iberfit.m26.phone

import cl.iberfit.nativebridge.runtime.IBERFITLegacySportAdmission
import android.content.Context
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.webkit.WebView
import androidx.webkit.JavaScriptReplyProxy
import androidx.webkit.WebMessageCompat
import androidx.webkit.WebViewCompat
import cl.iberfit.nativebridge.heartrate.IBERFITHeartRateQuality
import cl.iberfit.nativebridge.runtime.IBERFITPreferredBleHeartRateRuntime
import org.json.JSONObject
import java.time.Instant

/** Foreground-only QA bridge. Native approval and exact origin are mandatory.
 * No Data Layer fan-out, new scans, background capture or production activation. */
internal class Connected360FreeBleQaChannel(
    context: Context,
    private val view: WebView,
    private val trustedVisible: () -> Boolean,
) {
    companion object {
        const val CHANNEL = "IBERFIT_CONNECTED360_FREE_BLE_QA"
        const val SCHEMA = "iberfit.free-activity.ble.qa.v1"
    }
    private val legacyAllowed={IBERFITLegacySportAdmission.allows(context)}
    private val lease = Connected360FreeBleQaLease()
    private val handler = Handler(Looper.getMainLooper())
    private var reply: JavaScriptReplyProxy? = null
    private var destroyed = false
    private val sensor = IBERFITPreferredBleHeartRateRuntime(context, onSample = { sample ->
        handler.post {
            val segment = sample.executionId
            if (!destroyed && lease.permits(segment, trustedVisible()) &&
                sample.quality == IBERFITHeartRateQuality.VALID && sample.isPhysiologicallyPlausible) {
                val at = sample.recordedAtEpochMs ?: sample.receivedAtEpochMs
                val now = System.currentTimeMillis()
                if (at in (now - 15000L)..now) {
                    post(reply, JSONObject().put("schema", SCHEMA).put("type", "sample")
                        .put("segmentId", segment).put("bpm", sample.bpm)
                        .put("quality", "alta").put("recordedAt", Instant.ofEpochMilli(at).toString()))
                }
            }
        }
    })
    init {
        WebViewCompat.addWebMessageListener(view, CHANNEL, setOf(Connected360OriginGate.QA_ORIGIN),
            object : WebViewCompat.WebMessageListener {
                override fun onPostMessage(target: WebView, message: WebMessageCompat, sourceOrigin: Uri,
                    isMainFrame: Boolean, replyProxy: JavaScriptReplyProxy) {
                    if (destroyed || target !== view || !Connected360OriginGate.trusted(sourceOrigin.scheme,
                        sourceOrigin.host, sourceOrigin.port, sourceOrigin.userInfo, isMainFrame, false)) return
                    val raw = message.data ?: return
                    if (raw.length > 256) return
                    val request = runCatching { JSONObject(raw) }.getOrNull() ?: return
                    if (request.length() != 3 || request.optString("schema") != SCHEMA) return
                    val segment = request.optString("segmentId")
                    when (request.optString("action")) {
                        "stop" -> if (lease.end(segment)) { reply = null; runCatching { sensor.stop() } }
                        "start" -> {
                            if (!legacyAllowed() || !lease.begin(segment, trustedVisible())) { ack(replyProxy, segment, false); return }
                            reply = replyProxy
                            val started = runCatching { sensor.start(segment) }.getOrDefault(false)
                            if (!started) { lease.end(segment); reply = null; runCatching { sensor.stop() } }
                            ack(replyProxy, segment, started)
                        }
                    }
                }
            })
    }
    private fun post(proxy: JavaScriptReplyProxy?, body: JSONObject) {
        if (!destroyed && trustedVisible()) runCatching { proxy?.postMessage(body.toString()) }
    }
    private fun ack(proxy: JavaScriptReplyProxy, segment: String, started: Boolean) = post(proxy,
        JSONObject().put("schema", SCHEMA).put("type", "ack").put("segmentId", segment)
            .put("status", if (started) "started" else "unavailable"))
    fun arm(): Boolean {
        if (!legacyAllowed() || destroyed || !trustedVisible() || !runCatching { sensor.hasPreferredDevice() }.getOrDefault(false)) return false
        lease.arm(); return true
    }
    fun retire() { lease.retire(); reply = null; runCatching { sensor.stop() }; handler.removeCallbacksAndMessages(null) }
    fun destroy() { retire(); destroyed = true; WebViewCompat.removeWebMessageListener(view, CHANNEL) }
}
