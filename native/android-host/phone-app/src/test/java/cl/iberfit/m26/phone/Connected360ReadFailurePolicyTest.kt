package cl.iberfit.m26.phone

import org.junit.Assert.assertEquals
import org.junit.Test

class Connected360ReadFailurePolicyTest {
    @Test fun productionOnlyDisclosesKnownReasons() {
        for (reason in Connected360ReadFailureReason.entries) {
            assertEquals(reason.wireCode, connected360ReadFailureCode(Connected360ReadFailure(reason), true))
            assertEquals("M26_HEALTH_PERMISSION_OR_READ_FAILED", connected360ReadFailureCode(Connected360ReadFailure(reason), false))
        }
    }
    @Test fun frameworkFailureNeverLeaksRawDetails() {
        assertEquals("M26_HEALTH_PERMISSION_OR_READ_FAILED", connected360ReadFailureCode(IllegalStateException("sensitive framework message"), true))
        assertEquals("M26_HEALTH_PERMISSION_OR_READ_FAILED", connected360ReadFailureCode(IllegalStateException("M26_HEALTH_PERMISSION_REQUIRED"), true))
    }
    @Test fun keepsExistingCursorRecoveryCode() {
        for (production in listOf(false, true)) assertEquals("M26_HEALTH_V46_CURSOR_INVALID", connected360ReadFailureCode(IllegalStateException("M26_HEALTH_V46_CURSOR_INVALID"), production))
    }
}
