package cl.iberfit.m26.wear

import android.Manifest
import android.app.Activity
import android.app.AlertDialog
import android.content.pm.PackageManager
import android.os.Build
import android.os.Bundle
import android.widget.Button
import android.widget.ImageView
import android.widget.ScrollView
import cl.iberfit.nativebridge.runtime.IBERFITWearPreferredPeer
import com.google.android.gms.wearable.Wearable
import android.widget.LinearLayout
import android.widget.TextView

class WearMainActivity : Activity() {
    companion object {
        private const val REQUEST_HEART_RATE_PERMISSION = 5704
        private const val REQUEST_BACKGROUND_HEALTH_PERMISSION = 5705
        private const val REQUEST_NOTIFICATIONS_PERMISSION = 5706

        private const val READ_HEART_RATE_PERMISSION =
            "android.permission.health.READ_HEART_RATE"

        private const val READ_HEALTH_DATA_IN_BACKGROUND_PERMISSION =
            "android.permission.health.READ_HEALTH_DATA_IN_BACKGROUND"
    }

    private lateinit var status: TextView
    private lateinit var mountRoot: LinearLayout
    private lateinit var consent: Connected360WearQaPhoneConsent
    private lateinit var pairingStatus: TextView
    private var pairingRevision = 0L
    private var pairingDialog: AlertDialog? = null
    private var pairingVisible = false
    private var accountLink: WearAccountLinkHost? = null

    private fun canChangePairing(): Boolean = pairingVisible && !isFinishing &&
        !isDestroyed && consent.enabled() && !IBERFITWearWorkoutService.isWorkoutRunning()

    private fun refreshPairingStatus() {
        if (::pairingStatus.isInitialized) pairingStatus.text = if (consent.load() != null)
            "Teléfono autorizado para pruebas. Se recordará automáticamente."
        else "Autoriza tu teléfono una sola vez para las pruebas."
    }

    private fun choosePhone() {
        if (!canChangePairing()) { pairingStatus.text = "Finaliza el entrenamiento antes de cambiar el teléfono."; return }
        val revision = ++pairingRevision
        pairingDialog?.dismiss()
        fun current() = revision == pairingRevision && canChangePairing()
        fun failure() { if (current()) pairingStatus.text = "No se pudo comprobar el teléfono. Inténtalo de nuevo." }
        pairingStatus.text = "Buscando teléfonos…"
        runCatching {
            Wearable.getNodeClient(this).connectedNodes.addOnSuccessListener { nodes ->
                if (!current()) return@addOnSuccessListener
                val offered = IBERFITWearPreferredPeer.selectable(nodes.map { it.id })
                if (offered.isEmpty()) { pairingStatus.text = "No hay dispositivos disponibles. Abre IBERFIT en el teléfono."; return@addOnSuccessListener }
                val labels = offered.mapIndexed { index, id ->
                    val name = nodes.first { it.id == id }.displayName.take(60).filterNot { it.isISOControl() }
                    "${index + 1}. ${name.ifBlank { "Dispositivo" }}"
                }.toTypedArray()
                pairingDialog = AlertDialog.Builder(this)
                    .setTitle("Autorizar teléfono")
                    .setItems(labels) { _, index ->
                        if (!current()) return@setItems
                        val selected = offered[index]
                        runCatching {
                            Wearable.getNodeClient(this).connectedNodes.addOnSuccessListener confirm@{ fresh ->
                                if (!current()) return@confirm
                                val valid = IBERFITWearPreferredPeer.confirm(selected, offered, fresh.map { it.id })
                                val previous=consent.load()
                                if (valid != null && consent.save(valid)) {
                                    if(previous!=valid)accountLink?.peerChanged()
                                    refreshPairingStatus()
                                } else failure()
                            }.addOnFailureListener { failure() }
                        }.onFailure { failure() }
                    }.setNegativeButton("Ahora no") { _, _ -> pairingRevision++; refreshPairingStatus() }
                    .setOnCancelListener { pairingRevision++; refreshPairingStatus() }.create()
                pairingDialog?.show()
            }.addOnFailureListener { failure() }
        }.onFailure { failure() }
    }

    private fun forgetPhone() {
        if (!canChangePairing()) { pairingStatus.text = "Finaliza el entrenamiento antes de cambiar el teléfono."; return }
        pairingRevision++
        pairingDialog?.dismiss()
        if (consent.clear()) { accountLink?.peerChanged(); refreshPairingStatus() } else pairingStatus.text = "No se pudo retirar la autorización. Inténtalo de nuevo."
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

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
                                R.dimen.iberfit_space_2
                            )
                    }
            }

        status = TextView(this).apply {
            text = "IBERFIT Wear · preparando permisos"
            textSize = 16f
        }

        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(24, 32, 24, 24)
            addView(brandMark)
            addView(status)
        }

        consent = Connected360WearQaPhoneConsent(this)
        if (consent.enabled()) {
            pairingStatus = TextView(this)
            root.addView(pairingStatus)
            root.addView(Button(this).apply { text = "Autorizar teléfono"; setOnClickListener { choosePhone() } })
            root.addView(Button(this).apply { text = "Detener captura del reloj"; setOnClickListener {
                if (!WearAutonomousMount.legacyAllowed()) { pairingStatus.text = "Comprueba el cierre desde la captura del reloj."; return@setOnClickListener }
                val requested = runCatching { stopService(android.content.Intent(this@WearMainActivity, IBERFITWearWorkoutService::class.java)) }.getOrDefault(false)
                pairingStatus.text = if (requested) "Parada solicitada. Comprueba que termine la captura." else "No se encontró una captura activa."
            } })
            root.addView(Button(this).apply { text = "Retirar autorización"; setOnClickListener { forgetPhone() } })
            refreshPairingStatus()
        }
        mountRoot = root
        setContentView(if (consent.enabled()) ScrollView(this).apply { addView(root) } else root)
        ensureHealthPermissions()
    }

    override fun onResume() {
        super.onResume()
        pairingVisible = true
        if (::mountRoot.isInitialized) WearAutonomousMount.activityResumed(this, mountRoot)
        refreshPairingStatus()
        if(consent.enabled()&&::mountRoot.isInitialized&&accountLink==null) {
            accountLink=WearAccountLinkHost(this,consent::load).also{it.mount(mountRoot);it.resume()}
        }

        if (::status.isInitialized) {
            updatePermissionStatus()
        }
    }

    override fun onPause() {
        pairingVisible = false
        pairingRevision++
        accountLink?.destroy(); accountLink=null
        WearAutonomousMount.activityPaused(this)
        pairingDialog?.dismiss()
        pairingDialog = null
        super.onPause()
    }

    private fun ensureHealthPermissions() {
        if (!hasHeartRatePermission()) {
            status.text =
                "IBERFIT Wear · solicitando permiso de FC"

            requestPermissions(
                arrayOf(requiredHeartRatePermission()),
                REQUEST_HEART_RATE_PERMISSION
            )
            return
        }

        val backgroundPermission =
            requiredBackgroundHealthPermission()

        if (
            backgroundPermission != null &&
            checkSelfPermission(backgroundPermission) !=
                PackageManager.PERMISSION_GRANTED
        ) {
            status.text =
                "IBERFIT Wear · solicitando FC en segundo plano"

            requestPermissions(
                arrayOf(backgroundPermission),
                REQUEST_BACKGROUND_HEALTH_PERMISSION
            )
            return
        }

        if (!hasNotificationPermission()) {
            status.text =
                "IBERFIT Wear · solicitando notificaciones de entrenamiento"

            requestPermissions(
                arrayOf(Manifest.permission.POST_NOTIFICATIONS),
                REQUEST_NOTIFICATIONS_PERMISSION
            )
            return
        }

        updatePermissionStatus()
    }

    private fun requiredHeartRatePermission(): String =
        if (Build.VERSION.SDK_INT >= 36) {
            READ_HEART_RATE_PERMISSION
        } else {
            Manifest.permission.BODY_SENSORS
        }

    private fun requiredBackgroundHealthPermission(): String? =
        when {
            Build.VERSION.SDK_INT >= 36 ->
                READ_HEALTH_DATA_IN_BACKGROUND_PERMISSION

            Build.VERSION.SDK_INT >= 33 ->
                Manifest.permission.BODY_SENSORS_BACKGROUND

            else -> null
        }

    private fun hasHeartRatePermission(): Boolean =
        checkSelfPermission(requiredHeartRatePermission()) ==
            PackageManager.PERMISSION_GRANTED

    private fun hasBackgroundHealthPermission(): Boolean {
        val permission =
            requiredBackgroundHealthPermission() ?: return true

        return checkSelfPermission(permission) ==
            PackageManager.PERMISSION_GRANTED
    }

    private fun hasNotificationPermission(): Boolean =
        Build.VERSION.SDK_INT < 33 ||
            checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) ==
                PackageManager.PERMISSION_GRANTED

    private fun updatePermissionStatus() {
        status.text =
            if (
                hasHeartRatePermission() &&
                hasBackgroundHealthPermission() &&
                hasNotificationPermission()
            ) {
                "IBERFIT Wear · runtime de entrenamiento listo"
            } else if (
                hasHeartRatePermission() &&
                hasBackgroundHealthPermission()
            ) {
                "IBERFIT Wear · runtime listo · notificaciones desactivadas"
            } else if (!hasHeartRatePermission()) {
                "IBERFIT Wear · falta permiso de FC"
            } else {
                "IBERFIT Wear · falta permiso de FC en segundo plano"
            }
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

        WearAutonomousMount.permissionsChanged(this, requestCode)
        when (requestCode) {
            REQUEST_HEART_RATE_PERMISSION -> {
                if (
                    grantResults.isNotEmpty() &&
                    grantResults[0] ==
                        PackageManager.PERMISSION_GRANTED
                ) {
                    ensureHealthPermissions()
                } else {
                    updatePermissionStatus()
                }
            }

            REQUEST_BACKGROUND_HEALTH_PERMISSION -> {
                if (
                    grantResults.isNotEmpty() &&
                    grantResults[0] ==
                        PackageManager.PERMISSION_GRANTED
                ) {
                    ensureHealthPermissions()
                } else {
                    updatePermissionStatus()
                }
            }

            REQUEST_NOTIFICATIONS_PERMISSION -> {
                updatePermissionStatus()
            }
        }
    }
}