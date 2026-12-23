package cl.iberfit.m26.wear.experience;

import java.util.function.LongSupplier;

/** A short-lived positive observation of no owned exercise, including local
 * pending operations. Every sensor command invalidates it BEFORE enqueue.
 * No wall clock and no inference from screen visibility. */
public final class WearNativeIdleEvidence {
    private final LongSupplier elapsed;
    private final long lifetimeMs;
    private Object pending;
    private long requestedAt, proofAt = -1, last = -1;
    private boolean poisoned;

    public WearNativeIdleEvidence(LongSupplier elapsed, long lifetimeMs) {
        if (elapsed == null || lifetimeMs < 1 || lifetimeMs > 10000)
            throw new IllegalArgumentException("WX_IDLE_CONFIG");
        this.elapsed = elapsed;
        this.lifetimeMs = lifetimeMs;
    }
    private long now() {
        try {
            long value = elapsed.getAsLong();
            if (value < 0 || value < last) { poison(); return -1; }
            last = value;
            return value;
        } catch (RuntimeException failure) { poison(); return -1; }
    }
    public synchronized Object beginProbe() {
        invalidate();
        long n = now();
        if (poisoned || n < 0) return null;
        pending = new Object();
        requestedAt = n;
        return pending;
    }
    public synchronized boolean resolve(Object ticket, boolean ownedIdle) {
        if (poisoned || ticket == null || ticket != pending) return false;
        pending = null;
        long n = now();
        if (poisoned || !ownedIdle || n < requestedAt || n - requestedAt >= lifetimeMs) return false;
        // Age from request, not response: slow responses are not fresh.
        proofAt = requestedAt;
        return true;
    }
    public synchronized boolean fresh() {
        if (poisoned || proofAt < 0 || pending != null) return false;
        long n = now();
        if (n < proofAt || n - proofAt >= lifetimeMs) { proofAt = -1; return false; }
        return !poisoned;
    }
    public synchronized void invalidate() { pending = null; proofAt = -1; }
    public synchronized void poison() { poisoned = true; invalidate(); }
    public synchronized boolean healthy() { return !poisoned; }
}
