package cl.iberfit.m26.phone

import cl.iberfit.nativebridge.runtime.IBERFITLegacySportAdmission
import android.content.pm.ApplicationInfo
import android.app.AlertDialog
import com.google.android.gms.wearable.Wearable
import cl.iberfit.nativebridge.runtime.IBERFITWearPreferredPeer
import android.net.Uri
import android.net.http.SslError
import android.os.Bundle
import android.os.SystemClock
import android.view.View
import android.view.WindowManager
import android.webkit.CookieManager
import android.webkit.SslErrorHandler
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextView
import androidx.activity.ComponentActivity
import androidx.activity.result.contract.ActivityResultContracts
import android.widget.Toast
import android.os.Handler
import android.os.Looper
import kotlinx.coroutines.withContext
import androidx.health.connect.client.HealthConnectClient
import androidx.webkit.JavaScriptReplyProxy
import androidx.webkit.WebMessageCompat
import androidx.webkit.WebViewCompat
import androidx.webkit.WebSettingsCompat
import androidx.webkit.WebViewFeature
import cl.iberfit.healthconnect.IberfitHealthConnectReader
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import org.json.JSONArray
import org.json.JSONObject

/**
 * Canary DEBUG transport proof, NOT a certified health integration.
 *
 * Security properties:
 * - exact HTTPS Canary origin + main-frame-only messages; navigation escapes blocked
 * - no legacy script-object injection, no tokens, client IDs or background reads
 * - a real, local Android button enables ONE read (7 civil days maximum)
 * - Health Connect OS read permission is rechecked on every read
 * - never writes to Supabase or grants server-side consent
 * - disabled in release, never exposes IBERFIT_HEALTH_BRIDGE or productionAllowed
 */
class Connected360SecureWebViewActivity : ComponentActivity() {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    private val production: Boolean by lazy {
        (applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE) == 0
    }
    private var browser: WebView? = null
    private var freeBleQa: Connected360FreeBleQaChannel? = null
    private var nativeBindingQa: Connected360NativeBindingQaChannel? = null
    private var nativeCaptureQa: Connected360NativeBindingQaChannel? = null
    private var freeGpsQa: Connected360FreeGpsQaChannel? = null
    private lateinit var status: TextView
    private var oneReadApproved = false
    private var approvedAtElapsedMs: Long? = null
    private var readInFlight = false
    private var healthPermissionReturnPending = false
    private val requestIds = LinkedHashSet<String>()
    private val readFence = Connected360PageFence()
    private val pdfExport = SessionPdfExportLease()
    private val pdfExpiryHandler = Handler(Looper.getMainLooper())
    private val pdfExpire = Runnable { pdfExport.expire(SystemClock.elapsedRealtime()) }
    private val pdfPicker = registerForActivityResult(ActivityResultContracts.CreateDocument("application/pdf")) { uri ->
        pdfExpiryHandler.removeCallbacks(pdfExpire)
        val bytes = pdfExport.finish(SystemClock.elapsedRealtime())
        val view = browser
        if (bytes != null && uri?.scheme == "content" && view != null && !isFinishing && !isDestroyed && trustedTopPage(view)) {
            // The system picker grants only this explicitly chosen document URI.
            // Do not persist URI grants, use raw paths, or share automatically.
            scope.launch {
                val saved = try {
                    withContext(Dispatchers.IO) {
                        contentResolver.openOutputStream(uri, "wt")?.use { it.write(bytes) } != null
                    }
                } catch (cancelled: kotlinx.coroutines.CancellationException) { throw cancelled }
                catch (_: Exception) { false }
                finally { bytes.fill(0) }
                if (!isFinishing && !isDestroyed) pdfNotice(if (saved) "PDF guardado." else "No se pudo guardar el PDF completo.")
            }
        } else {
            bytes?.fill(0)
            if (uri != null && !isFinishing && !isDestroyed) pdfNotice("La exportación caducó. Vuelve a preparar la sesión.")
        }
    }

    private fun pdfNotice(message: String) {
        Toast.makeText(this, message, Toast.LENGTH_LONG).show()
    }

    // Only short-lived opaque handles cross the WebView. Health Connect page
    // tokens, native source IDs and raw records never leave this Activity.
    private data class WorkoutHistoryLease(
        val page: Connected360WorkoutReadOnlyQa.HistoryPage,
        val days: Int, val maxWorkouts: Int, val requested: Set<String>,
        val allowed: Set<String>, val issuedAt: Long, val includeSwimming: Boolean,
    )
    private val workoutHistoryLeases = LinkedHashMap<String, WorkoutHistoryLease>()
    private val historyLeaseMs = 2L * 60L * 60L * 1000L

    private fun resetReadApproval() {
        oneReadApproved = false
        approvedAtElapsedMs = null
    }

    private fun trustedTopPage(view: WebView): Boolean {
        val url = view.url ?: return false
        val uri = Uri.parse(url)
        return Connected360OriginGate.trusted(
            uri.scheme, uri.host, uri.port, uri.userInfo, true, production
        )
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        if (savedInstanceState?.getBoolean("sessionPdfPickerOutstanding") == true) {
            pdfExport.restoreOutstandingPicker()
        }
        // Health preview may contain personal data: block captures and task snapshots.
        window.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setBackgroundColor(resources.getColor(R.color.iberfit_color_canvas, theme))
            setPadding(if (production) 0 else 12, if (production) 0 else 20,
                if (production) 0 else 12, if (production) 0 else 12)
        }
        status = TextView(this).apply {
            text = if (production) "IBERFIT · Salud y dispositivos" else
                "Canary QA · Lecturas locales de diagnóstico."
            setTextColor(resources.getColor(R.color.iberfit_color_text_primary, theme))
            textSize = 15f
            visibility = if (production) View.GONE else View.VISIBLE
        }
        root.addView(status)
        val approve = Button(this).apply {
            text = "Permitir UNA lectura local para Canary (QA)"
            setOnClickListener {
                if (readInFlight) return@setOnClickListener
                oneReadApproved = true
                approvedAtElapsedMs = SystemClock.elapsedRealtime()
                status.text = "Lectura habilitada una sola vez durante 2 minutos. Puedes consultar ahora los datos locales."
            }
        }
        if (!production) root.addView(approve)
        val permissions = Button(this).apply {
            text = if (production) "Gestionar permisos de salud" else "Revisar permisos de Health Connect en Android"
            setOnClickListener {
                resetReadApproval()
                startActivity(
                    android.content.Intent(
                        this@Connected360SecureWebViewActivity,
                        Connected360HealthPermissionsActivity::class.java
                    )
                )
            }
        }
        // Only QA shows native diagnostic chrome. The production web UI
        // invokes Android permissions through the origin-bound message bridge.
        if (!production) root.addView(permissions)
        val retry = Button(this).apply {
            text = "Reintentar conexión"
            visibility = View.GONE
            setOnClickListener {
                visibility = View.GONE
                status.visibility = View.GONE
                browser?.loadUrl(Connected360OriginGate.origin(production) + "/m26/")
            }
        }
        if (production) root.addView(retry)
        setContentView(root)

        if (!WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) {
            status.text = "Android WebView no soporta el canal seguro: integración deshabilitada."
            status.visibility = View.VISIBLE
            return
        }

        val exclusiveQa=!IBERFITLegacySportAdmission.allows(this)
        if(exclusiveQa&&!WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)){
            status.text="Actualiza Android WebView para vincular el reloj de forma segura."
            status.visibility=View.VISIBLE
            return
        }
        val view = WebView(this)
        browser = view
        if(exclusiveQa){
            view.settings.setGeolocationEnabled(false)
            WebViewCompat.addDocumentStartJavaScript(view,
                "if(window===window.top)Object.defineProperty(window,'__IBERFIT_EXCLUSIVE_SPORT_QA__',{value:true,writable:false,configurable:false});",
                setOf(Connected360OriginGate.origin(production)))
        }
        view.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            allowFileAccess = false
            allowContentAccess = false
            javaScriptCanOpenWindowsAutomatically = false
            setSupportMultipleWindows(false)
            mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
        }
        // Only the official production host is associated with the signed APK.
        // Unsupported WebViews retain the existing server-authorized email MFA.
        if (production && WebViewFeature.isFeatureSupported(WebViewFeature.WEB_AUTHENTICATION)) {
            try {
                WebSettingsCompat.setWebAuthenticationSupport(
                    view.settings, WebSettingsCompat.WEB_AUTHENTICATION_SUPPORT_FOR_APP
                )
            } catch (_: UnsupportedOperationException) {
                // Older provider: do not block opening the app.
            }
        }
        CookieManager.getInstance().setAcceptThirdPartyCookies(view, false)
        WebView.setWebContentsDebuggingEnabled(false)
        view.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(target: WebView, request: WebResourceRequest): Boolean {
                if (!request.isForMainFrame) return false
                val uri = request.url
                val allowed = Connected360OriginGate.trusted(
                    uri.scheme, uri.host, uri.port, uri.userInfo, true, production
                )
                if (!allowed) {
                    freeBleQa?.retire()
                    freeGpsQa?.retire(); nativeBindingQa?.retire(); nativeCaptureQa?.retire()
                    resetReadApproval()
                    readFence.retire()
                    pdfExport.retire()
                    status.text = "Navegación externa bloqueada."
                    if (production) {
                        status.visibility = View.VISIBLE
                        retry.visibility = View.VISIBLE
                    }
                }
                return !allowed
            }
            override fun onPageStarted(target: WebView, url: String?, favicon: android.graphics.Bitmap?) {
                freeBleQa?.retire()
                freeGpsQa?.retire(); nativeBindingQa?.retire(); nativeCaptureQa?.retire()
                resetReadApproval()
                readFence.retire()
                requestIds.clear()
                pdfExport.retire()
                workoutHistoryLeases.clear()
                if (production) {
                    status.visibility = View.GONE
                    retry.visibility = View.GONE
                }
            }
            override fun onReceivedError(target: WebView, request: WebResourceRequest, error: WebResourceError) {
                if (request.isForMainFrame) { freeBleQa?.retire(); freeGpsQa?.retire(); nativeBindingQa?.retire(); nativeCaptureQa?.retire() }
                if (production && request.isForMainFrame) {
                    resetReadApproval()
                    readFence.retire()
                    pdfExport.retire()
                    status.text = "No hemos podido conectar con IBERFIT. Comprueba la conexión y reintenta."
                    status.visibility = View.VISIBLE
                    retry.visibility = View.VISIBLE
                }
            }
            override fun onReceivedSslError(target: WebView, handler: SslErrorHandler, error: SslError) {
                freeBleQa?.retire()
                freeGpsQa?.retire(); nativeBindingQa?.retire(); nativeCaptureQa?.retire()
                resetReadApproval()
                readFence.retire()
                pdfExport.retire()
                handler.cancel()
                status.text = "Error de certificado TLS. Canal bloqueado."
                if (production) {
                    status.visibility = View.VISIBLE
                    retry.visibility = View.VISIBLE
                }
            }
        }
        WebViewCompat.addWebMessageListener(
            view,
            Connected360OriginGate.channel(production),
            setOf(Connected360OriginGate.origin(production)),
            object : WebViewCompat.WebMessageListener {
                override fun onPostMessage(
                    target: WebView,
                    message: WebMessageCompat,
                    sourceOrigin: Uri,
                    isMainFrame: Boolean,
                    replyProxy: JavaScriptReplyProxy,
                ) {
                    if (target !== view ||
                        !Connected360OriginGate.trusted(
                            sourceOrigin.scheme, sourceOrigin.host, sourceOrigin.port,
                            sourceOrigin.userInfo, isMainFrame, production
                        ) || !trustedTopPage(view)) return
                    val raw = message.data ?: return
                    if (raw.length !in 2..1024) return
                    val request = runCatching { JSONObject(raw) }.getOrNull() ?: return
                    val id = request.optString("requestId", "")
                    if (!Connected360OriginGate.requestIdAllowed(id)) return
                    val schema = request.optString("schema", "")
                    val action = request.optString("action", "")
                    if (schema != (if (production)
                        "iberfit.connected360.native.request.v1"
                      else "iberfit.connected360.qa.request.v1")) return
                    if (action == "health.invalidate") {
                        // A session logout revokes the local approval, even if
                        // no data read has started. No auth token is sent.
                        resetReadApproval()
                        readFence.retire()
                        status.text = "Autorización local retirada. No se han enviado datos."
                        return
                    }
                    // For reads, reject replayed request identifiers.
                    if (!requestIds.add(id)) return
                    if (requestIds.size > 128) requestIds.remove(requestIds.first())
                    when (action) {
                        "health.permissions" -> {
                            // A deliberate permission review takes priority over a silent read.
                            // Retire the read's page lease before opening the OS screen.
                            if (production && !healthPermissionReturnPending) {
                                val metrics = request.optJSONArray("metrics")
                                val values = if (metrics == null) emptyList() else
                                    (0 until metrics.length()).map { metrics.optString(it) }
                                val selected = if (values.isEmpty()) null else
                                    Connected360V46PermissionPolicy.parseScopes(values)
                                if (metrics != null && values.isNotEmpty() && selected == null) {
                                    replyError(replyProxy, id, "M26_HEALTH_V46_REQUEST_INVALID")
                                    return
                                }
                                resetReadApproval()
                                readFence.retire()
                                val next = android.content.Intent(
                                    this@Connected360SecureWebViewActivity,
                                    Connected360HealthPermissionsActivity::class.java
                                )
                                if (selected != null)
                                    next.putStringArrayListExtra(
                                        Connected360V46PermissionPolicy.EXTRA_SCOPES,
                                        ArrayList(selected)
                                    )
                                healthPermissionReturnPending = true
                                startActivity(next)
                            } else replyError(replyProxy,id,"M26_HEALTH_ACTION_UNSUPPORTED")
                        }
                        "status" -> {
                            // Kept false on purpose: this is not the certified automatic bridge.
                            val response = JSONObject()
                                .put("schema", if (production)
                                    "iberfit.connected360.native.bridge.v1"
                                else "iberfit.connected360.qa.bridge.v1")
                                .put("requestId", id)
                                .put("available", production)
                                .put("connected", production)
                                .put("reason", if (production) "ANDROID_RELEASE_LOCAL_READER" else
                                    "M26_NATIVE_BRIDGE_NOT_CERTIFIED")
                            replyProxy.postMessage(response.toString())
                        }
                        "health.readDaily" -> {
                            // V44 daily permissions and V46 consent are independent.
                            // This diagnostic-only legacy API is never a Release reader.
                            if (production) {
                                replyError(replyProxy, id, "M26_HEALTH_ACTION_UNSUPPORTED")
                                return
                            }
                            if (readInFlight || (!production && !oneReadApproved)) {
                                replyError(replyProxy, id, "M26_HEALTH_LOCAL_APPROVAL_REQUIRED")
                                return
                            }
                            if (!production && !Connected360LocalApprovalLease.isCurrent(
                                    approvedAtElapsedMs, SystemClock.elapsedRealtime()
                                )) {
                                resetReadApproval()
                                replyError(replyProxy, id, "M26_HEALTH_LOCAL_APPROVAL_EXPIRED")
                                status.text = "La autorización de prueba ha caducado. Pulsa de nuevo Permitir UNA lectura."
                                return
                            }
                            // Consume approval BEFORE suspension. Bind this read to
                            // exactly the document generation that requested it.
                            resetReadApproval()
                            val documentLease = readFence.capture()
                            val days = request.optInt("days", -1)
                            val metricsArray = request.optJSONArray("metrics")
                            val metrics = if (metricsArray != null) {
                                (0 until metricsArray.length()).mapNotNull {
                                    metricsArray.optString(it).takeIf { v -> v.isNotBlank() }
                                }.toSet()
                            } else emptySet()
                            if (days !in 1..7 || metrics.isEmpty() ||
                                metrics.size > 3 || metrics.any {
                                    it !in IberfitHealthConnectReader.supportedMetrics
                                }) {
                                replyError(replyProxy, id, "M26_HEALTH_REQUEST_INVALID")
                                return
                            }
                            readInFlight = true
                            scope.launch {
                                try {
                                    // Bound the entire OS read (availability, grants and data).
                                    // The web caller expires after 30s; Android must release
                                    // its in-flight guard first to keep manual retry possible.
                                    val (permitted, records) = Connected360ReadBudget.run {
                                        if (HealthConnectClient.getSdkStatus(
                                                this@Connected360SecureWebViewActivity
                                            ) != HealthConnectClient.SDK_AVAILABLE) {
                                            throw IllegalStateException("M26_HEALTH_CONNECT_UNAVAILABLE")
                                        }
                                        val client = HealthConnectClient.getOrCreate(
                                            this@Connected360SecureWebViewActivity
                                        )
                                        val reader = IberfitHealthConnectReader(client)
                                        val granted = reader.grantedMetrics(metrics)
                                        if (granted.isEmpty()) {
                                            throw IllegalStateException("M26_HEALTH_PERMISSION_REQUIRED")
                                        }
                                        granted to reader.readDaily(granted, days)
                                    }
                                    if (!readFence.isCurrent(documentLease) ||
                                        browser !== view || isFinishing || isDestroyed || !trustedTopPage(view)) {
                                        return@launch
                                    }
                                    val summaries = JSONArray()
                                    for (record in records) {
                                        val row = JSONObject()
                                            .put("provider", record.provider)
                                            .put("date", record.date)
                                            .put("acquiredAt", record.acquiredAt)
                                            .put("aggregationTimeZone", record.aggregationTimeZone)
                                        if (record.contributingOriginCount != null) {
                                            row.put("contributingOriginCount", record.contributingOriginCount)
                                        }
                                        if (record.steps != null) row.put("steps", record.steps)
                                        if (record.sleepMinutes != null) row.put("sleepMinutes", record.sleepMinutes)
                                        if (record.restingHeartRate != null) {
                                            row.put("restingHeartRate", record.restingHeartRate)
                                        }
                                        summaries.put(row)
                                    }
                                    // Do not include account identifiers, authentication credentials, grants or fabricated source timestamps.
                                    replyProxy.postMessage(JSONObject()
                                        .put("schema", "iberfit.connected360.qa.read.v1")
                                        .put("requestId", id)
                                        .put("provider", "health_connect")
                                        .put("grantedMetrics", JSONArray(permitted.sorted()))
                                        .put("records", summaries)
                                        .put("persisted", false)
                                        .toString())
                                    status.text = "Lectura local de QA completada. No sincronizada con IBERFIT."
                                } catch (_: Exception) {
                                    if (readFence.isCurrent(documentLease) &&
                                        browser === view && !isFinishing && !isDestroyed && trustedTopPage(view)) {
                                        replyError(replyProxy, id, "M26_HEALTH_PERMISSION_OR_READ_FAILED")
                                        status.text = "Lectura fallida o permiso ausente. Revisa Android."
                                    }
                                } finally {
                                    readInFlight = false
                                }
                            }
                        }
                        "health.readV46" -> {
                            if (readInFlight || (!production && !oneReadApproved)) {
                                replyError(replyProxy, id, "M26_HEALTH_LOCAL_APPROVAL_REQUIRED")
                                return
                            }
                            if (!production && !Connected360LocalApprovalLease.isCurrent(
                                    approvedAtElapsedMs, SystemClock.elapsedRealtime()
                                )) {
                                resetReadApproval()
                                replyError(replyProxy, id, "M26_HEALTH_LOCAL_APPROVAL_EXPIRED")
                                return
                            }
                            val requestedArray = request.optJSONArray("metrics")
                            val requested = if (requestedArray != null) {
                                (0 until requestedArray.length()).mapNotNull {
                                    requestedArray.optString(it).takeIf { value -> value.isNotBlank() }
                                }.toSet()
                            } else emptySet()
                            val maxWorkouts = if (production) request.optInt("maxWorkouts", Connected360WorkoutReadOnlyQa.MAX_WORKOUTS)
                                else Connected360WorkoutReadOnlyQa.MAX_WORKOUTS
                            if (maxWorkouts !in setOf(Connected360WorkoutReadOnlyQa.MAX_WORKOUTS, Connected360WorkoutReadOnlyQa.PRODUCTION_MAX_WORKOUTS) ||
                                (!production && request.has("maxWorkouts")) ||
                                request.optInt("days", -1) != 7 ||
                                requested.isEmpty() || requested.size > 5 ||
                                requested.any { it !in setOf("generalHeartRate", "exerciseSessions",
                                    "steps", "sleepMinutes", "restingHeartRate") }
                            ) {
                                replyError(replyProxy, id, "M26_HEALTH_V46_REQUEST_INVALID")
                                return
                            }
                            val includeSwimming = request.opt("includeSwimming") == true
                            if (request.has("includeSwimming") && (!includeSwimming || !production || "exerciseSessions" !in requested)) {
                                replyError(replyProxy,id,"M26_HEALTH_V46_REQUEST_INVALID")
                                return
                            }
                            val historyDays = if (request.has("workoutHistoryDays"))
                                request.optInt("workoutHistoryDays", -1) else null
                            val cursorHandle = if (request.has("workoutCursor"))
                                request.optString("workoutCursor", "") else null
                            if ((historyDays != null && (!production || historyDays !in setOf(7,30) ||
                                    "exerciseSessions" !in requested)) ||
                                (cursorHandle != null && (historyDays == null || !production ||
                                    !Regex("^[a-f0-9-]{36}$").matches(cursorHandle)))) {
                                replyError(replyProxy,id,"M26_HEALTH_V46_REQUEST_INVALID")
                                return
                            }
                            val elapsedNow=SystemClock.elapsedRealtime()
                            workoutHistoryLeases.entries.removeAll {
                                elapsedNow-it.value.issuedAt !in 0L..historyLeaseMs
                            }
                            val historyLease=cursorHandle?.let { workoutHistoryLeases[it] }
                            if (cursorHandle != null && (historyLease == null ||
                                historyLease.days != historyDays || historyLease.maxWorkouts != maxWorkouts ||
                                historyLease.requested != requested || historyLease.includeSwimming != includeSwimming)) {
                                replyError(replyProxy,id,"M26_HEALTH_V46_CURSOR_INVALID")
                                return
                            }
                            // A new user action is mandatory for every QA read, never an
                            // automatic OS read after a foreground transition.
                            resetReadApproval()
                            val documentLease = readFence.capture()
                            readInFlight = true
                            scope.launch {
                                try {
                                    val (readData, nextHistoryPage) = Connected360ReadBudget.run {
                                        when (HealthConnectClient.getSdkStatus(this@Connected360SecureWebViewActivity)) {
                                            HealthConnectClient.SDK_AVAILABLE -> Unit
                                            HealthConnectClient.SDK_UNAVAILABLE_PROVIDER_UPDATE_REQUIRED ->
                                                throw Connected360ReadFailure(Connected360ReadFailureReason.UPDATE_REQUIRED)
                                            else -> throw Connected360ReadFailure(Connected360ReadFailureReason.UNAVAILABLE)
                                        }
                                        val client = HealthConnectClient.getOrCreate(
                                            this@Connected360SecureWebViewActivity
                                        )
                                        val osPermissions = client.permissionController
                                            .getGrantedPermissions()
                                        val permissionMap = setOf("generalHeartRate", "exerciseSessions",
                                            "steps", "sleepMinutes", "restingHeartRate")
                                        val allowed = requested.filterTo(linkedSetOf()) { metric ->
                                            metric in permissionMap &&
                                                Connected360V46PermissionPolicy.osPermissions(setOf(metric))
                                                    .all { it in osPermissions }
                                        }
                                        if (allowed.isEmpty()) {
                                            throw Connected360ReadFailure(Connected360ReadFailureReason.PERMISSION_REQUIRED)
                                        }
                                        if (historyLease != null && historyLease.allowed != allowed)
                                            throw IllegalStateException("M26_HEALTH_V46_CURSOR_INVALID")
                                        // The first page includes daily observations. Continuing an
                                        // acknowledged workout page must not reread or reupload them.
                                        // Workout-specific pulse still uses the separately allowed scope.
                                        val includeDaily = cursorHandle == null
                                        val daily = if (includeDaily && "generalHeartRate" in allowed) {
                                            Connected360GeneralHeartRateDiagnostic(client)
                                                .readDailyRanges()
                                        } else emptyList()
                                        val workoutRead = if ("exerciseSessions" in allowed) {
                                            val reader=Connected360WorkoutReadOnlyQa(client)
                                            if(historyDays == null) reader.read(includeHeartRate = "generalHeartRate" in allowed, maxWorkouts = maxWorkouts)
                                            else reader.read(includeHeartRate = "generalHeartRate" in allowed, maxWorkouts = maxWorkouts,
                                                historyDays=historyDays, continuation=historyLease?.page)
                                        } else null
                                        val sports=workoutRead?.workouts ?: emptyList()
                                        val healthDaily = if (includeDaily && allowed.any {
                                            it in IberfitHealthConnectReader.supportedMetrics
                                        }) {
                                            IberfitHealthConnectReader(client).readDaily(
                                                allowed.intersect(IberfitHealthConnectReader.supportedMetrics), 7)
                                        } else emptyList()
                                        val data = Connected360V46QaEnvelope.build(
                                            daily, sports, java.time.ZoneId.systemDefault(),
                                            java.time.Instant.now(), maxWorkouts = maxWorkouts, includeSwimming = includeSwimming
                                        )
                                        Triple(allowed, data, healthDaily) to workoutRead?.nextPage
                                    }
                                    val (grantedMetrics,payload,healthDaily)=readData
                                    if (!readFence.isCurrent(documentLease) ||
                                        browser !== view || isFinishing || isDestroyed ||
                                        !trustedTopPage(view)) {
                                        return@launch
                                    }
                                    val dailyRows = JSONArray()
                                    if (production) for (record in healthDaily) {
                                        val zone = java.time.ZoneId.of(record.aggregationTimeZone)
                                        val civil = java.time.LocalDate.parse(record.date)
                                        val (start, end) = cl.iberfit.healthconnect.dayWindow(civil, zone)
                                        val row = JSONObject()
                                            .put("date", record.date)
                                            .put("aggregationTimeZone", record.aggregationTimeZone)
                                            .put("windowStartedAt", start.toString())
                                            .put("windowEndedAt", end.toString())
                                            .put("acquiredAt", record.acquiredAt)
                                        if (record.steps != null && record.steps in 0L..200000L)
                                            row.put("steps", record.steps)
                                        if (record.sleepMinutes != null && record.sleepMinutes in 0L..1440L)
                                            row.put("sleepMinutes", record.sleepMinutes)
                                        if (record.restingHeartRate != null &&
                                            record.restingHeartRate in 25L..240L)
                                            row.put("restingHeartRate", record.restingHeartRate)
                                        if (row.has("steps") || row.has("sleepMinutes") ||
                                            row.has("restingHeartRate")) dailyRows.put(row)
                                    }
                                    val nextHandle=if(historyDays != null && nextHistoryPage != null &&
                                        "exerciseSessions" in grantedMetrics) java.util.UUID.randomUUID().toString() else null
                                    val response = JSONObject()
                                        .put("schema", if (production)
                                            "iberfit.connected360.native.v46.local.v1"
                                        else "iberfit.connected360.qa.v46.local.v1")
                                        .put("requestId", id)
                                        .put("provider", "health_connect")
                                        .put("grantedMetrics", JSONArray(grantedMetrics.sorted()))
                                        .put("envelope", JSONObject(payload).apply {
                                            if (production) {
                                                put("schema", "iberfit.connected360.v46.ingest.v1")
                                                put("dailyHealth", dailyRows)
                                            }
                                        })
                                        .put("persisted", false)
                                        .put("automatic", false)
                                        .apply {
                                            if(historyDays != null && "exerciseSessions" in grantedMetrics) {
                                                put("workoutPage", JSONObject().put("days", historyDays)
                                                    .put("nextCursor", nextHandle ?: JSONObject.NULL))
                                            }
                                        }
                                        .toString()
                                    if (response.length > 32000) {
                                        replyError(replyProxy, id, "M26_HEALTH_V46_RESPONSE_TOO_LARGE")
                                        return@launch
                                    }
                                    if(historyDays != null && "exerciseSessions" in grantedMetrics) {
                                        // Retain exactly the input and next handles; an unacknowledged
                                        // server write can be retried without evicting its input.
                                        workoutHistoryLeases.clear()
                                        if(cursorHandle != null && historyLease != null)
                                            workoutHistoryLeases[cursorHandle]=historyLease
                                        if(nextHandle != null && nextHistoryPage != null) {
                                            workoutHistoryLeases[nextHandle]=WorkoutHistoryLease(
                                                nextHistoryPage,historyDays,maxWorkouts,requested,grantedMetrics,SystemClock.elapsedRealtime(),includeSwimming)
                                        }
                                    }
                                    replyProxy.postMessage(response)
                                    status.text = if (production)
                                        "Lectura local completada. IBERFIT verifica los permisos antes de guardar."
                                    else "Lectura V46 local completada. No se han enviado datos a IBERFIT."
                                } catch (error: Exception) {
                                    if (readFence.isCurrent(documentLease) &&
                                        browser === view && !isFinishing && !isDestroyed &&
                                        trustedTopPage(view)) {
                                        val code = connected360ReadFailureCode(error, production)
                                        replyError(replyProxy, id, code)
                                        status.text = "Lectura V46 no disponible. Revisa permisos y vuelve a intentar."
                                    }
                                } finally {
                                    readInFlight = false
                                }
                            }
                        }
                        else -> replyError(replyProxy, id, "M26_HEALTH_ACTION_UNSUPPORTED")
                    }
                }
            }
        )
        // Separate origin-bound export channel: no changes to the health protocol.
        WebViewCompat.addWebMessageListener(
            view, SessionPdfExportLease.CHANNEL,
            setOf(Connected360OriginGate.origin(production)),
            object : WebViewCompat.WebMessageListener {
                override fun onPostMessage(target: WebView, message: WebMessageCompat,
                    sourceOrigin: Uri, isMainFrame: Boolean, replyProxy: JavaScriptReplyProxy) {
                    if (target !== view || isFinishing || isDestroyed ||
                        !Connected360OriginGate.trusted(sourceOrigin.scheme, sourceOrigin.host,
                            sourceOrigin.port, sourceOrigin.userInfo, isMainFrame, production) ||
                        !trustedTopPage(view)) return
                    val raw = message.data ?: return
                    if (raw == "invalidate") { pdfExport.retire(); return }
                    if (!hasWindowFocus() || !pdfExport.begin(raw, SystemClock.elapsedRealtime())) {
                        pdfNotice("No se pudo preparar el PDF. Cierra la exportación anterior o revisa el tamaño.")
                        return
                    }
                    try {
                        pdfExpiryHandler.postDelayed(pdfExpire, SessionPdfExportLease.TTL_MS)
                        pdfPicker.launch(SessionPdfExportLease.FILENAME)
                    } catch (_: Exception) {
                        pdfExpiryHandler.removeCallbacks(pdfExpire)
                        pdfExport.retire()
                        pdfExport.finish(SystemClock.elapsedRealtime())
                        pdfNotice("No se pudo abrir el selector de documentos.")
                    }
                }
            }
        )
        // Isolated debug pilot: production never exposes this channel.
        if (!production) {
            freeBleQa = Connected360FreeBleQaChannel(this, view) {
                !isFinishing && !isDestroyed && browser === view && hasWindowFocus() && trustedTopPage(view)
            }
            root.addView(Button(this).apply {
                text = "Habilitar pulsómetro de prueba (QA)"
                setOnClickListener {
                    status.text = if (freeBleQa?.arm() == true) "Pulsómetro de prueba habilitado para esta página."
                        else "Selecciona y prueba un pulsómetro preferido en el banco Bluetooth QA primero."
                }
            })
            freeGpsQa = Connected360FreeGpsQaChannel(this, view) {
                !isFinishing && !isDestroyed && browser === view && hasWindowFocus() && trustedTopPage(view)
            }
            root.addView(Button(this).apply {
                text = "Habilitar GPS nativo de prueba (QA)"
                setOnClickListener {
                    status.text = if (freeGpsQa?.arm() == true) "GPS nativo de prueba habilitado para esta página."
                        else "Concede ubicación precisa y notificaciones desde IBERFIT GPS QA primero."
                }
            })
        }
        if (!production) {
            nativeBindingQa = Connected360NativeBindingQaChannel(this, view) {
                !isFinishing && !isDestroyed && browser === view && (hasWindowFocus() || nativeBindingQa?.hasOwnApprovalDialog() == true) && trustedTopPage(view)
            }
            nativeCaptureQa = Connected360NativeBindingQaChannel(this, view, captureOnly = true) {
                !isFinishing && !isDestroyed && browser === view && hasWindowFocus() && trustedTopPage(view)
            }
            root.addView(Button(this).apply {
                text = "Solicitar caminata GPS autenticada (QA, primer plano)"
                setOnClickListener {
                    status.text = if (nativeCaptureQa?.armCapture(this@Connected360SecureWebViewActivity) == true) "Solicitando autorización QA; no indica captura iniciada."
                        else "No se pudo solicitar la captura QA."
                }
            })
            root.addView(Button(this).apply {
                text = "Finalizar caminata autenticada (QA)"
                setOnClickListener {
                    status.text = if (nativeCaptureQa?.finishCapture(this@Connected360SecureWebViewActivity) == true) "Finalización solicitada; comprueba el historial."
                        else "No hay una captura QA que pueda finalizarse."
                }
            })
            root.addView(Button(this).apply {
                text = "Autorizar identidad del reloj (QA)"
                setOnClickListener {
                    status.text = if (nativeBindingQa?.armWearLink() == true) "Comprobando la identidad para el reloj seleccionado."
                        else "Selecciona el reloj y abre tu cuenta de cliente antes de autorizarlo."
                }
            })
            root.addView(Button(this).apply {
                text = "Habilitar historial deportivo privado (QA)"
                setOnClickListener {
                    status.text = if (nativeBindingQa?.armHistory() == true) "Lectura de historial QA habilitada para esta página."
                        else "No se pudo habilitar el historial privado."
                }
            })
        }
        if (production && IBERFITLegacySportAdmission.productionEnabled(this)) {
            nativeBindingQa = Connected360NativeBindingQaChannel(this, view) {
                !isFinishing && !isDestroyed && browser === view &&
                    (hasWindowFocus() || nativeBindingQa?.hasOwnApprovalDialog() == true) && trustedTopPage(view)
            }
            root.addView(Button(this).apply {
                text = "Vincular reloj"
                setOnClickListener { selectProductionWatch(view) }
            })
        }
        root.addView(view, LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT, 0, 1f
        ))
        view.loadUrl(Connected360OriginGate.origin(production) + "/m26/")
    }

    private var wearSelectionRevision = 0L
    private var wearSelectionDialog: AlertDialog? = null
    private fun selectProductionWatch(view: WebView) {
        if (!IBERFITLegacySportAdmission.productionEnabled(this) || nativeBindingQa == null || !trustedTopPage(view)) return
        val revision = ++wearSelectionRevision
        wearSelectionDialog?.dismiss()
        val preference = Connected360WearQaPreference(this)
        fun current() = !isFinishing && !isDestroyed && browser === view && revision == wearSelectionRevision && trustedTopPage(view)
        fun notice(text: String) { if (current()) Toast.makeText(this, text, Toast.LENGTH_SHORT).show() }
        fun arm() {
            // Native confirmation only. Wait for the selection dialog to relinquish focus.
            view.postDelayed({
                if (current() && hasWindowFocus()) {
                    if (nativeBindingQa?.armWearLink() == true) {
                        nativeBindingQa?.armHistory()
                        notice("Abre IBERFIT en tu reloj para confirmar la vinculación.")
                    } else notice("Abre tu cuenta de cliente y comprueba la conexión del reloj.")
                }
            }, 350)
        }
        runCatching {
            Wearable.getNodeClient(this).connectedNodes.addOnSuccessListener { nodes ->
                if (!current()) return@addOnSuccessListener
                val offered = IBERFITWearPreferredPeer.selectable(nodes.map { it.id })
                if (offered.isEmpty()) { notice("No hay relojes disponibles. Abre IBERFIT en el reloj."); return@addOnSuccessListener }
                val remembered = preference.load()
                if (remembered != null) {
                    if (remembered in offered) arm() else notice("Tu reloj vinculado no está conectado. Comprueba la conexión.")
                    return@addOnSuccessListener
                }
                val labels = offered.map { id -> nodes.first { it.id == id }.displayName.take(80).replace(Regex("[\\p{Cntrl}]"), " ").ifBlank { "Reloj" } }.toTypedArray()
                wearSelectionDialog = AlertDialog.Builder(this).setTitle("Elige tu reloj")
                    .setItems(labels) { _, index ->
                        if (!current()) return@setItems
                        Wearable.getNodeClient(this).connectedNodes.addOnSuccessListener { fresh ->
                            if (!current()) return@addOnSuccessListener
                            val selected = IBERFITWearPreferredPeer.confirm(offered[index], offered, fresh.map { it.id })
                            if (selected != null && preference.save(selected)) arm()
                            else notice("No se pudo guardar el reloj. Comprueba la conexión.")
                        }.addOnFailureListener { notice("No se pudo comprobar el reloj.") }
                    }.setNegativeButton("Ahora no", null).create()
                wearSelectionDialog?.show()
            }.addOnFailureListener { notice("No se pudo buscar el reloj.") }
        }.onFailure { notice("No se pudo buscar el reloj.") }
    }

    private fun replyError(proxy: JavaScriptReplyProxy, id: String, code: String) {
        proxy.postMessage(JSONObject()
            .put("schema", if (production)
                "iberfit.connected360.native.error.v1"
            else "iberfit.connected360.qa.error.v1")
            .put("requestId", id)
            .put("error", code)
            .toString())
    }

    override fun onResume() {
        super.onResume()
        if (!production || !healthPermissionReturnPending) return
        healthPermissionReturnPending = false
        val view = browser ?: return
        // A WebView can remain in the same document when the OS permission
        // screen closes. Explicitly resume the owner-scoped foreground
        // reconciler without reading data inside the native Activity.
        view.post {
            if (!isFinishing && !isDestroyed && browser === view && trustedTopPage(view)) {
                view.evaluateJavascript(
                    "window.dispatchEvent(new Event('m26:native-health-permissions-returned'));",
                    null
                )
            }
        }
    }

    @Deprecated("Deprecated in Android")
    override fun onBackPressed() {
        val view = browser
        if (view?.canGoBack() == true) view.goBack() else super.onBackPressed()
    }

    override fun onSaveInstanceState(outState: Bundle) {
        outState.putBoolean("sessionPdfPickerOutstanding", pdfExport.pickerOutstanding)
        super.onSaveInstanceState(outState)
    }

    override fun onWindowFocusChanged(hasFocus: Boolean) {
        super.onWindowFocusChanged(hasFocus)
        if (!hasFocus) {
            if (nativeBindingQa?.hasOwnApprovalDialog() != true) nativeBindingQa?.retire()
            nativeCaptureQa?.retire()
        }
    }

    override fun onPause() {
        freeBleQa?.retire()
        freeGpsQa?.retire(); nativeBindingQa?.retire(); nativeCaptureQa?.retire()
        wearSelectionRevision++; wearSelectionDialog?.dismiss(); wearSelectionDialog=null
        super.onPause()
    }

    override fun onStop() {
        freeBleQa?.retire()
        freeGpsQa?.retire(); nativeBindingQa?.retire(); nativeCaptureQa?.retire()
        resetReadApproval()
        readFence.retire()
        super.onStop()
    }

    override fun onDestroy() {
        freeBleQa?.destroy()
        nativeBindingQa?.destroy()
        nativeCaptureQa?.destroy(); nativeCaptureQa = null
        nativeBindingQa = null
        freeGpsQa?.destroy()
        freeGpsQa = null
        freeBleQa = null
        workoutHistoryLeases.clear()
        pdfExpiryHandler.removeCallbacks(pdfExpire)
        pdfExport.retire()
        readFence.retire()
        scope.cancel()
        resetReadApproval()
        browser?.let {
            it.stopLoading()
            it.loadUrl("about:blank")
            it.destroy()
        }
        browser = null
        super.onDestroy()
    }
}
