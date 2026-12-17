package cl.iberfit.m26.phone

import android.app.Activity
import android.content.Intent
import android.content.pm.ApplicationInfo
import android.net.Uri
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.widget.Button
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import androidx.wear.remote.interactions.RemoteActivityHelper
import cl.iberfit.nativebridge.runtime.IBERFITWearPeerSession
import com.google.android.gms.tasks.Tasks
import com.google.android.gms.wearable.CapabilityClient
import com.google.android.gms.wearable.Wearable

internal object Connected360WearSetupPolicy {
    data class Peer(val id: String, val name: String, val detected: Boolean)
    fun peers(nodes: List<Pair<String, String>>, capable: Set<String>): List<Peer> = nodes
        .filter { IBERFITWearPeerSession.validId(it.first) }.distinctBy { it.first }
        .map { (id, name) -> Peer(id, name.filterNot { it.isISOControl() }.take(60).ifBlank { "Reloj Wear OS" }, id in capable) }
    fun storeAllowed(production: Boolean, selected: String, fresh: List<String>): Boolean =
        production && IBERFITWearPeerSession.validId(selected) && selected in fresh
}

/**
 * Local discovery only. Capability presence is not account binding, consent,
 * a health permission, or proof of a live workout. No device IDs leave Android.
 */
class Connected360WearSetupActivity : Activity() {
    private val handler = Handler(Looper.getMainLooper())
    private val uiExecutor = java.util.concurrent.Executor { handler.post(it) }
    private val production get() = (applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE) == 0
    private lateinit var status: TextView
    private lateinit var devices: LinearLayout
    private lateinit var refresh: Button
    private var generation = 0L
    private var visible = false
    private var pendingInstall: java.util.concurrent.Future<*>? = null
    private fun current(revision: Long) = visible && !isFinishing && !isDestroyed && generation == revision

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        status = TextView(this).apply { textSize = 16f }
        devices = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        refresh = Button(this).apply { text = "Volver a comprobar"; setOnClickListener { discover() } }
        val content = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            val padding = (24 * resources.displayMetrics.density).toInt()
            setPadding(padding, padding, padding, padding)
            addView(TextView(this@Connected360WearSetupActivity).apply {
                text = "Tu reloj IBERFIT"; textSize = 24f
            })
            addView(TextView(this@Connected360WearSetupActivity).apply {
                text = "Comprueba si IBERFIT está disponible en tu reloj Wear OS. Detectar el reloj no concede permisos de salud ni autoriza compartir datos."
            })
            addView(status)
            addView(devices)
            addView(refresh)
            addView(Button(this@Connected360WearSetupActivity).apply {
                text = "Volver a IBERFIT"; setOnClickListener { finish() }
            })
        }
        setContentView(ScrollView(this).apply { addView(content) })
    }

    override fun onResume() {
        super.onResume()
        visible = true
        discover()
    }

    override fun onPause() {
        visible = false
        generation++
        handler.removeCallbacksAndMessages(null)
        pendingInstall?.cancel(false)
        pendingInstall = null
        super.onPause()
    }

    private fun discover() {
        if (!visible) return
        pendingInstall?.cancel(false)
        pendingInstall = null
        val revision = ++generation
        handler.removeCallbacksAndMessages(null)
        devices.removeAllViews()
        refresh.isEnabled = false
        status.text = "Buscando relojes conectados…"
        val timeout = Runnable { if (current(revision)) fail("La comprobación ha tardado demasiado. Reintenta.") }
        handler.postDelayed(timeout, 8000)
        try {
            val nodes = Wearable.getNodeClient(this).connectedNodes
            val capability = Wearable.getCapabilityClient(this)
                .getCapability("iberfit_wear_setup_v1", CapabilityClient.FILTER_REACHABLE)
            Tasks.whenAll(nodes, capability).addOnCompleteListener(this) { task ->
                if (!current(revision)) return@addOnCompleteListener
                handler.removeCallbacks(timeout)
                if (!task.isSuccessful) { fail("No se pudo comprobar Wear OS. Revisa la conexión del teléfono."); return@addOnCompleteListener }
                val connected = Connected360WearSetupPolicy.peers(nodes.result.map { it.id to it.displayName },
                    capability.result.nodes.map { it.id }.toSet())
                if (connected.isEmpty()) {
                    status.text = "No hay relojes Wear OS conectados. Vincula tu reloj con Galaxy Wearable o los ajustes del teléfono y reintenta."
                } else {
                    status.text = "Relojes detectados: ${connected.size}. Selecciona solo el que quieres configurar."
                    connected.forEach { node ->
                        val name = node.name
                        val detected = node.detected
                        devices.addView(TextView(this).apply {
                            text = name + if (detected) "\nIBERFIT detectada · vinculación sanitaria aún no verificada"
                            else "\nVersión compatible de IBERFIT no detectada"
                        })
                        if (!detected && production) devices.addView(Button(this).apply {
                            text = "Buscar IBERFIT en Google Play del reloj"
                            setOnClickListener { openStore(node.id, revision) }
                        })
                    }
                    if (!production) devices.addView(TextView(this).apply {
                        text = "Versión QA: no se abre la ficha de producción ni se mezclan instalaciones."
                    })
                }
                refresh.isEnabled = true
            }
        } catch (_: Exception) { if (current(revision)) fail("Wear OS no está disponible. Puedes reintentar.") }
    }

    private fun fail(message: String) {
        generation++
        handler.removeCallbacksAndMessages(null)
        pendingInstall?.cancel(false)
        pendingInstall = null
        devices.removeAllViews()
        status.text = message
        refresh.isEnabled = true
    }

    private fun openStore(nodeId: String, revision: Long) {
        if (!production || !current(revision) || !IBERFITWearPeerSession.validId(nodeId)) return
        // No broadcast target, arbitrary URI, silent installer or health permission.
        val request = ++generation
        devices.removeAllViews()
        refresh.isEnabled = false
        status.text = "Comprobando el reloj seleccionado…"
        val timeout = Runnable { if (current(request)) fail("No se confirmó la apertura de Google Play. Reintenta o revisa el reloj.") }
        handler.postDelayed(timeout, 12000)
        try {
            Wearable.getNodeClient(this).connectedNodes.addOnCompleteListener(this) { nodes ->
                if (!current(request)) return@addOnCompleteListener
                if (!nodes.isSuccessful || !Connected360WearSetupPolicy.storeAllowed(production, nodeId, nodes.result.map { it.id })) {
                    fail("El reloj seleccionado ya no está conectado."); return@addOnCompleteListener
                }
                try {
                    val intent = Intent(Intent.ACTION_VIEW, Uri.parse("market://details?id=cl.iberfit.m26"))
                        .addCategory(Intent.CATEGORY_BROWSABLE)
                    val future = RemoteActivityHelper(this, uiExecutor).startRemoteActivity(intent, nodeId)
                    pendingInstall = future
                    future.addListener({
                        if (current(request)) {
                            handler.removeCallbacks(timeout)
                            pendingInstall = null
                            if (runCatching { future.get() }.isSuccess) {
                                status.text = "Solicitud enviada a Google Play. Si la versión está disponible, confirma la instalación en el reloj. Después vuelve a comprobar."
                                refresh.isEnabled = true
                            } else fail("No se pudo abrir Google Play en ese reloj. Revisa la conexión o abre la tienda en el reloj.")
                        }
                    }, uiExecutor)
                } catch (_: Exception) { if (current(request)) fail("No se pudo abrir Google Play en ese reloj.") }
            }
        } catch (_: Exception) { if (current(request)) fail("No se pudo comprobar el reloj seleccionado.") }
    }
}
