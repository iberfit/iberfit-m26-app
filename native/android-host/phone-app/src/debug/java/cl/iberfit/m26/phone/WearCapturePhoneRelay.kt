package cl.iberfit.m26.phone

import android.content.Context
import com.google.android.gms.wearable.MessageClient
import com.google.android.gms.wearable.MessageEvent
import com.google.android.gms.wearable.Wearable
import cl.iberfit.m26.wear.experience.WearCaptureRelayLane
import java.util.concurrent.SynchronousQueue
import java.util.concurrent.ThreadPoolExecutor
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean

/** Phone side of the dedicated broker lane. Selected peer/channel come only
 * from the verified native link and owner; bridge callback uses the existing
 * authenticated foreground WebView transport. No JWT is passed to this class.
 * Uncertain response is dropped; exact outbox proof remains retryable. */
internal class WearCapturePhoneRelay(context:Context,private val chosen:()->WearCaptureRelayLane.Binding?,
    private val current:()->Boolean,
    private val exchange:(peer:String,channel:String,operation:String,json:ByteArray,stillCurrent:()->Boolean)->ByteArray?
):MessageClient.OnMessageReceivedListener {
    private val client=Wearable.getMessageClient(context.applicationContext)
    private val ready=AtomicBoolean(false)
    private val started=AtomicBoolean(false)
    private val disposed=AtomicBoolean(false)
    private val worker=ThreadPoolExecutor(1,1,0,TimeUnit.MILLISECONDS,SynchronousQueue<Runnable>(),
        {r->Thread(r,"IBERFIT-Phone-Capture-Broker")},ThreadPoolExecutor.AbortPolicy())
    fun start():Boolean{
        if(disposed.get()||!started.compareAndSet(false,true))return false
        return runCatching{client.addListener(this).addOnSuccessListener{if(disposed.get())client.removeListener(this)else ready.set(true)}
            .addOnFailureListener{close()};true}.getOrElse{close();false}
    }
    fun close(){if(disposed.compareAndSet(false,true)){ready.set(false);worker.shutdownNow();runCatching{client.removeListener(this)}}}
    private fun live(binding:WearCaptureRelayLane.Binding)=ready.get()&&!disposed.get()&&runCatching{current()&&binding.same(chosen())}.getOrDefault(false)
    override fun onMessageReceived(event:MessageEvent){
        if(!ready.get()||disposed.get()||event.path!=WearCaptureRelayLane.REQUEST_PATH||event.data.size !in 1..WearCaptureRelayLane.MAX_BYTES)return
        val peer=event.sourceNodeId;val data=event.data.copyOf()
        // No unbounded queue; one real request at a time.
        runCatching{worker.execute{
            val binding=runCatching(chosen).getOrNull()?:return@execute
            if(binding.peer!=peer||!live(binding))return@execute
            val frame=WearCaptureRelayLane.Frame.decode(data)?:return@execute
            if(frame.reply||frame.channel!=binding.channel)return@execute
            val result=runCatching{exchange(peer,binding.channel,frame.operation,frame.body()){live(binding)}}.getOrNull()?:return@execute
            if(!live(binding)||result.size !in 2..4096)return@execute
            val raw=runCatching{frame.reply(result).encode()}.getOrNull()?:return@execute
            if(live(binding))runCatching{client.sendMessage(peer,WearCaptureRelayLane.REPLY_PATH,raw)}
        }}
    }
}
