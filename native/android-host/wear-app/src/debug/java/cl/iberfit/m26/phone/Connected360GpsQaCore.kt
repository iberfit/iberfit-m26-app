package cl.iberfit.m26.phone

import kotlin.math.*

/** Local DEBUG-only GPS proof. No route persistence or account/network transport. */
internal class Connected360GpsQaCore(private val startedMs: Long, private val maxSpeedMps: Double = 35.0) {
    init { require(startedMs >= 0 && maxSpeedMps in 1.0..35.0) }
    data class Fix(val atMs: Long, val lat: Double, val lon: Double, val accuracyM: Double, val mock: Boolean = false)
    data class Snapshot(val accepted: Int, val rejected: Int, val meters: Double, val lastFixMs: Long?, val state: String, val movements: Int = 0, val nonInteractiveReceipts: Int = 0, val nonInteractiveReceiptSpanMs: Long = 0)
    private var last: Fix? = null
    private var lastAt: Long? = null
    private var accepted = 0
    private var rejected = 0
    private var meters = 0.0
    private var movements = 0
    private var running = true
    private var state = "acquiring"
    private var nonInteractiveReceipts = 0
    private var firstNonInteractiveReceiptMs: Long? = null
    private var lastNonInteractiveReceiptMs: Long? = null
    fun snapshot() = Snapshot(accepted, rejected, meters, lastAt, state, movements, nonInteractiveReceipts,
        (lastNonInteractiveReceiptMs ?: 0L) - (firstNonInteractiveReceiptMs ?: 0L))
    fun stop(reason: String = "stopped") { running = false; last = null; state = reason }
    fun gap() { if (running) { last = null; state = "weak" } }
    fun accept(f: Fix, nowMs: Long, interactive: Boolean? = null): Boolean {
        if (!running) return false
        if (f.atMs < startedMs || f.atMs > nowMs || nowMs - f.atMs > 15_000 ||
            (lastAt?.let { f.atMs <= it } == true) || f.mock ||
            !f.lat.isFinite() || f.lat !in -90.0..90.0 || !f.lon.isFinite() || f.lon !in -180.0..180.0 ||
            !f.accuracyM.isFinite() || f.accuracyM <= 0 || f.accuracyM > 40) {
            rejected++; return false
        }
        val prior = last
        if (prior != null) {
            val dt = (f.atMs - prior.atMs) / 1000.0
            if (dt <= 30) {
                val d = distance(prior, f)
                // Do not bridge implausible jumps or a long outage. Re-anchor on next fix.
                if (d / dt > maxSpeedMps) { rejected++; gap(); return false }
                // Conservative stationary noise suppression; not a certified sport distance algorithm.
                if (d >= max(3.0, max(prior.accuracyM, f.accuracyM))) { meters += d; movements++; last = f }
            } else last = f
        } else last = f
        // Diagnostic evidence of valid callbacks received while the device is
        // non-interactive. Not the time of measurement or uninterrupted coverage.
        if (interactive == false) {
            if (firstNonInteractiveReceiptMs == null) firstNonInteractiveReceiptMs = nowMs
            lastNonInteractiveReceiptMs = max(lastNonInteractiveReceiptMs ?: nowMs, nowMs)
            nonInteractiveReceipts++
        }
        lastAt = f.atMs; accepted++; state = "tracking"; return true
    }
    private fun distance(a: Fix, b: Fix): Double {
        val p = Math.toRadians(a.lat); val q = Math.toRadians(b.lat)
        val dp = q-p; val dl = Math.toRadians(b.lon-a.lon)
        val h = sin(dp/2).pow(2)+cos(p)*cos(q)*sin(dl/2).pow(2)
        return 6_371_000 * 2 * asin(sqrt(h.coerceIn(0.0,1.0)))
    }
}
