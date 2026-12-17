package cl.iberfit.m26.phone

import org.junit.Assert.*
import org.junit.Test

class Connected360WearSetupPolicyTest {
    @Test fun detectsOnlyConnectedPeersWithMatchingCapability() {
        val peers = Connected360WearSetupPolicy.peers(
            listOf("watch-a" to "Galaxy Watch", "watch-b" to "Otro reloj", "watch-a" to "duplicate", "" to "bad"),
            setOf("watch-a", "disconnected"))
        assertEquals(listOf("watch-a", "watch-b"), peers.map { it.id })
        assertEquals(listOf(true, false), peers.map { it.detected })
    }
    @Test fun sanitizesNamesAndPreservesSeparateDevices() {
        val peers = Connected360WearSetupPolicy.peers(
            listOf("a" to "\n", "b" to "X".repeat(100)), emptySet())
        assertEquals("Reloj Wear OS", peers[0].name)
        assertEquals(60, peers[1].name.length)
        assertFalse(peers[0].detected)
    }
    @Test fun storeRequiresProductionAndTheSameCurrentlyConnectedTarget() {
        assertTrue(Connected360WearSetupPolicy.storeAllowed(true, "a", listOf("a","b")))
        assertFalse(Connected360WearSetupPolicy.storeAllowed(false, "a", listOf("a")))
        assertFalse(Connected360WearSetupPolicy.storeAllowed(true, "a", listOf("b")))
        assertFalse(Connected360WearSetupPolicy.storeAllowed(true, "", listOf("")))
    }
}
