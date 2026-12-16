package cl.iberfit.m26.phone

/** Main-thread-only reservation. A canceled queued start cannot claim another
 * segment; neither a late stop nor a diagnostic capture can publish into it. */
internal class Connected360GpsQaLease {
    data class Receipt(val elapsedMs: Long, val snapshot: Connected360GpsQaCore.Snapshot)
    private val uuid = Regex("^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$")
    private val used = HashSet<String>()
    private var ticket: String? = null
    private var startedAt: Long? = null
    private var receipt: Receipt? = null
    private var shutdown: (() -> Boolean)? = null
    private var closing = false
    private var shutdownConfirmed = false
    val busy get() = ticket != null
    fun reserve(id: String, diagnosticActive: Boolean): Boolean {
        if (busy || diagnosticActive || !uuid.matches(id) || used.size >= 4096 || !used.add(id)) return false
        ticket = id; startedAt = null; receipt = null; shutdown = null; closing = false; shutdownConfirmed = false; return true
    }
    fun claim(id: String, now: Long): Boolean {
        if (ticket != id || startedAt != null || now < 0) return false
        startedAt = now; return true
    }
    fun publish(id: String, now: Long, snapshot: Connected360GpsQaCore.Snapshot): Boolean {
        val start = startedAt ?: return false
        if (ticket != id || closing || shutdownConfirmed || now < start || now-start < (receipt?.elapsedMs ?: 0L)) return false
        receipt = Receipt(now-start,snapshot); return true
    }
    fun owns(id: String): Boolean = ticket == id
    fun read(id: String): Receipt? = if (ticket == id) receipt else null
    // Main-thread-only callback owned by the actual service, never the WebView.
    // Confirmation means Android's listener removal returned successfully, not
    // that hardware is powered off (another app may still use it).
    fun attachShutdown(id: String, action: () -> Boolean): Boolean {
        if (ticket != id || startedAt == null || closing || shutdown != null || shutdownConfirmed) return false
        shutdown = action; return true
    }
    fun noteShutdown(id: String, confirmed: Boolean) {
        if (ticket != id || startedAt == null) return
        shutdown = null; shutdownConfirmed = confirmed
    }
    // Freeze the exact aggregate BEFORE shutdown. Keep the reservation while
    // the service removes callbacks; reentrant starts/cancels cannot steal it.
    fun close(id: String): Receipt? {
        if (ticket != id || closing) return null
        val final = receipt
        closing = true
        val confirmed = try { shutdownConfirmed || (shutdown?.invoke() == true && shutdownConfirmed) } catch (_: Exception) { false }
        closing = false
        cancel(id)
        return final?.takeIf { confirmed }
    }
    fun cancel(id: String): Boolean {
        if (ticket != id || closing) return false
        ticket = null; startedAt = null; receipt = null; shutdown = null; shutdownConfirmed = false; return true
    }
}
