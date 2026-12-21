package cl.iberfit.m26.wear

import android.app.Activity
import android.content.Intent
import android.widget.LinearLayout

/** No release activation until real authority, backend, build and physical gates. */
internal class WearAutonomousMount(service:IBERFITWearWorkoutService) {
    fun handleStart(intent:Intent?,legacyBusy:Boolean,promoteForeground:(String)->Unit,stopService:()->Unit)=false
    fun hasOwner()=false
    fun destroy()=Unit
    fun environmentChanged()=Unit
    companion object {
        fun legacyAllowed()=true
        fun activityResumed(activity:Activity,root:LinearLayout)=Unit
        fun activityPaused(activity:Activity)=Unit
        fun permissionsChanged(activity:Activity,code:Int)=Unit
    }
}
