package cl.iberfit.m26.wear.experience

import android.content.Context
import java.util.concurrent.Executor
import cl.iberfit.m26.wear.experience.WearSportDataLayerPort.Lane
import cl.iberfit.m26.wear.experience.WearSportDataLayerPort.Side

/** Native Data Layer composition. Host must own a bounded serialized worker
 * and invoke close on revocation/destruction. No implicit activation or retry. */
class WearSessionPorts(context:Context,side:Side,worker:Executor,
    private val incoming:(String,String,ByteArray)->Unit):WearSessionTransport {
    @Volatile private var closed=false
    @Volatile private var started=false
    private val ports=Lane.entries.associateWith{lane->WearSportDataLayerPort(context,side,worker,lane){source,path,data->
        if(ready())incoming(source,path,data)
    }}
    @Synchronized fun start():Boolean {
        if(closed||started)return false
        started=true
        if(!ports.values.all{it.start()}){close();return false}
        return true
    }
    fun ready():Boolean {
        if(closed||!started)return false
        if(ports.values.any{it.closed()}){close();return false}
        return ports.values.all{it.ready()}
    }
    @Synchronized fun close(){if(!closed){closed=true;ports.values.forEach{it.close()}}}
    override fun send(lane:Lane,peer:String,payload:()->ByteArray?,uncertain:()->Unit):Boolean {
        if(!ready())return false
        return requireNotNull(ports[lane]).send(peer,{if(ready())payload()else null},{if(ready())uncertain()})
    }
}
