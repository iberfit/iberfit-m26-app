package cl.iberfit.m26.wear.experience

import android.app.Activity
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.view.View
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicLong

/** DEBUG native mount of the original Signature View to the CP12 watch session.
 * Caller must provide the SAME serialized worker that owns the Data Layer
 * session, approved consent, Keystore, account issuer and Activity lifecycle.
 * This class neither enrolls a device nor requests permissions nor starts sensors. */
class WearConnectedScreen(activity:Activity,private val worker:Handler,session:WearWatchSession,
    private val checkConnection:((()->Unit)->Unit),private val openPhone:()->Boolean){
    private val main=Handler(Looper.getMainLooper())
    private val controller=WearWatchPresentation(session,SystemClock::elapsedRealtime)
    private val epoch=AtomicLong(0);private val live=AtomicBoolean(false);private val closed=AtomicBoolean(false)
    private val pumpPending=AtomicBoolean(false);private val actionPending=AtomicBoolean(false)
    private var shown:WearHostFence.Authority?=null // main only
    private var connectionAttempt=0L
    private var connectionBusy=false
    val view=WearExperienceView(activity,::dispatch,::connect, { enqueue { controller.leaveSummary() } }, { enqueue { controller.recover() } }, 5_000L)
    private fun mainThread()=check(Looper.myLooper()==Looper.getMainLooper())
    private fun current(e:Long)=!closed.get()&&live.get()&&epoch.get()==e
    private val poll=object:Runnable{override fun run(){if(!live.get()||closed.get())return;refresh();main.postDelayed(this,2000L)}}
    /** Activity invokes onResume/onPause; no periodic work when not visible. */
    fun foreground(visible:Boolean){mainThread();if(closed.get()||live.getAndSet(visible)==visible)return
        epoch.incrementAndGet();connectionAttempt++;connectionBusy=false;main.removeCallbacks(poll);shown=null;view.bindAuthority(null);view.setHostForeground(visible)
        if(visible)main.post(poll) else worker.post { if(!live.get())controller.tick(false) }
    }
    private fun publish(e:Long,frame:WearWatchPresentation.Render?){main.post {
        if(!current(e))return@post
        if(frame==null){shown=null;view.bindAuthority(null);return@post}
        shown=frame.authority;view.bindAuthority(frame.authority)
        val ticket=view.acquireTicket()?:return@post
        if(view.update(ticket,frame.input,frame.at))frame.ack?.let{view.acknowledge(ticket,it.id,it.outcome)}
    }}
    fun refresh(){mainThread();val e=epoch.get();if(!current(e)||!view.isAttachedToWindow||!view.isShown||view.windowVisibility!=View.VISIBLE||!pumpPending.compareAndSet(false,true))return
        if(!worker.post {try{if(current(e)){controller.tick(true);publish(e,controller.render())}}catch(_:Exception){publish(e,null)}finally{pumpPending.set(false)}}){pumpPending.set(false);shown=null;view.bindAuthority(null)}
    }
    private fun enqueue(block:()->Unit):Boolean{mainThread();val e=epoch.get();if(!current(e)||!actionPending.compareAndSet(false,true))return false
        if(!worker.post{try{if(current(e)){block();publish(e,controller.render())}}catch(_:Exception){publish(e,null)}finally{actionPending.set(false)}}){actionPending.set(false);shown=null;view.bindAuthority(null);return false}
        return true
    }
    private fun dispatch(request:WearNavigator.Request){mainThread();val a=shown?:return;val e=epoch.get();if(!current(e))return
        when(request.action){
            WearExperience.Action.RETRY,WearExperience.Action.AUTHORIZE,WearExperience.Action.OPEN_PHONE -> {
                // These are navigation/connection requests, not workout ACKs.
                val ok=runCatching{if(request.action==WearExperience.Action.OPEN_PHONE)openPhone() else {connect();true}}.getOrDefault(false)
                view.acquireTicket()?.let{view.acknowledge(it,request.id,if(ok)WearHostFence.Outcome.APPLIED else WearHostFence.Outcome.REJECTED)}
            }
            else -> if(!enqueue {controller.dispatch(request,a)}) {shown=null;view.bindAuthority(null);refresh()}
        }
    }
    private fun connect(){mainThread();val e=epoch.get();if(!current(e)){view.connectionCheckEnded();return}
        if(connectionBusy)return
        connectionBusy=true;val attempt=++connectionAttempt
        val finish={if(current(e)&&attempt==connectionAttempt&&connectionBusy){connectionBusy=false;view.connectionCheckEnded();refresh()};Unit}
        main.postDelayed({finish()},10_000L)
        try{checkConnection {main.post{finish()}}}catch(_:Exception){finish()}
    }
    fun close(){mainThread();if(!closed.compareAndSet(false,true))return;live.set(false);epoch.incrementAndGet();shown=null;main.removeCallbacks(poll);view.close();worker.post{controller.retire()}}
}
