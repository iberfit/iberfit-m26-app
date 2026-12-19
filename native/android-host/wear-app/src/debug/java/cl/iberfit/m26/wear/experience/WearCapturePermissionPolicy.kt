package cl.iberfit.m26.wear.experience

/** Pure permission policy for the existing native foreground service. Actual
 * requests must be user-initiated from a visible Activity; no background grant. */
internal object WearCapturePermissionPolicy {
    const val FINE="android.permission.ACCESS_FINE_LOCATION"
    const val COARSE="android.permission.ACCESS_COARSE_LOCATION"
    const val LEGACY="android.permission.BODY_SENSORS"
    const val HEART="android.permission.health.READ_HEART_RATE"
    fun pulsePermission(sdk:Int,target:Int)=if(sdk>=36&&target>=36)HEART else LEGACY
    fun missing(sdk:Int,target:Int,granted:(String)->Boolean):List<String> = buildList {
        val p=pulsePermission(sdk,target);if(!granted(p))add(p)
        if(!granted(FINE)){add(FINE);if(sdk>=31)add(COARSE)}
    }
}
