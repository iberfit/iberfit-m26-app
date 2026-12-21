package cl.iberfit.m26.wear.experience

import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import java.security.KeyStore
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey

/** DEBUG Android adapter. No software fallback or key export. No claim about
 * hardware backing: actual device/provider behavior must be certified. */
internal object WearAndroidJournalKeys : WearScopedJournalAdmission.Keys {
    private fun store()=KeyStore.getInstance("AndroidKeyStore").apply{load(null)}
    @Synchronized override fun existing(alias:String):SecretKey? {
        check(alias.matches(Regex("iberfit-wx-journal-v1-[0-9a-f]{64}")))
        val ks=store();if(!ks.containsAlias(alias))return null
        val key=ks.getKey(alias,null) as? SecretKey ?: error("WX_ANDROID_KEY_UNAVAILABLE")
        check(key.algorithm=="AES"&&key.encoded==null){"WX_ANDROID_KEY_INVALID"}
        return key
    }
    @Synchronized override fun create(alias:String):SecretKey {
        check(existing(alias)==null){"WX_ANDROID_KEY_ALREADY_EXISTS"}
        KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES,"AndroidKeyStore").apply {
            init(KeyGenParameterSpec.Builder(alias,KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                .setKeySize(256).setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setRandomizedEncryptionRequired(true).build())
            generateKey()
        }
        return checkNotNull(existing(alias))
    }
}
