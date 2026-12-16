package cl.iberfit.m26.wear

import android.util.Log
import cl.iberfit.nativebridge.runtime.IBERFITWearDataLayerRuntime
import cl.iberfit.nativebridge.runtime.IBERFITWearCommand
import com.google.android.gms.wearable.MessageEvent
import com.google.android.gms.wearable.WearableListenerService
import org.json.JSONObject

class IBERFITWearCommandListenerService :
    WearableListenerService() {

    override fun onMessageReceived(
        messageEvent: MessageEvent
    ) {
        if (
            messageEvent.path !=
                IBERFITWearDataLayerRuntime.COMMAND_PATH
        ) {
            super.onMessageReceived(
                messageEvent
            )
            return
        }

        if (messageEvent.data.size > 1024) return

        val payload =
            runCatching {
                JSONObject(
                    String(
                        messageEvent.data,
                        Charsets.UTF_8
                    )
                )
            }.getOrNull() ?: return

        if (payload.opt("version") != 2 || payload.opt("type") != "command") return
        val sequence = payload.opt("sequence")
        if (sequence !is Int && sequence !is Long) return
        val command = IBERFITWearCommand(
            payload.opt("action") as? String ?: return,
            payload.opt("executionId") as? String ?: return,
            payload.opt("requestId") as? String ?: return,
            (sequence as Number).toLong()
        )
        if (!command.valid()) return
        val action = command.action
        Log.i(TAG, "DATALAYER_COMMAND_RECEIVED action=$action")
        val dispatched = IBERFITWearWorkoutService.dispatch(
            context = this, command = command, sourceNodeId = messageEvent.sourceNodeId
        )

        Log.i(
            TAG,
            "DATALAYER_COMMAND_DISPATCH action=$action dispatched=$dispatched"
        )

        if (!dispatched) {
            IBERFITWearDataLayerRuntime(this).sendReceipt(messageEvent.sourceNodeId, command, false)
            Log.w(
                TAG,
                "Workout command could not be dispatched: $action"
            )
        }
    }

    companion object {
        private const val TAG =
            "IBERFITWearCommand"
    }
}