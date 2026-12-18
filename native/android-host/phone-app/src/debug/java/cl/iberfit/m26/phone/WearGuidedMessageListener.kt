package cl.iberfit.m26.phone

import android.os.Handler
import android.os.Looper
import cl.iberfit.m26.wear.experience.WearGuidedEnvelope
import com.google.android.gms.wearable.MessageClient
import com.google.android.gms.wearable.MessageEvent
import java.util.concurrent.Executor
import java.util.concurrent.atomic.AtomicBoolean

/**
 * One-shot candidate for the private phone owner; never auto-registered.
 * Register only after the signed scope, private runtime and durable enrollment
 * are ready. Calls to start/close must be from the owning main lifecycle.
 * Invalid ingress is dropped; delivery is NOT a canonical write receipt.
 */
internal class WearGuidedMessageListener(
    private val client: MessageClient,
    private val authority: WearGuidedAuthority,
    private val router: WearGuidedPhoneRouter,
) : MessageClient.OnMessageReceivedListener {
    private val main = Handler(Looper.getMainLooper())
    private val callback = Executor { command -> main.post(command); Unit }
    private val open = AtomicBoolean(false)
    private val started = AtomicBoolean(false)
    private val closed = AtomicBoolean(false)

    fun start(): Boolean {
        check(Looper.myLooper() == Looper.getMainLooper())
        if (closed.get() || authority.current() == null || !started.compareAndSet(false, true)) return false
        return runCatching {
            client.addListener(this)
                .addOnSuccessListener(callback) {
                    // Removal before an asynchronous add completes cannot leave an orphan.
                    if (closed.get() || authority.current() == null) close() else open.set(true)
                }
                .addOnFailureListener(callback) { close() }
                .addOnCanceledListener(callback) { close() }
            true // registration queued, not established
        }.getOrElse { close(); false }
    }

    fun close() {
        check(Looper.myLooper() == Looper.getMainLooper())
        closed.set(true); open.set(false); authority.retire()
        // Idempotent, including a second call after late add completion.
        runCatching { client.removeListener(this) }
    }

    override fun onMessageReceived(event: MessageEvent) {
        if (!open.get() || event.path != WearGuidedEnvelope.REQUEST_PATH ||
            event.data.size !in 42..(41 + WearGuidedEnvelope.REQUEST_MAX)) return
        val source = event.sourceNodeId // actual transport metadata, never JSON
        val path = event.path
        val raw = event.data.clone()
        runCatching {
            router.receive(source, path, raw).whenComplete { reply, failure ->
                if (failure == null && reply != null && open.get()) main.post {
                    if (open.get()) runCatching {
                        reply.deliver { verifiedPeer, replyPath, frame ->
                            if (open.get()) client.sendMessage(verifiedPeer, replyPath, frame)
                            Unit
                            // No retry, no completion signal to the canonical runtime:
                            // watch INSPECT is the independently idempotent recovery path.
                        }
                    }
                }
            }
        }
    }
}
