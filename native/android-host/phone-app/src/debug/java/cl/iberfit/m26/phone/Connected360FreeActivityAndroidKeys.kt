package cl.iberfit.m26.phone

import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import java.security.KeyStore
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey

/** Android DEBUG implementation. No software fallback, no export, no rotation
 * on error. Actual Keystore behavior must be certified on physical Android. */
internal object Connected360FreeActivityAndroidKeys : Connected360FreeActivityNativeCipher.Keys {
    private fun store(): KeyStore = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
    @Synchronized override fun existing(alias: String): SecretKey? {
        val ks = store()
        if (!ks.containsAlias(alias)) return null
        val key = ks.getKey(alias, null) as? SecretKey ?: error("FREE_NATIVE_KEY_UNAVAILABLE")
        check(key.algorithm == "AES" && key.encoded == null) { "FREE_NATIVE_KEY_INVALID" }
        return key
    }
    @Synchronized override fun getOrCreate(alias: String): SecretKey {
        existing(alias)?.let { return it }
        KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore").apply {
            init(KeyGenParameterSpec.Builder(alias, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                .setKeySize(256).setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setRandomizedEncryptionRequired(true).build())
            generateKey()
        }
        return existing(alias) ?: error("FREE_NATIVE_KEY_UNAVAILABLE")
    }
}
