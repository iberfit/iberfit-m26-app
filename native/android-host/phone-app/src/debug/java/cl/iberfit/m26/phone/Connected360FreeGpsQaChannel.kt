package cl.iberfit.m26.phone

import cl.iberfit.nativebridge.runtime.IBERFITLegacySportAdmission
import android.Manifest
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.webkit.WebView
import androidx.webkit.JavaScriptReplyProxy
import androidx.webkit.WebMessageCompat
import androidx.webkit.WebViewCompat
import org.json.JSONObject

/** DEBUG-only, explicitly armed, foreground WebView pilot. No account ID or
 * coordinates cross this bridge. Background workout ownership is NOT enabled. */
internal class Connected360FreeGpsQaChannel(
    private val context: Context,
    private val view: WebView,
    private val trustedVisible: () -> Boolean,
) {
    private val channel = "IBERFIT_CONNECTED360_FREE_GPS_QA"
    private val schema = "iberfit.free-activity.gps.qa.v1"
    private val handler = Handler(Looper.getMainLooper())
    private var armed = false
    private var destroyed = false
    private var segment: String? = null
    private var reply: JavaScriptReplyProxy? = null
    private var began = 0L
    private var acknowledged = false
    private var lastElapsed = -1L
    private val leases get() = Connected360GpsQaService.bridgeLease
    private fun permitted() = context.checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED &&
        (Build.VERSION.SDK_INT < 33 || context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED)
    private fun allowed() = !destroyed && trustedVisible()
    private val pump = object : Runnable {
        override fun run() {
            val id = segment ?: return
            if (!allowed()) { retire(); return }
            val r = leases.read(id)
            if (r == null) {
                if (SystemClock.elapsedRealtime() - began > 4000) { ack(reply, id, "unavailable"); stop(id); return }
            } else {
                val state = when (r.snapshot.state) {
                    "acquiring", "tracking", "weak" -> r.snapshot.state
                    "permission-required", "permission-revoked" -> "denied"
                    "stopped", "interrupted", "time-limit" -> "stopped"
                    else -> "unavailable"
                }
                if (!acknowledged) {
                    if (state !in setOf("acquiring", "tracking", "weak")) { ack(reply, id, state); stop(id); return }
                    acknowledged = true; ack(reply, id, "started")
                }
                if (r.elapsedMs > lastElapsed) {
                    lastElapsed = r.elapsedMs
                    post(reply, JSONObject().put("schema",schema).put("type","summary").put("segmentId",id)
                        .put("elapsedMs",r.elapsedMs).put("meters",r.snapshot.meters)
                        .put("movements",r.snapshot.movements).put("state",state))
                }
                if (state in setOf("denied", "unavailable", "stopped")) { stop(id); return }
            }
            handler.postDelayed(this, 250)
        }
    }
    init {
        WebViewCompat.addWebMessageListener(view, channel, setOf(Connected360OriginGate.QA_ORIGIN),
            object : WebViewCompat.WebMessageListener {
                override fun onPostMessage(target: WebView, message: WebMessageCompat, sourceOrigin: Uri,
                    isMainFrame: Boolean, replyProxy: JavaScriptReplyProxy) {
                    if (!allowed() || target !== view || !Connected360OriginGate.trusted(sourceOrigin.scheme,
                        sourceOrigin.host, sourceOrigin.port, sourceOrigin.userInfo, isMainFrame, false)) return
                    val raw = message.data ?: return
                    if (raw.length > 256) return
                    val m = runCatching { JSONObject(raw) }.getOrNull() ?: return
                    if (m.optString("schema") != schema) return
                    val id = m.optString("segmentId")
                    when (m.optString("action")) {
                        "stop" -> if (m.length() == 3) stop(id)
                        "close" -> if (m.length() == 3) close(id)
                        "start" -> {
                            val sport = m.optString("sport")
                            if (m.length() != 4 || sport !in setOf("running","walking","cycling")) return
                            if (!IBERFITLegacySportAdmission.allows(context) || !armed || !permitted()) { ack(replyProxy,id,"denied"); return }
                            if (segment != null || Connected360AuthenticatedAthleticService.busy || Connected360AthleticQaService.busy || Connected360AthleticQaService.shutdownUncertain || Connected360GpsQaService.shutdownUncertain || !leases.reserve(id,Connected360GpsQaService.active)) { ack(replyProxy,id,"unavailable"); return }
                            segment = id; reply = replyProxy; began = SystemClock.elapsedRealtime(); acknowledged = false; lastElapsed = -1
                            try {
                                context.startForegroundService(Intent(context,Connected360GpsQaService::class.java)
                                    .setAction(Connected360GpsQaService.START).putExtra(Connected360GpsQaService.BRIDGE_SEGMENT,id)
                                    .putExtra(Connected360GpsQaService.BRIDGE_SPORT,sport))
                                handler.post(pump)
                            } catch (_: Exception) { ack(replyProxy,id,"unavailable"); stop(id) }
                        }
                    }
                }
            })
    }
    private fun post(proxy: JavaScriptReplyProxy?, body: JSONObject) {
        if (allowed()) runCatching { proxy?.postMessage(body.toString()) }
    }
    private fun ack(proxy: JavaScriptReplyProxy?, id: String, state: String) = post(proxy,
        JSONObject().put("schema",schema).put("type","ack").put("segmentId",id).put("status",state))
    private fun close(id: String) {
        if (segment != id) return
        val proxy = reply
        val wasAcknowledged = acknowledged
        segment = null; reply = null; handler.removeCallbacks(pump)
        // Exact service callback removes the listener before returning proof.
        // No global stopService here: a late close must not stop another run.
        val final = leases.close(id)
        val confirmed = wasAcknowledged && final != null && final.snapshot.state in setOf("acquiring", "tracking", "weak", "stopped")
        val result = JSONObject().put("schema",schema).put("type","closed").put("segmentId",id)
            .put("status",if (confirmed) "confirmed" else "unavailable")
        if (confirmed && final != null) result.put("elapsedMs",final.elapsedMs).put("meters",final.snapshot.meters)
            .put("movements",final.snapshot.movements)
        post(proxy,result)
    }
    private fun stop(id: String) {
        if (segment != id) return
        segment = null; reply = null; handler.removeCallbacks(pump)
        // Stop only the exact reservation. A queued START cannot claim a
        // retired ticket, and a live service owns its own shutdown callback.
        leases.close(id)
    }
    fun arm(): Boolean { armed = allowed() && permitted(); return armed }
    fun retire() { armed = false; segment?.let(::stop); handler.removeCallbacksAndMessages(null) }
    fun destroy() { retire(); destroyed = true; WebViewCompat.removeWebMessageListener(view,channel) }
}
