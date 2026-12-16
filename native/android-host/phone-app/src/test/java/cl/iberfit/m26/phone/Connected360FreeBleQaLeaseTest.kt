package cl.iberfit.m26.phone

import org.junit.Assert.*
import org.junit.Test

class Connected360FreeBleQaLeaseTest {
    private val first = "00000000-0000-4000-8000-000000000001"
    private val second = "00000000-0000-4000-8000-000000000002"
    @Test fun requiresApprovalAndVisibility() {
        val gate = Connected360FreeBleQaLease()
        assertFalse(gate.begin(first, true))
        gate.arm()
        assertFalse(gate.begin(first, false))
        assertFalse(gate.begin("not-a-uuid", true))
        assertTrue(gate.begin(first, true))
        assertTrue(gate.permits(first, true))
        assertFalse(gate.permits(first, false))
        assertFalse(gate.permits(second, true))
    }
    @Test fun exclusiveCaptureAndReplayProtection() {
        val gate = Connected360FreeBleQaLease()
        gate.arm()
        assertTrue(gate.begin(first, true))
        assertFalse(gate.begin(second, true))
        assertFalse(gate.end(second))
        assertTrue(gate.end(first))
        assertFalse(gate.begin(first, true))
        assertTrue(gate.begin(second, true))
        gate.retire()
        assertFalse(gate.permits(second, true))
        assertFalse(gate.begin(first, true))
        gate.arm()
        assertFalse(gate.begin(second, true))
    }
    @Test fun boundedReplayLedgerNeverEvictsLiveTokens() {
        val gate = Connected360FreeBleQaLease()
        gate.arm()
        for (i in 1..256) {
            val segment = "00000000-0000-4000-8000-" + i.toString().padStart(12,'0')
            assertTrue(gate.begin(segment, true))
            assertTrue(gate.end(segment))
        }
        assertFalse(gate.begin("00000000-0000-4000-8000-000000000257", true))
        assertFalse(gate.begin(first, true))
    }
}
