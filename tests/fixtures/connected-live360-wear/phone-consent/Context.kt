package android.content
import android.content.pm.ApplicationInfo
class Context(debug: Boolean) {
    val applicationContext = this
    val applicationInfo = ApplicationInfo(if (debug) ApplicationInfo.FLAG_DEBUGGABLE else 0)
    var unavailable = false
    var openCount = 0
    val stores = mutableMapOf<String, SharedPreferences>()
    fun getSharedPreferences(name: String, mode: Int): SharedPreferences {
        check(mode == MODE_PRIVATE)
        openCount++
        if (unavailable) error("storage unavailable")
        return stores.getOrPut(name) { SharedPreferences() }
    }
    fun side(suffix: String) = stores.entries.single { it.key.endsWith(suffix) }.value
    fun restartDiskView() { stores.values.forEach { it.value = it.durable } }
    companion object { const val MODE_PRIVATE = 0 }
}
class SharedPreferences {
    var value: String? = null
    var durable: String? = null
    var fail = false
    var failNonNull = false
    fun getString(key: String, default: String?): String? {
        check(key == "selection"); if (fail) error("read failed"); return value ?: default
    }
    fun edit() = Editor(this)
    class Editor(private val prefs: SharedPreferences) {
        private var pending: String? = null
        fun putString(key: String, value: String): Editor { check(key == "selection"); pending = value; return this }
        fun remove(key: String): Editor { check(key == "selection"); pending = null; return this }
        fun commit(): Boolean {
            prefs.value = pending
            if (prefs.fail || (prefs.failNonNull && pending != null)) return false
            prefs.durable = pending
            return true
        }
    }
}
