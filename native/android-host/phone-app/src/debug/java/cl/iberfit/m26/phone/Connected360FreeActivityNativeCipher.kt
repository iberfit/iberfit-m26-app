package cl.iberfit.m26.phone

import java.security.MessageDigest
import javax.crypto.Cipher
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec
import java.util.concurrent.atomic.AtomicBoolean

/** DEBUG recovery primitive. No WebView registration, remote access or account
 * authentication is provided here. A future caller must bind a verified native
 * account lease; values received from JavaScript are not proof of identity. */
internal class Connected360FreeActivityNativeCipher(
    projectRef: String, ownerId: String, clientId: String,
    private val keys: Keys, private val offlineWorkoutId: String? = null, private val archiveWorkoutId: String? = null, private val catalogMarker: String? = null, private val isCurrent: () -> Boolean,
) {
    interface Keys {
        /** Return null only if absent; provider failures must throw. */
        fun existing(alias: String): SecretKey?
        /** Atomically get or create; never replace an existing key. */
        fun getOrCreate(alias: String): SecretKey
    }
    data class Sealed(val iv: ByteArray, val ciphertext: ByteArray)
    companion object {
        const val MAX_BYTES = 131072
        private val uuid = Regex("[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}")
        private val project = Regex("[a-z0-9]{20}")
    }
    private val retired = AtomicBoolean(false)
    private val aad: ByteArray
    internal val alias: String
    init {
        require(project.matches(projectRef) && uuid.matches(ownerId) && uuid.matches(clientId)) { "FREE_NATIVE_SCOPE_INVALID" }
        require(offlineWorkoutId == null || uuid.matches(offlineWorkoutId))
        require(archiveWorkoutId == null || (offlineWorkoutId == null && uuid.matches(archiveWorkoutId)))
        require(catalogMarker == null || (offlineWorkoutId == null && archiveWorkoutId == null && Regex("[0-9a-f]{64}").matches(catalogMarker)))
        val catalogScope = "IBERFIT|finished-catalog|v1|$projectRef|$ownerId|$clientId"
        val archiveScope = "IBERFIT|finished-archive|v1|$projectRef|$ownerId|$clientId"
        aad = (if (catalogMarker != null) "$catalogScope|$catalogMarker" else if (archiveWorkoutId != null) "$archiveScope|$archiveWorkoutId" else if (offlineWorkoutId == null) "IBERFIT|free-activity-native|v2|$projectRef|$ownerId|$clientId"
            else "IBERFIT|offline-capture|v1|$projectRef|$ownerId|$clientId|$offlineWorkoutId").toByteArray(Charsets.UTF_8)
        alias = "iberfit.free.activity.qa.v2." + MessageDigest.getInstance("SHA-256").digest(if (catalogMarker != null) catalogScope.toByteArray(Charsets.UTF_8) else if (archiveWorkoutId != null) archiveScope.toByteArray(Charsets.UTF_8) else aad)
            .joinToString("") { "%02x".format(it.toInt() and 0xff) }
    }
    private fun guard() {
        if (retired.get() || !runCatching { isCurrent() }.getOrDefault(false)) {
            retired.set(true)
            error("FREE_NATIVE_LEASE_RETIRED")
        }
    }
    fun retire() { retired.set(true) }
    /** allowCreate is only permitted after the repository confirms no existing
     * record. A missing key for an existing ciphertext must never be replaced. */
    fun seal(payload: ByteArray, allowCreate: Boolean): Sealed {
        guard(); require(payload.size in 1..MAX_BYTES) { "FREE_NATIVE_PAYLOAD_INVALID" }
        val key = (if (allowCreate) keys.getOrCreate(alias) else keys.existing(alias))
            ?: error("FREE_NATIVE_KEY_MISSING")
        guard()
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.ENCRYPT_MODE, key) // provider supplies random IV
        cipher.updateAAD(aad)
        val ciphertext = cipher.doFinal(payload)
        val iv = cipher.iv
        check(iv.size == 12 && ciphertext.size == payload.size + 16) { "FREE_NATIVE_ENVELOPE_INVALID" }
        guard()
        return Sealed(iv.copyOf(), ciphertext)
    }
    fun open(iv: ByteArray, ciphertext: ByteArray): ByteArray {
        guard(); require(iv.size == 12 && ciphertext.size in 17..MAX_BYTES+16) { "FREE_NATIVE_ENVELOPE_INVALID" }
        val key = keys.existing(alias) ?: error("FREE_NATIVE_KEY_MISSING")
        guard()
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.DECRYPT_MODE, key, GCMParameterSpec(128, iv))
        cipher.updateAAD(aad)
        val plain = cipher.doFinal(ciphertext)
        try { guard(); return plain } catch (e: Exception) { plain.fill(0); throw e }
    }
}
