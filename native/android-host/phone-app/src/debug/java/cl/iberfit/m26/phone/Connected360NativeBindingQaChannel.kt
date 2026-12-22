package cl.iberfit.m26.phone

import cl.iberfit.nativebridge.runtime.IBERFITLegacySportAdmission
import android.content.Context
import android.app.Activity
import android.Manifest
import android.content.pm.PackageManager
import android.os.Build
import java.util.UUID
import java.util.concurrent.atomic.AtomicBoolean
import android.net.Uri
import android.os.SystemClock
import android.os.Handler
import android.os.Looper
import java.util.concurrent.Executors
import android.webkit.WebView
import androidx.webkit.JavaScriptReplyProxy
import androidx.webkit.WebMessageCompat
import androidx.webkit.WebViewCompat
import org.json.JSONObject

/** QA proof ingress. Capture is a separate foreground-only channel, with native gesture and signed receipt. */
internal class Connected360NativeBindingQaChannel(context: Context, private val view: WebView, private val captureOnly: Boolean = false, private val trustedVisible: () -> Boolean) {
    private val production = IBERFITLegacySportAdmission.productionEnabled(context)
    private val channel = if (production) "IBERFIT_CONNECTED360_NATIVE_BINDING" else if (captureOnly) "IBERFIT_CONNECTED360_NATIVE_CAPTURE_QA" else "IBERFIT_CONNECTED360_NATIVE_BINDING_QA"
    private val schema = if (production) "iberfit.native-binding.bridge.production.v1" else "iberfit.native-binding.bridge.qa.v1"
    private var destroyed = false
    private val verifier = if (production && captureOnly) null else Connected360NativeAccountBinding.pinnedKey(
        context.getString(R.string.cl360_binding_public_spki), context.getString(R.string.cl360_binding_pin_sha256)
    )?.let { key -> runCatching { Connected360NativeAccountBinding(key, System::currentTimeMillis, SystemClock::elapsedRealtime, projectRef = if (production) "pjhmrhejsoofmouedavw" else "gjztkdwfmunnzhtvxrsu") }.getOrNull() }
    private val appContext = context.applicationContext
    private val worker = Executors.newSingleThreadExecutor()
    private val main = Handler(Looper.getMainLooper())
    private var historyArmed = false
    private var historyBusy = false
    private var registered = false
    private data class CaptureArm(val activity: Activity, val fence: AtomicBoolean,
        val lifecycle: Connected360NativeCaptureAuthority, val workoutId: String,
        var attempt: Connected360NativeCaptureAuthority.Attempt? = null,
        val startApproval: WearNativeStartApproval? = null,
        val wearControl: WearServiceControlAdmission? = null)
    private var captureArm: CaptureArm? = null
    private var captureLifecycle: Connected360NativeCaptureAuthority? = null
    private var captureFence: AtomicBoolean? = null
    private var captureAdmission: Connected360NativeCaptureAuthority.ServiceAdmission? = null
    private fun allowed() = !destroyed && runCatching(trustedVisible).getOrDefault(false)
    private val authority = verifier?.let { Connected360ForegroundAccountAuthority(it, ::allowed) }
    private val wearProofHost = if (captureOnly) null else verifier?.let { verified ->
        authority?.let { foreground ->
            runCatching { WearAccountProofHost(context,view,verified,foreground::historyLease,::allowed) }.getOrNull()
        }
    }
    fun armWearLink(): Boolean = wearProofHost?.arm() == true
    fun hasOwnApprovalDialog(): Boolean = wearProofHost?.hasOwnApprovalDialog() == true
    init {
        val v = authority
        if (v != null) {
            WebViewCompat.addWebMessageListener(view, channel, setOf(Connected360OriginGate.origin(production)),
                object : WebViewCompat.WebMessageListener {
                    override fun onPostMessage(target: WebView, message: WebMessageCompat, sourceOrigin: Uri,
                        isMainFrame: Boolean, replyProxy: JavaScriptReplyProxy) {
                        if (!allowed()) { retire(); return }
                        if (target !== view || !Connected360OriginGate.trusted(sourceOrigin.scheme,
                            sourceOrigin.host, sourceOrigin.port, sourceOrigin.userInfo, isMainFrame, production)) return
                        val raw = message.data ?: return
                        if (raw.length > 1024) return
                        val m = runCatching { JSONObject(raw) }.getOrNull() ?: return
                        if (m.optString("schema") != schema) return
                        val id = m.optString("id")
                        if (!Connected360OriginGate.requestIdAllowed(id)) return
                        val action = m.optString("action")
                        if (action == "retire" && m.length() == 3) { retire(); return }
                        if (captureOnly && captureArm == null) {
                            // After the one-shot arm is consumed, only an overlapping
                            // identity renewal for the exact live admission is allowed.
                            if (action !in setOf("challenge", "accept") || captureAdmission?.isActive() != true) {
                                retire()
                                runCatching { replyProxy.postMessage(JSONObject().put("schema",schema).put("id",id).put("denied",true).toString()) }
                                return
                            }
                        }
                        if (action == "history" && !captureOnly) {
                            readHistory(v, m, id, replyProxy)
                            return
                        }
                        val result = JSONObject().put("schema", schema).put("id", id)
                        try {
                            when (action) {
                                "challenge" -> { require(m.length() == 3); result.put("challenge", v.challenge()) }
                                "capture-challenge" -> {
                                    require(captureOnly && m.length() == 3)
                                    val arm = requireNotNull(captureArm)
                                    check(arm.attempt == null)
                                    arm.startApproval?.let { check(it.matches(SystemClock.elapsedRealtime(),Connected360WearQaPreference(appContext).load(),v.historyLease())) }
                                    val attempt = v.prepareCapture(arm.lifecycle, arm.workoutId, System::currentTimeMillis, SystemClock::elapsedRealtime)
                                    arm.attempt = attempt
                                    result.put("challenge",attempt.challenge).put("workoutId",arm.workoutId)
                                }
                                "capture-accept" -> {
                                    require(captureOnly && m.length() == 5 && m.opt("message") is String && m.opt("signature") is String)
                                    val arm = requireNotNull(captureArm)
                                    arm.startApproval?.let { check(it.matches(SystemClock.elapsedRealtime(),Connected360WearQaPreference(appContext).load(),v.historyLease())) }
                                    val handoff = arm.lifecycle.acceptForService(requireNotNull(arm.attempt),m.getString("message"),m.getString("signature"))
                                    captureArm = null // the gesture cannot be reused
                                    try {
                                        check(Connected360AuthenticatedAthleticService.launch(arm.activity,handoff,
                                            arm.startApproval?.sport?.let { Connected360AthleticQaCore.Sport.valueOf(it.name) }
                                                ?: Connected360AthleticQaCore.Sport.WALKING,
                                            wearPeer=arm.startApproval?.peer,wearControl=arm.wearControl))
                                    } finally { handoff.abandonBeforeClaim() }
                                    captureAdmission = handoff
                                    result.put("submitted",true) // queued, not evidence of a running service
                                }
                                "accept" -> {
                                    require(m.length() == 5 && m.opt("message") is String && m.opt("signature") is String)
                                    // Certify foreground proof only; no lease or capture capability escapes.
                                    require(v.accept(m.getString("message"), m.getString("signature")))
                                    require(v.hasCurrent()); result.put("bound", true)
                                }
                                else -> return
                            }
                        } catch (_: Exception) { retire(); result.put("denied", true) }
                        if (allowed()) runCatching { replyProxy.postMessage(result.toString()) }.onFailure { retire() } else retire()
                    }
                })
            registered = true
        }
    }
    // Called only from a native user gesture. A new document/focus needs re-arming.
    fun armHistory(): Boolean {
        historyArmed = !captureOnly && registered && allowed() && !historyBusy
        return historyArmed
    }
    // Native user gesture only. No JS action can arm a capture. The signed
    // foreground receipt lineage is also the worker-side deadline; never infer a
    // background account lifetime from WebView visibility or a cached token.
    fun armCapture(activity: Activity): Boolean = armCaptureInternal(activity,null,null)
    // Native Activity only, AFTER explicit confirmation of the displayed offer.
    // No message listener is allowed to call this entry point.
    internal fun armWearCapture(activity: Activity,approval: WearNativeStartApproval,control: WearServiceControlAdmission): Boolean =
        armCaptureInternal(activity,approval,control)
    private fun armCaptureInternal(activity: Activity,approval: WearNativeStartApproval?,control: WearServiceControlAdmission?): Boolean {
        if (production || !IBERFITLegacySportAdmission.allows(activity)) return false
        val binding = verifier ?: return false
        if (!captureOnly || !registered || !allowed() || captureArm != null || Connected360AuthenticatedAthleticService.busy) return false
        if (activity.checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) != PackageManager.PERMISSION_GRANTED ||
            (Build.VERSION.SDK_INT >= 33 && activity.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED)) return false
        retire()
        if (approval != null && (control == null || !approval.claim(SystemClock.elapsedRealtime(),Connected360WearQaPreference(appContext).load()))) return false
        val fence = AtomicBoolean(true)
        val lifecycle = Connected360NativeCaptureAuthority { lease -> fence.get() && binding.isContinuous(lease) }
        val arm = CaptureArm(activity,fence,lifecycle,approval?.workoutId ?: UUID.randomUUID().toString(),
            startApproval=approval,wearControl=control)
        captureArm = arm; captureLifecycle = lifecycle; captureFence = fence
        return try {
            check(main.postDelayed({ if (captureArm === arm) retire() },30_000L))
            view.evaluateJavascript("window.dispatchEvent(new Event('m26:native-capture-qa-gesture'))",null)
            true
        } catch (_: Exception) { retire(); false }
    }
    fun finishCapture(activity: Activity): Boolean {
        if (production || !captureOnly || !allowed()) return false
        val admission = captureAdmission ?: return false
        return Connected360AuthenticatedAthleticService.requestFinish(activity,admission)
    }
    private fun readHistory(v: Connected360ForegroundAccountAuthority, m: JSONObject, id: String, proxy: JavaScriptReplyProxy) {
        val denied = { if (allowed()) runCatching { proxy.postMessage(JSONObject().put("schema",schema).put("id",id).put("denied",true).toString()) }; Unit }
        if (!historyArmed || historyBusy || m.length() != 5 || !m.has("after") || m.opt("limit") !is Int) { denied(); return }
        val after = if (m.isNull("after")) null else (m.opt("after") as? String ?: run { denied(); return })
        val limit = m.getInt("limit")
        if (limit !in 1..10 || (after != null && !Regex("athletic-catalog-v1-[0-9a-f]{64}-[0-9a-f]{64}").matches(after))) { denied(); return }
        val binding = verifier ?: run { denied(); return }
        val lease = runCatching { v.historyLease() }.getOrNull() ?: run { denied(); return }
        historyBusy = true
        try {
            worker.execute {
                // Do not call WebView or Activity focus methods on the disk worker.
                // All lifecycle retirement paths invalidate the verifier itself.
                val page = runCatching {
                    val history = Connected360AccountAthleticStore.history(appContext,binding,lease) { binding.isCurrent(lease) }
                    try { history.recoverAndExportPage(after,limit).also { require(it.length <= 24000) } } finally { history.retire() }
                }.getOrNull()
                main.post {
                    historyBusy = false
                    if (destroyed || !allowed()) { retire(); return@post }
                    // An old worker must not retire a newer signed receipt.
                    if (!historyArmed || !binding.isCurrent(lease)) return@post
                    val remaining = lease.untilElapsed - SystemClock.elapsedRealtime()
                    if (page == null || remaining !in 1..60000) { denied(); return@post }
                    runCatching { proxy.postMessage(JSONObject().put("schema",schema).put("id",id).put("page",page).put("remainingMs",remaining).toString()) }.onFailure { retire() }
                }
            }
        } catch (_: Exception) { historyBusy = false; retire(); denied() }
    }
    fun retire() {
        wearProofHost?.retire()
        historyArmed = false
        captureFence?.set(false); captureFence = null
        captureArm = null; captureAdmission = null; captureLifecycle?.retire(); captureLifecycle = null
        authority?.retire()
    }
    fun destroy() { retire(); wearProofHost?.destroy(); destroyed = true; worker.shutdownNow(); if (registered) { WebViewCompat.removeWebMessageListener(view, channel); registered = false } }
}
