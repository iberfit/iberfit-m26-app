package cl.iberfit.nativebridge.runtime

import android.content.Context
import android.content.pm.ApplicationInfo

/** Immutable, local QA build admission. Neither a WebView message, pairing,
 * Intent nor a network flag can switch the installed policy.
 * Missing/invalid resource fails closed only for the exact QA application.
 * Production and other applications retain their previous behavior. */
object IBERFITLegacySportAdmission {
    private const val QA="cl.iberfit.m26.qa"
    private const val RESOURCE="cl360_exclusive_capture_qa"
    fun permits(debug:Boolean,applicationId:String,exclusive:Boolean?):Boolean =
        !debug||applicationId!=QA||exclusive==false
    fun allows(context:Context):Boolean {
        val app=context.applicationContext
        val debug=app.applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE != 0
        if(!debug||app.packageName!=QA)return true
        val exclusive=runCatching {
            val id=app.resources.getIdentifier(RESOURCE,"bool",app.packageName)
            if(id==0)null else app.resources.getBoolean(id)
        }.getOrNull()
        return permits(debug,app.packageName,exclusive)
    }
    /** STOP and PAUSE are deliberately never blocked by the build fence. */
    fun allowsCommand(context:Context,action:String):Boolean=
        action !in setOf("start","resume")||allows(context)
}
