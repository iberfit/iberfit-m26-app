package cl.iberfit.m26.phone

import cl.iberfit.nativebridge.runtime.IBERFITLegacySportAdmission
import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.app.AlertDialog
import android.bluetooth.BluetoothManager
import android.content.pm.PackageManager
import android.os.Build
import android.os.Bundle
import android.widget.Button
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import cl.iberfit.nativebridge.ble.IBERFITAndroidBleHeartRateTransport
import cl.iberfit.nativebridge.ble.IBERFITBleDeviceDiscoveryListener
import cl.iberfit.nativebridge.ble.IBERFITBleDeviceDiscoveryManager
import cl.iberfit.nativebridge.ble.IBERFITBleDiscoveredDevice
import cl.iberfit.nativebridge.ble.IBERFITBleDiscoveryState
import cl.iberfit.nativebridge.ble.IBERFITBleHeartRateProvider
import cl.iberfit.nativebridge.ble.IBERFITBlePreferredDeviceStore
import cl.iberfit.nativebridge.heartrate.IBERFITHeartRateProviderError
import cl.iberfit.nativebridge.heartrate.IBERFITHeartRateProviderListener
import cl.iberfit.nativebridge.heartrate.IBERFITHeartRateProviderSnapshot
import cl.iberfit.nativebridge.heartrate.IBERFITHeartRateProviderState
import cl.iberfit.nativebridge.heartrate.IBERFITHeartRateSample
import cl.iberfit.nativebridge.heartrate.IBERFITHeartRateSessionContext
import cl.iberfit.nativebridge.runtime.IBERFITWearDataLayerRuntime
import cl.iberfit.nativebridge.runtime.IBERFITWearPreferredPeer
import com.google.android.gms.wearable.Wearable
import java.util.UUID
import org.json.JSONObject
import kotlin.math.roundToInt

class PhoneMainActivity : Activity() {
    private lateinit var status:
        TextView

    private lateinit var deviceStatus:
        TextView

    private lateinit var preferredStatus:
        TextView

    private lateinit var deviceList:
        LinearLayout

    private lateinit var dataLayer:
        IBERFITWearDataLayerRuntime

    private lateinit var discovery:
        IBERFITBleDeviceDiscoveryManager

    private lateinit var preferredStore:
        IBERFITBlePreferredDeviceStore

    private lateinit var wearPreference: Connected360WearQaPreference
    private lateinit var wearSelectionStatus: TextView
    private var wearSelectionRevision = 0L
    private var wearSelectionDialog: AlertDialog? = null
    private var wearDestroyed = false
    private var wearStopPending = false
    private var wearCommandRevision = 0L
    private val wearCaptureToken = Any()

    private var executionId:
        String? = null

    private var pendingBluetoothAction:
        (() -> Unit)? = null

    private var activeBleTestProvider:
        IBERFITBleHeartRateProvider? = null

    private var discoveredDeviceCount =
        0

    override fun onCreate(
        savedInstanceState: Bundle?
    ) {
        super.onCreate(
            savedInstanceState
        )

        // A release build is the CLIENT APP, not the historic Bluetooth QA harness.
        // The real, authenticated IBERFIT site runs inside an exact-origin WebView.
        // DEBUG retains the test harness and its independent .qa package.
        if ((applicationInfo.flags and android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE) == 0) {
            startActivity(android.content.Intent(this, Connected360SecureWebViewActivity::class.java))
            finish()
            return
        }

        val brandMarkSize =
            resources.getDimensionPixelSize(
                R.dimen.iberfit_native_brand_mark
            )

        val brandMark =
            ImageView(this).apply {
                setImageResource(
                    R.drawable.iberfit_brand_mark_2027
                )
                adjustViewBounds =
                    true
                scaleType =
                    ImageView.ScaleType.FIT_CENTER
                contentDescription =
                    null
                layoutParams =
                    LinearLayout.LayoutParams(
                        brandMarkSize,
                        brandMarkSize
                    ).apply {
                        bottomMargin =
                            resources.getDimensionPixelSize(
                                R.dimen.iberfit_space_3
                            )
                    }
            }

        status =
            TextView(this).apply {
                text =
                    "IBERFIT Phone · DataLayer preparado"
                textSize =
                    18f
            }

        wearPreference = Connected360WearQaPreference(this)
        wearSelectionStatus = TextView(this)
        val selectWatch = Button(this).apply {
            text = "Elegir reloj de prueba"
            setOnClickListener { chooseWearPeer() }
        }
        val forgetWatch = Button(this).apply {
            text = "Olvidar reloj de prueba"
            setOnClickListener {
                if (executionId != null || wearStopPending || (!Connected360WearQaCapture.gate.available() && !Connected360WearQaCapture.gate.isUncertain())) {
                    status.text = "Finaliza la prueba antes de cambiar el reloj."
                } else {
                    wearSelectionRevision++
                    wearSelectionDialog?.dismiss()
                    if (!wearPreference.clear()) status.text = "No se pudo guardar el cambio."
                    refreshWearSelection()
                }
            }
        }
        refreshWearSelection()

        val start =
            Button(this).apply {
                text =
                    "Iniciar en reloj"

                setOnClickListener {
                    sendCommand(
                        "start"
                    )
                }
            }

        val pause =
            Button(this).apply {
                text =
                    "Pausar en reloj"

                setOnClickListener {
                    sendCommand(
                        "pause"
                    )
                }
            }

        val resume =
            Button(this).apply {
                text =
                    "Reanudar en reloj"

                setOnClickListener {
                    sendCommand(
                        "resume"
                    )
                }
            }

        val stop =
            Button(this).apply {
                text =
                    "Detener en reloj"

                setOnClickListener {
                    sendCommand(
                        "stop"
                    )
                }
            }

        val healthConnectQa = Button(this).apply {
            text = "Health Connect · probar permisos locales"
            setOnClickListener {
                startActivity(
                    android.content.Intent(
                        this@PhoneMainActivity,
                        Connected360HealthPermissionsActivity::class.java
                    )
                )
            }
        }

        val webBridgeQa = Button(this).apply {
            text = "IBERFIT Canary · probar canal web seguro"
            setOnClickListener {
                startActivity(
                    android.content.Intent(
                        this@PhoneMainActivity,
                        Connected360SecureWebViewActivity::class.java
                    )
                )
            }
        }

        val devicesTitle =
            TextView(this).apply {
                text =
                    "Dispositivos"
                textSize =
                    22f

                setPadding(
                    0,
                    40,
                    0,
                    8
                )
            }

        deviceStatus =
            TextView(this).apply {
                text =
                    "Añade un pulsómetro Bluetooth compatible."
            }

        preferredStatus =
            TextView(this)

        val addDevice =
            Button(this).apply {
                text =
                    "Añadir dispositivo"

                setOnClickListener {
                    ensureBluetoothPermissions {
                        beginDiscovery()
                    }
                }
            }

        val testPreferred =
            Button(this).apply {
                text =
                    "Probar dispositivo preferido"

                setOnClickListener {
                    ensureBluetoothPermissions {
                        testPreferredDevice()
                    }
                }
            }

        val forgetPreferred =
            Button(this).apply {
                text =
                    "Olvidar dispositivo preferido"

                setOnClickListener {
                    preferredStore.clear()
                    refreshPreferredStatus()
                    deviceStatus.text =
                        "Dispositivo preferido eliminado."
                }
            }

        deviceList =
            LinearLayout(this).apply {
                orientation =
                    LinearLayout.VERTICAL
            }

        val content =
            LinearLayout(this).apply {
                orientation =
                    LinearLayout.VERTICAL

                setPadding(
                    32,
                    48,
                    32,
                    32
                )

                addView(brandMark)
                addView(status)
                addView(wearSelectionStatus)
                addView(selectWatch)
                addView(forgetWatch)
                addView(start)
                addView(pause)
                addView(resume)
                addView(stop)
                // Uncertified diagnostics stay hidden in release apps.
                if (
                    (
                        this@PhoneMainActivity.applicationInfo.flags and
                            android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE
                    ) != 0
                ) {
                    addView(healthConnectQa)
                    addView(webBridgeQa)
                }
                addView(devicesTitle)
                addView(deviceStatus)
                addView(preferredStatus)
                addView(addDevice)
                addView(testPreferred)
                addView(forgetPreferred)
                addView(deviceList)
            }

        val root =
            ScrollView(this).apply {
                addView(content)
            }

        setContentView(root)

        preferredStore =
            IBERFITBlePreferredDeviceStore(
                this
            )

        discovery =
            IBERFITBleDeviceDiscoveryManager(
                context = this,
                listener =
                    object :
                        IBERFITBleDeviceDiscoveryListener {
                        override fun onDiscoveryStateChanged(
                            state: IBERFITBleDiscoveryState
                        ) {
                            runOnUiThread {
                                renderDiscoveryState(
                                    state
                                )
                            }
                        }

                        override fun onDeviceFound(
                            device: IBERFITBleDiscoveredDevice
                        ) {
                            runOnUiThread {
                                addDiscoveredDevice(
                                    device
                                )
                            }
                        }

                        override fun onDiscoveryError(
                            code: String
                        ) {
                            runOnUiThread {
                                deviceStatus.text =
                                    friendlyDiscoveryError(
                                        code
                                    )
                            }
                        }
                    }
            )

        dataLayer =
            IBERFITWearDataLayerRuntime(
                this,
                onSample = {
                    sample ->
                    showSample(
                        sample
                    )
                },
                requiredPeer = { wearPreference.load() },
                onCommand = {
                    action,
                    payload ->
                    runOnUiThread {
                        status.text =
                            "Comando recibido: $action · " +
                                payload.optString(
                                    "executionId"
                                )
                    }
                }
            )

        dataLayer.startListening()
        refreshPreferredStatus()
    }

    private fun refreshWearSelection() {
        wearSelectionStatus.text = if (wearPreference.load() == null)
            "Elige un reloj una sola vez para las pruebas."
        else "Reloj de prueba guardado · se reutilizará automáticamente."
    }

    private fun chooseWearPeer() {
        if (executionId != null || wearStopPending || wearDestroyed || !Connected360WearQaCapture.gate.available()) {
            status.text = "Finaliza la prueba antes de cambiar el reloj."; return
        }
        val revision = ++wearSelectionRevision
        wearSelectionDialog?.dismiss()
        fun current() = !wearDestroyed && revision == wearSelectionRevision && executionId == null && !wearStopPending && Connected360WearQaCapture.gate.available()
        status.text = "Buscando dispositivos Wear OS…"
        runCatching {
            Wearable.getNodeClient(this).connectedNodes.addOnSuccessListener { nodes ->
                if (!current()) return@addOnSuccessListener
                val offered = IBERFITWearPreferredPeer.selectable(nodes.map { it.id })
                if (offered.isEmpty()) { status.text = "No hay dispositivos Wear OS disponibles. Abre IBERFIT en tu reloj e inténtalo de nuevo."; return@addOnSuccessListener }
                val labels = offered.mapIndexed { index, id ->
                    val name = nodes.first { it.id == id }.displayName.take(80).replace(Regex("[\\p{Cntrl}]"), " ")
                    "${index + 1}. ${name.ifBlank { "Reloj" }}"
                }.toTypedArray()
                wearSelectionDialog = AlertDialog.Builder(this)
                    .setTitle("¿Qué reloj quieres vincular?")
                    .setItems(labels) { _, index ->
                        if (!current()) return@setItems
                        val selected = offered[index]
                        // The exact node must still be connected when the user confirms.
                        runCatching {
                            Wearable.getNodeClient(this).connectedNodes.addOnSuccessListener confirm@{ fresh ->
                                if (!current()) return@confirm
                                val valid = IBERFITWearPreferredPeer.confirm(selected, offered, fresh.map { it.id })
                                status.text = if (valid != null && wearPreference.save(valid))
                                    "Reloj de prueba guardado. No tendrás que elegirlo de nuevo."
                                else "No se pudo guardar ese reloj. Vuelve a comprobar la conexión."
                                refreshWearSelection()
                            }.addOnFailureListener { if (current()) status.text = "No se pudo comprobar el reloj." }
                        }.onFailure { if (current()) status.text = "No se pudo comprobar el reloj." }
                    }.setNegativeButton("Ahora no", null).create()
                wearSelectionDialog?.show()
            }.addOnFailureListener { if (current()) status.text = "No se pudo buscar relojes." }
        }.onFailure { if (current()) status.text = "No se pudo buscar relojes." }
    }

    private fun sendCommand(action: String) {
        if (wearDestroyed || wearStopPending) return
        if (!IBERFITLegacySportAdmission.allowsCommand(this,action)) { status.text="Inicia la actividad desde tu reloj vinculado.";return }
        if (action == "start") {
            if (executionId != null) { status.text = "Ya hay una prueba en curso. Finalízala primero."; return }
            if (wearPreference.load() == null) { chooseWearPeer(); return }
            if (!Connected360WearQaCapture.gate.claim(wearCaptureToken)) { status.text = "Otra captura del reloj está activa o su cierre no está confirmado."; return }
            wearSelectionRevision++
            wearSelectionDialog?.dismiss()
            executionId = UUID.randomUUID().toString()
        }
        val currentExecution = executionId ?: return
        val revision = ++wearCommandRevision
        if (action == "stop") wearStopPending = true
        status.text = if (action == "start") "Conectando con tu reloj guardado…" else "Comprobando respuesta del reloj…"
        dataLayer.sendCommand(action, currentExecution) { accepted ->
            runOnUiThread {
                if (wearDestroyed || revision != wearCommandRevision || executionId != currentExecution) return@runOnUiThread
                if (action == "stop") { if (accepted) executionId = null; wearStopPending = false }
                if (action == "stop" && accepted) Connected360WearQaCapture.gate.release(wearCaptureToken, true)
                // An uncertain start may have reached the watch: keep the execution
                // until explicit stop, rather than issuing another start blindly.
                status.text = when {
                    accepted && action == "start" -> "Orden aceptada. Esperando frecuencia cardíaca real…"
                    accepted && action == "stop" -> "Prueba finalizada."
                    accepted -> "Orden aceptada por el reloj."
                    action == "stop" -> "Finalización no confirmada. Comprueba el reloj y vuelve a pulsar Detener."
                    else -> "Sin confirmación del reloj. Puedes detener la prueba y volver a intentarlo."
                }
            }
        }
    }

    private fun showSample(
        sample: JSONObject
    ) {
        runOnUiThread {
            val bpm =
                sample.optDouble(
                    "heartRateBpm",
                    Double.NaN
                )

            val provider =
                sample.optString(
                    "provider"
                )

            val sampleExecutionId =
                sample.optString(
                    "executionId"
                )

            status.text =
                "FC recibida: $bpm bpm · " +
                    "$provider · " +
                    sampleExecutionId
                        .ifBlank {
                            "sin executionId"
                        }
        }
    }

    private fun beginDiscovery() {
        activeBleTestProvider
            ?.stop()

        activeBleTestProvider =
            null

        discoveredDeviceCount =
            0

        deviceList.removeAllViews()

        deviceStatus.text =
            "Buscando pulsómetros cercanos…"

        discovery.startScan()
    }

    private fun renderDiscoveryState(
        state: IBERFITBleDiscoveryState
    ) {
        when (state) {
            IBERFITBleDiscoveryState.IDLE ->
                Unit

            IBERFITBleDiscoveryState.SCANNING ->
                deviceStatus.text =
                    "Buscando pulsómetros cercanos…"

            IBERFITBleDiscoveryState.FINISHED ->
                deviceStatus.text =
                    if (
                        discoveredDeviceCount == 0
                    ) {
                        "No encontramos pulsómetros. " +
                            "Acerca el dispositivo y vuelve a intentarlo."
                    } else {
                        "Elige un dispositivo para probarlo."
                    }

            IBERFITBleDiscoveryState.BLUETOOTH_DISABLED ->
                deviceStatus.text =
                    "Activa Bluetooth para buscar dispositivos."

            IBERFITBleDiscoveryState.UNSUPPORTED ->
                deviceStatus.text =
                    "Este teléfono no admite búsqueda Bluetooth LE."

            IBERFITBleDiscoveryState.ERROR ->
                if (
                    deviceStatus.text
                        .toString()
                        .startsWith(
                            "Buscando"
                        )
                ) {
                    deviceStatus.text =
                        "No pudimos completar la búsqueda."
                }
        }
    }

    private fun addDiscoveredDevice(
        device: IBERFITBleDiscoveredDevice
    ) {
        discoveredDeviceCount +=
            1

        val button =
            Button(this).apply {
                text =
                    "${device.displayName}\n" +
                        device.signalLabel

                contentDescription =
                    "Probar ${device.displayName}"

                setOnClickListener {
                    testDevice(
                        device
                    )
                }
            }

        deviceList.addView(
            button
        )

        deviceStatus.text =
            "Selecciona el pulsómetro que quieras usar."
    }

    private fun testDevice(
        device: IBERFITBleDiscoveredDevice
    ) {
        if (!IBERFITLegacySportAdmission.allows(this)) { deviceStatus.text="Vincula el dispositivo desde IBERFIT.";return }
        discovery.stopScan()

        activeBleTestProvider
            ?.stop()

        val transport =
            IBERFITAndroidBleHeartRateTransport(
                context = this,
                device =
                    device.bluetoothDevice,
                deviceId =
                    device.stableId
            )

        val provider =
            IBERFITBleHeartRateProvider(
                transport =
                    transport
            )

        activeBleTestProvider =
            provider

        provider.setListener(
            object :
                IBERFITHeartRateProviderListener {
                override fun onProviderStateChanged(
                    snapshot:
                        IBERFITHeartRateProviderSnapshot
                ) {
                    runOnUiThread {
                        when (
                            snapshot.state
                        ) {
                            IBERFITHeartRateProviderState.CONNECTING,
                            IBERFITHeartRateProviderState.ACQUIRING ->
                                deviceStatus.text =
                                    "Conectando con ${device.displayName}…"

                            IBERFITHeartRateProviderState.ACTIVE ->
                                deviceStatus.text =
                                    "Conectado. Esperando pulsaciones…"

                            IBERFITHeartRateProviderState.ERROR ->
                                deviceStatus.text =
                                    "No pudimos conectar con el dispositivo."

                            else ->
                                Unit
                        }
                    }
                }

                override fun onHeartRateSample(
                    sample:
                        IBERFITHeartRateSample
                ) {
                    preferredStore.save(
                        device
                    )

                    runOnUiThread {
                        deviceStatus.text =
                            "Conectado: ${device.displayName} · " +
                                "${sample.bpm.roundToInt()} bpm\n" +
                                "Guardado como preferido."

                        refreshPreferredStatus()
                    }

                    provider.stop()

                    if (
                        activeBleTestProvider ===
                            provider
                    ) {
                        activeBleTestProvider =
                            null
                    }
                }

                override fun onProviderError(
                    error:
                        IBERFITHeartRateProviderError
                ) {
                    runOnUiThread {
                        deviceStatus.text =
                            friendlyProviderError(
                                error.code
                            )
                    }
                }
            }
        )

        provider.start(
            IBERFITHeartRateSessionContext(
                sessionId =
                    "ble-device-test",
                executionId =
                    "ble-test-" +
                        System.currentTimeMillis(),
                startedAtEpochMs =
                    System.currentTimeMillis()
            )
        )
    }

    @SuppressLint("MissingPermission")
    private fun testPreferredDevice() {
        val preferred =
            preferredStore.load()

        if (preferred == null) {
            deviceStatus.text =
                "Todavía no hay un dispositivo preferido."
            return
        }

        val manager =
            getSystemService(
                BluetoothManager::class.java
            )

        val adapter =
            manager?.adapter

        if (
            adapter == null ||
            !adapter.isEnabled
        ) {
            deviceStatus.text =
                "Activa Bluetooth para conectar el dispositivo."
            return
        }

        val device =
            runCatching {
                adapter.getRemoteDevice(
                    preferred.address
                )
            }.getOrNull()

        if (device == null) {
            deviceStatus.text =
                "No pudimos recuperar el dispositivo guardado. " +
                    "Búscalo de nuevo."
            return
        }

        testDevice(
            IBERFITBleDiscoveredDevice(
                stableId =
                    preferred.stableId,
                displayName =
                    preferred.displayName,
                signalLabel =
                    "Dispositivo preferido",
                bluetoothDevice =
                    device
            )
        )
    }

    private fun refreshPreferredStatus() {
        val preferred =
            preferredStore.load()

        preferredStatus.text =
            if (preferred == null) {
                "Preferido: ninguno"
            } else {
                "Preferido: ${preferred.displayName}"
            }
    }

    private fun friendlyDiscoveryError(
        code: String
    ): String =
        when (code) {
            "BLUETOOTH_PERMISSION_REQUIRED" ->
                "Falta permiso para buscar dispositivos cercanos."

            "BLUETOOTH_SCANNER_UNAVAILABLE" ->
                "Bluetooth no está disponible en este momento."

            else ->
                "No pudimos completar la búsqueda Bluetooth."
        }

    private fun friendlyProviderError(
        code: String
    ): String =
        when (code) {
            "BLUETOOTH_CONNECT_PERMISSION_REQUIRED" ->
                "Falta permiso para conectar con el dispositivo."

            "HEART_RATE_SERVICE_NOT_FOUND",
            "HEART_RATE_MEASUREMENT_NOT_FOUND",
            "HEART_RATE_MEASUREMENT_NOT_NOTIFIABLE" ->
                "El dispositivo no ofrece pulsaciones compatibles."

            else ->
                "No pudimos conectar. Intenta de nuevo."
        }

    private fun ensureBluetoothPermissions(
        action: () -> Unit
    ) {
        val missing =
            requiredBluetoothPermissions()
                .filter {
                    checkSelfPermission(
                        it
                    ) !=
                        PackageManager.PERMISSION_GRANTED
                }

        if (missing.isEmpty()) {
            action()
            return
        }

        pendingBluetoothAction =
            action

        requestPermissions(
            missing.toTypedArray(),
            REQUEST_BLUETOOTH_PERMISSIONS
        )
    }

    private fun requiredBluetoothPermissions():
        Array<String> =
        if (
            Build.VERSION.SDK_INT >=
                Build.VERSION_CODES.S
        ) {
            arrayOf(
                Manifest.permission.BLUETOOTH_SCAN,
                Manifest.permission.BLUETOOTH_CONNECT
            )
        } else {
            arrayOf(
                Manifest.permission.ACCESS_FINE_LOCATION
            )
        }

    override fun onRequestPermissionsResult(
        requestCode: Int,
        permissions: Array<out String>,
        grantResults: IntArray
    ) {
        super.onRequestPermissionsResult(
            requestCode,
            permissions,
            grantResults
        )

        if (
            requestCode !=
                REQUEST_BLUETOOTH_PERMISSIONS
        ) {
            return
        }

        val action =
            pendingBluetoothAction

        pendingBluetoothAction =
            null

        val granted =
            grantResults.isNotEmpty() &&
                grantResults.all {
                    it ==
                        PackageManager.PERMISSION_GRANTED
                }

        if (granted) {
            action?.invoke()
        } else {
            deviceStatus.text =
                "Para añadir un pulsómetro, permite el acceso Bluetooth necesario."
        }
    }

    override fun onDestroy() {
        wearDestroyed = true
        wearSelectionRevision++
        wearSelectionDialog?.dismiss()
        // Keep the listener alive for the bounded stop receipt. A destroyed UI
        // cannot release the watch lease merely because a stop was queued.
        if (::dataLayer.isInitialized) {
            val id = executionId
            if (id != null) dataLayer.sendCommand("stop", id) { confirmed ->
                Connected360WearQaCapture.gate.release(wearCaptureToken, confirmed)
                dataLayer.stopListening()
            } else dataLayer.stopListening()
        }
        activeBleTestProvider
            ?.stop()

        activeBleTestProvider =
            null

        // Release forwards immediately to the authenticated WebView host.
        // No Bluetooth QA harness is initialized on that path: destroying
        // this Activity must never access lateinit properties before init.
        // DEBUG still releases both resources after normal initialization.
        if (::discovery.isInitialized) discovery.stopScan()

        super.onDestroy()
    }

    companion object {
        private const val
            REQUEST_BLUETOOTH_PERMISSIONS =
                5706
    }
}