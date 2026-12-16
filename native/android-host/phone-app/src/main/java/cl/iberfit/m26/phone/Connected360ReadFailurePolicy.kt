package cl.iberfit.m26.phone

internal enum class Connected360ReadFailureReason(val wireCode: String) {
    PERMISSION_REQUIRED("M26_HEALTH_PERMISSION_REQUIRED"),
    UPDATE_REQUIRED("M26_HEALTH_CONNECT_UPDATE_REQUIRED"),
    UNAVAILABLE("M26_HEALTH_CONNECT_UNAVAILABLE"),
}

internal class Connected360ReadFailure(val reason: Connected360ReadFailureReason) : IllegalStateException(reason.wireCode)

// Exact allowlist: no framework error strings, health data, app IDs or device IDs.
internal fun connected360ReadFailureCode(error: Exception, production: Boolean): String = when {
    error.message == "M26_HEALTH_V46_CURSOR_INVALID" -> "M26_HEALTH_V46_CURSOR_INVALID"
    production && error is Connected360ReadFailure -> error.reason.wireCode
    else -> "M26_HEALTH_PERMISSION_OR_READ_FAILED"
}
