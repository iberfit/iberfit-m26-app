package cl.iberfit.m26.wear

import cl.iberfit.m26.wear.experience.WearAccountProofWire
import org.junit.Assert.*
import org.junit.Test

class WearAccountConsentFingerprintTest {
    private val a=WearAccountProofWire.Account("11111111-1111-4111-8111-111111111111",
        "22222222-2222-4222-8222-222222222222","33333333-3333-4333-8333-333333333333")
    @Test fun sameAccountAcrossNewSession(){
        val first=WearAccountConsentFingerprint.of("phone-a",a)
        assertTrue(first.matches(Regex("[a-f0-9]{64}")))
        assertEquals(first,WearAccountConsentFingerprint.of("phone-a",a.copy(session="44444444-4444-4444-8444-444444444444")))
    }
    @Test fun differentPeerOwnerAndClientCannotReuseConsent(){
        val first=WearAccountConsentFingerprint.of("phone-a",a)
        assertNotEquals(first,WearAccountConsentFingerprint.of("phone-b",a))
        assertNotEquals(first,WearAccountConsentFingerprint.of("phone-a",a.copy(owner="44444444-4444-4444-8444-444444444444")))
        assertNotEquals(first,WearAccountConsentFingerprint.of("phone-a",a.copy(client="44444444-4444-4444-8444-444444444444")))
    }
    @Test(expected=IllegalArgumentException::class) fun rejectInvalidPeer(){
        WearAccountConsentFingerprint.of("phone\n",a)
    }
}
