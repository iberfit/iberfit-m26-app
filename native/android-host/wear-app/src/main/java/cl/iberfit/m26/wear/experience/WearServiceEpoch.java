package cl.iberfit.m26.wear.experience;

/** Runtime identity is never reused. UI replacement and asynchronous operation
 * replies use distinct opaque tokens, so stale callbacks cannot activate a
 * different screen, activity or authenticated session. */
public final class WearServiceEpoch {
    private boolean live = true;
    private Object view, operation;
    public synchronized boolean active() { return live; }
    public synchronized Object attach() {
        if (!live) return null;
        view = new Object();
        return view;
    }
    public synchronized boolean detach(Object expected) {
        if (expected == null || expected != view) return false;
        view = null;
        return true;
    }
    public synchronized boolean visible(Object expected) {
        return live && expected != null && expected == view;
    }
    public synchronized Object visibleToken() { return live ? view : null; }
    public synchronized Object beginOperation() {
        if (!live || operation != null) return null;
        operation = new Object();
        return operation;
    }
    public synchronized boolean pending(Object expected) {
        return live && expected != null && expected == operation;
    }
    public synchronized boolean finishOperation(Object expected) {
        if (!pending(expected)) return false;
        operation = null;
        return true;
    }
    public synchronized boolean busy() { return live && operation != null; }
    public synchronized void revoke() { live = false; view = null; operation = null; }
}
