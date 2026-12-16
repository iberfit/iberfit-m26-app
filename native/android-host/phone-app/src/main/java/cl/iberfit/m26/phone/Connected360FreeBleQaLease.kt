package cl.iberfit.m26.phone

/** UI-thread-only, per-document debug capture grant. Never used in release. */
internal class Connected360FreeBleQaLease {
    private val segmentPattern = Regex("^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$")
    private val seen = mutableSetOf<String>()
    private var armed = false
    var active: String? = null
        private set
    fun arm() { armed = true }
    fun begin(segment: String, visible: Boolean): Boolean {
        if (!armed || !visible || active != null || !segmentPattern.matches(segment) || seen.size >= 256 || !seen.add(segment)) return false
        active = segment
        return true
    }
    fun end(segment: String): Boolean {
        if (active != segment) return false
        active = null
        return true
    }
    fun permits(segment: String?, visible: Boolean): Boolean = armed && visible && segment != null && active == segment
    fun retire() { armed = false; active = null }
}
