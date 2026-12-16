package cl.iberfit.nativebridge.runtime

import android.content.Context
import java.util.UUID

/** DEBUG-only local device selection, not authentication or account pairing.
 * A selection is valid only when two independently committed records agree.
 * Old single-record preferences are intentionally not migrated: re-consent is required.
 * No local protocol can guarantee revocation if ALL durable writes fail. */
internal class IBERFITWearQaDurableSelection(context: Context, private val namespace: String) {
    private val app = context.applicationContext
    private fun read(side: String): String? = app.getSharedPreferences("${namespace}_$side", Context.MODE_PRIVATE)
        .getString("selection", null)
    private fun write(side: String, value: String?): Boolean = runCatching {
        val editor = app.getSharedPreferences("${namespace}_$side", Context.MODE_PRIVATE).edit()
        if (value == null) editor.remove("selection") else editor.putString("selection", value)
        editor.commit()
    }.getOrDefault(false)

    fun load(): String? = synchronized(lock) {
        if (namespace in uncertain) return@synchronized null
        runCatching {
            val left = read("a") ?: return@runCatching null
            val right = read("b") ?: return@runCatching null
            if (left != right) return@runCatching null
            val parts = left.split('|', limit = 2)
            if (parts.size != 2 || !epoch.matches(parts[0])) return@runCatching null
            parts[1].takeIf(IBERFITWearPeerSession::validId)
        }.getOrNull()
    }

    // Never short-circuit: one successful durable invalidation is sufficient to
    // prevent the old pair matching again, even if the other disk write fails.
    private fun invalidateBoth(): Boolean {
        val left = write("a", null)
        val right = write("b", null)
        return left && right
    }

    fun clear(): Boolean = synchronized(lock) {
        uncertain.add(namespace)
        val cleared = invalidateBoth()
        if (cleared) uncertain.remove(namespace)
        cleared
    }

    fun save(node: String): Boolean = synchronized(lock) {
        if (!IBERFITWearPeerSession.validId(node)) return@synchronized false
        uncertain.add(namespace)
        if (!invalidateBoth()) return@synchronized false
        val value = "${UUID.randomUUID()}|$node"
        val left = write("a", value)
        val right = left && write("b", value)
        if (!left || !right) {
            invalidateBoth() // compensate for uncertain writes; still fail closed in process
            return@synchronized false
        }
        val verified = runCatching { read("a") == value && read("b") == value }.getOrDefault(false)
        if (!verified) {
            invalidateBoth()
            return@synchronized false
        }
        uncertain.remove(namespace)
        true
    }

    companion object {
        private val lock = Any()
        private val uncertain = mutableSetOf<String>()
        private val epoch = Regex("[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}")
    }
}
