package cl.iberfit.nativebridge.runtime

import android.content.Context
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import java.util.UUID
import com.google.android.gms.tasks.Task
import com.google.android.gms.wearable.MessageClient
import com.google.android.gms.wearable.MessageEvent
import com.google.android.gms.wearable.Wearable
import org.json.JSONObject
import java.util.concurrent.atomic.AtomicBoolean

class IBERFITWearDataLayerRuntime(
    private val context: Context,
    private val onSample: (JSONObject) -> Unit = {},
    private val onCommand: (String, JSONObject) -> Unit = { _, _ -> },
    // Only the explicit local QA selection uses this policy until authenticated
    // bilateral pairing is certified. Null policy preserves the legacy runtime.
    private val requiredPeer: (() -> String?)? = null
) : MessageClient.OnMessageReceivedListener {
    companion object {
        const val SAMPLE_PATH = "/iberfit/live-heart-rate"
        const val COMMAND_PATH = "/iberfit/live-command/v2"
        const val RECEIPT_PATH = "/iberfit/live-receipt/v2"
        private const val TIMEOUT_MS = 5000L
    }
    private val messageClient get() = Wearable.getMessageClient(context)
    private val nodeClient get() = Wearable.getNodeClient(context)
    private val handler = Handler(Looper.getMainLooper())
    private val route = IBERFITWearPeerSession()
    private var sequence = 0L
    private var unsentExecution: String? = null
    private var stoppingExecution: String? = null
    private var confirmedExecution: String? = null
    private var confirmedSequence: Long? = null
    private class Pending(val receipt: IBERFITWearCommandReceipt, val timeout: Runnable,
        val completion: (Boolean) -> Unit)
    // All command/receipt state is confined to the main handler.
    private val pendingReceipts = mutableMapOf<String, Pending>()

    private var registration: Task<Void>? = null
    fun startListening() {
        if (registration == null) registration = runCatching { messageClient.addListener(this) }.getOrNull()
    }
    fun stopListening() {
        route.reset(); confirmedExecution = null; confirmedSequence = null
        unsentExecution = null; stoppingExecution = null
        pendingReceipts.keys.toList().forEach { finishReceipt(it, false) }
        val previous = registration
        registration = null
        runCatching { messageClient.removeListener(this) }
        // An add still completing after stop must not leave an orphan listener.
        previous?.addOnSuccessListener {
            if (registration == null) runCatching { messageClient.removeListener(this) }
        }
    }

    private fun finishReceipt(request: String, accepted: Boolean) {
        val pending = pendingReceipts.remove(request) ?: return
        handler.removeCallbacks(pending.timeout)
        pending.completion(accepted)
    }

    internal fun sendReceipt(peer: String, command: IBERFITWearCommand, accepted: Boolean) {
        val payload = JSONObject().put("type", "receipt").put("version", 2)
            .put("action", command.action).put("executionId", command.executionId)
            .put("requestId", command.requestId).put("accepted", accepted)
        sendTo(peer, RECEIPT_PATH, payload) {}
    }

    private fun sendForReceipt(peer: String, command: IBERFITWearCommand, completion: (Boolean) -> Unit) {
        if (!command.valid()) { completion(false); return }
        if (pendingReceipts.size >= 16) {
            if (command.action != "stop") { completion(false); return }
            finishReceipt(pendingReceipts.keys.first(), false)
        }
        val request = command.requestId
        val receipt = IBERFITWearCommandReceipt(peer, command.executionId, request,
            command.action, SystemClock.elapsedRealtime() + TIMEOUT_MS)
        val timeout = Runnable { finishReceipt(request, false) }
        pendingReceipts[request] = Pending(receipt, timeout, completion)
        handler.postDelayed(timeout, TIMEOUT_MS)
        val payload = JSONObject().put("type", "command").put("version", 2)
            .put("action", command.action).put("executionId", command.executionId)
            .put("requestId", request).put("sequence", command.sequence)
        // Delivery to GMS is not remote acceptance. Only a receipt can succeed.
        sendTo(peer, COMMAND_PATH, payload) { delivered ->
            if (!delivered) finishReceipt(request, false)
        }
    }

    /** Send only to the node that originated this workout. Never broadcast health data. */
    fun sendSample(sample: JSONObject, targetNodeId: String, completion: (Boolean) -> Unit = {}) {
        sendTo(targetNodeId, SAMPLE_PATH, sample, completion)
    }

    fun sendCommand(action: String, executionId: String?, completion: (Boolean) -> Unit = {}) {
        if (action !in setOf("start", "pause", "resume", "stop") || executionId.isNullOrBlank()) {
            completion(false); return
        }
        if (!IBERFITLegacySportAdmission.allowsCommand(context,action)) { completion(false); return }
        if (action == "start") {
            val preferred = requiredPeer?.invoke()
            val pending = route.begin(executionId) ?: run { completion(false); return }
            sequence = 1L; confirmedExecution = null; confirmedSequence = null
            unsentExecution = if (requiredPeer != null) executionId else null
            stoppingExecution = null
            if (requiredPeer != null && (preferred == null || !IBERFITWearPeerSession.validId(preferred))) {
                route.clear(pending); completion(false); return
            }
            val command = IBERFITWearCommand(action, executionId, UUID.randomUUID().toString(), sequence)
            val done = AtomicBoolean(false)
            val timeout = Runnable { if (done.compareAndSet(false, true)) { route.clear(pending); completion(false) } }
            handler.postDelayed(timeout, TIMEOUT_MS)
            fun finish(ok: Boolean) {
                if (done.compareAndSet(false, true)) { handler.removeCallbacks(timeout); completion(ok) }
            }
            fun discover() {
                if (done.get() || !route.isCurrent(pending) ||
                    (requiredPeer != null && requiredPeer.invoke() != preferred)) {
                    route.clear(pending); finish(false); return
                }
                runCatching {
                    nodeClient.connectedNodes.addOnSuccessListener { nodes ->
                        if (done.get()) return@addOnSuccessListener
                        if (!route.isCurrent(pending) || (requiredPeer != null && requiredPeer.invoke() != preferred)) {
                            route.clear(pending); finish(false); return@addOnSuccessListener
                        }
                        // A remembered peer is the only eligible target. Briefly retry
                        // discovery, never retransmit an ambiguously delivered command.
                        val candidates = nodes.map { it.id }
                        if (preferred != null && IBERFITWearPreferredPeer.resolve(preferred, candidates) == null) {
                            handler.postDelayed({ discover() }, 500L)
                            return@addOnSuccessListener
                        }
                        // Legacy callers still fail closed on ambiguous discovery.
                        val bound = if (preferred == null) route.bind(pending, nodes.map { it.id })
                            else route.bind(pending, listOf(preferred))
                        if (bound == null) { route.clear(pending); finish(false); return@addOnSuccessListener }
                        handler.removeCallbacks(timeout)
                        unsentExecution = null
                        sendForReceipt(requireNotNull(bound.peer), command) { ok ->
                            // Keep the route even on ambiguous delivery failure, so stop may
                            // still target the same peer. Never retry start on another node.
                            val accepted = ok && route.isCurrent(bound) && sequence == command.sequence
                            if (accepted) { confirmedExecution = executionId; confirmedSequence = command.sequence }
                            finish(accepted)
                        }
                    }.addOnFailureListener { route.clear(pending); finish(false) }
                }.onFailure { route.clear(pending); finish(false) }
            }
            val registered = registration
            if (registered == null) { route.clear(pending); finish(false); return }
            registered.addOnSuccessListener { discover() }
                .addOnFailureListener { route.clear(pending); finish(false) }
            return
        }
        val bound = route.current(executionId) ?: run {
            val localCancellation = requiredPeer != null && action == "stop" && unsentExecution == executionId
            if (localCancellation) unsentExecution = null
            completion(localCancellation); return
        }
        val peer = bound.peer
        if (peer == null) {
            if (action == "stop") route.clear(bound)
            val localCancellation = requiredPeer != null && action == "stop" && unsentExecution == executionId
            if (localCancellation) unsentExecution = null
            completion(localCancellation); return
        }
        if (action != "stop" && requiredPeer != null &&
            (stoppingExecution == executionId || requiredPeer.invoke() != peer)) {
            confirmedSequence = null; completion(false); return
        }
        confirmedSequence = null
        if (requiredPeer == null) {
            if (action == "stop") { route.clear(bound); confirmedExecution = null }
        } else if (action == "stop") {
            // A missing receipt is not proof of stop. Keep the route for retry;
            // never resume or switch nodes while the stop is unconfirmed.
            stoppingExecution = executionId; confirmedExecution = null
        }
        val command = IBERFITWearCommand(action, executionId, UUID.randomUUID().toString(), ++sequence)
        sendForReceipt(peer, command) { accepted ->
            val current = route.isCurrent(bound) && sequence == command.sequence
            if (accepted && current && action == "stop" && requiredPeer != null) {
                route.clear(bound); stoppingExecution = null
            }
            if (accepted && current && action == "resume") {
                confirmedExecution = executionId
                confirmedSequence = command.sequence
            }
            completion(accepted && (current || (action == "stop" && requiredPeer == null)))
        }
    }

    private fun sendTo(peer: String, path: String, payload: JSONObject, completion: (Boolean) -> Unit) {
        if (!IBERFITWearPeerSession.validId(peer)) { completion(false); return }
        val done = AtomicBoolean(false)
        val timeout = Runnable { if (done.compareAndSet(false, true)) completion(false) }
        handler.postDelayed(timeout, TIMEOUT_MS)
        fun finish(ok: Boolean) {
            if (done.compareAndSet(false, true)) { handler.removeCallbacks(timeout); completion(ok) }
        }
        runCatching {
            messageClient.sendMessage(peer, path, payload.toString().toByteArray(Charsets.UTF_8))
                .addOnSuccessListener { finish(true) }
                .addOnFailureListener { finish(false) }
        }.onFailure { finish(false) }
    }

    override fun onMessageReceived(event: MessageEvent) {
        if (event.data.size > 16384) return
        val payload = runCatching { JSONObject(String(event.data, Charsets.UTF_8)) }.getOrNull() ?: return
        val source = event.sourceNodeId
        val path = event.path
        handler.post {
            val executionId = payload.opt("executionId") as? String ?: return@post
            if (path == RECEIPT_PATH) {
                if (payload.opt("version") != 2 || payload.opt("type") != "receipt" ||
                    payload.opt("accepted") !is Boolean) return@post
                val request = payload.opt("requestId") as? String ?: return@post
                val pending = pendingReceipts[request] ?: return@post
                val outcome = pending.receipt.receive(source, executionId, request,
                    payload.opt("action") as? String ?: return@post, payload.getBoolean("accepted"), SystemClock.elapsedRealtime())
                if (outcome != null) finishReceipt(request, outcome == IBERFITWearCommandReceipt.Outcome.ACCEPTED)
                return@post
            }
            if (!route.accepts(source, executionId) ||
                (requiredPeer != null && requiredPeer.invoke() != source)) return@post
            if (path == SAMPLE_PATH && confirmedExecution == executionId &&
                confirmedSequence != null && payload.optLong("commandSequence", -1L) == confirmedSequence) {
                val bpm = payload.optDouble("heartRateBpm", Double.NaN)
                val provider = payload.optString("provider")
                if (provider.isNotBlank() && bpm.isFinite()) onSample(payload)
            }
        }
    }
}
