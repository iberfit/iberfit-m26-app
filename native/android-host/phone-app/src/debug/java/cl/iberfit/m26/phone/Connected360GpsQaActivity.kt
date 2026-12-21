package cl.iberfit.m26.phone

import cl.iberfit.nativebridge.runtime.IBERFITLegacySportAdmission
import android.Manifest
import android.app.Activity
import android.content.Intent
import android.content.pm.PackageManager
import android.os.*
import android.widget.*
import java.util.Locale

/** Standalone QA surface. Opening it, including via an Intent, never starts GPS. */
class Connected360GpsQaActivity : Activity() {
    private val handler = Handler(Looper.getMainLooper())
    private lateinit var status: TextView
    private lateinit var start: Button
    private lateinit var stop: Button
    private var pending = false
    private val refresh = object : Runnable {
        override fun run() { render(); handler.postDelayed(this, 1000) }
    }
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val layout = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; setPadding(24, 24, 24, 24) }
        layout.addView(TextView(this).apply { text = "IBERFIT · GPS QA"; textSize = 24f })
        layout.addView(TextView(this).apply { text = "Prueba local con pantalla bloqueada. Requiere ubicación precisa y notificaciones. No guarda rutas ni envía datos. La captura termina al detenerla o al cerrar la tarea."; textSize = 16f })
        status = TextView(this).apply { textSize = 18f }; layout.addView(status)
        start = Button(this).apply { text = "Iniciar prueba GPS"; setOnClickListener { requestStart() } }; layout.addView(start)
        stop = Button(this).apply { text = "Detener captura"; setOnClickListener { if (!Connected360GpsQaService.bridgeLease.busy) stopService(Intent(this@Connected360GpsQaActivity, Connected360GpsQaService::class.java)); pending = false; render() } }; layout.addView(stop)
        setContentView(ScrollView(this).apply { addView(layout) })
    }
    private fun requestStart() {
        if (!IBERFITLegacySportAdmission.allows(this)) { status.text="Inicia la actividad desde el reloj vinculado.";return }
        if (Connected360AthleticQaService.busy || Connected360AthleticQaService.shutdownUncertain || pending || Connected360GpsQaService.active || Connected360GpsQaService.bridgeLease.busy || Connected360GpsQaService.shutdownUncertain) return
        val needed = mutableListOf<String>()
        if (checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) != PackageManager.PERMISSION_GRANTED) {
            needed.add(Manifest.permission.ACCESS_FINE_LOCATION); needed.add(Manifest.permission.ACCESS_COARSE_LOCATION)
        }
        if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) needed.add(Manifest.permission.POST_NOTIFICATIONS)
        // Require a new visible tap after OS authorization. No automatic or background start.
        if (needed.isNotEmpty()) { requestPermissions(needed.toTypedArray(), 360); return }
        try {
            pending = true; start.isEnabled = false
            startForegroundService(Intent(this, Connected360GpsQaService::class.java).setAction(Connected360GpsQaService.START))
            handler.postDelayed({ pending = false; render() }, 3000)
        } catch (_: Exception) { pending = false; status.text = "No se pudo iniciar la captura."; start.isEnabled = true }
    }
    private fun render() {
        if (Connected360AthleticQaService.busy || Connected360AthleticQaService.shutdownUncertain || Connected360GpsQaService.bridgeLease.busy) {
            status.text = "GPS reservado por el piloto de entrenamiento."
            start.isEnabled = false; stop.isEnabled = false; return
        }
        if (Connected360GpsQaService.shutdownUncertain) {
            status.text = "No se confirmó la retirada del receptor GPS. Cierra IBERFIT por completo antes de otra prueba."
            start.isEnabled = false; stop.isEnabled = false; return
        }
        val active = Connected360GpsQaService.active; val s = Connected360GpsQaService.snapshot
        val label = when(s?.state) { "tracking" -> "Recibiendo GPS"; "acquiring" -> "Buscando señal"; "weak" -> "Señal interrumpida"; "permission-required", "permission-revoked" -> "Faltan permisos"; "unavailable", "provider-disabled" -> "GPS o notificación no disponibles"; "interrupted" -> "Captura finalizada"; "stopped" -> "Detenida"; "time-limit" -> "Límite de prueba"; else -> "Sin captura" }
        status.text = "$label\nMuestras válidas: ${s?.accepted ?: 0}\nDescartadas: ${s?.rejected ?: 0}\nDistancia orientativa: ${String.format(Locale.getDefault(), "%.2f", (s?.meters ?: 0.0)/1000)} km\nRecepciones válidas con pantalla no interactiva: ${s?.nonInteractiveReceipts ?: 0}\nIntervalo entre primera y última recepción no interactiva: ${(s?.nonInteractiveReceiptSpanMs ?: 0L)/1000} s"
        start.isEnabled = !active && !pending; stop.isEnabled = active || pending
    }
    override fun onResume() { super.onResume(); handler.removeCallbacks(refresh); refresh.run() }
    override fun onPause() { handler.removeCallbacks(refresh); super.onPause() }
    override fun onDestroy() { handler.removeCallbacksAndMessages(null); super.onDestroy() }
}
