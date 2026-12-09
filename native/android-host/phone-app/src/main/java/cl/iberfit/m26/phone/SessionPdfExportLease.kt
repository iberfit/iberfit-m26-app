package cl.iberfit.m26.phone

/** UI-thread-only, one outstanding system document picker. No persistent PDF cache. */
internal class SessionPdfExportLease {
    companion object {
        const val MAX_BYTES = 2 * 1024 * 1024
        const val TTL_MS = 120_000L
        const val CHANNEL = "IBERFIT_SESSION_PDF_NATIVE"
        const val FILENAME = "IBERFIT-sesion.pdf"
    }
    private var payload: ByteArray? = null
    private var issuedAt = 0L
    var pickerOutstanding = false
        private set

    fun begin(pdf: String, now: Long): Boolean {
        if (pickerOutstanding || pdf.length !in 100..MAX_BYTES ||
            !pdf.startsWith("%PDF-1.4\n") || !pdf.endsWith("%%EOF\n") ||
            pdf.any { it.code !in 32..126 && it != '\n' }) return false
        payload = pdf.toByteArray(Charsets.US_ASCII)
        issuedAt = now
        pickerOutstanding = true
        return true
    }

    // Process recreation retains only the pending result slot, never the document.
    fun restoreOutstandingPicker() {
        retire()
        pickerOutstanding = true
    }

    fun retire() {
        payload?.fill(0)
        payload = null
    }

    fun expire(now: Long) {
        if (now < issuedAt || now - issuedAt >= TTL_MS) retire()
    }

    /** A retired picker still owns its result slot until it returns. */
    fun finish(now: Long): ByteArray? {
        if (!pickerOutstanding) return null
        expire(now)
        val result = payload
        payload = null
        pickerOutstanding = false
        return result
    }
}
