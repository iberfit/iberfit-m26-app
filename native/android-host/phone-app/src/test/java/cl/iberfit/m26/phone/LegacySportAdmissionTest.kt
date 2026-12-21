package cl.iberfit.m26.phone

import cl.iberfit.nativebridge.runtime.IBERFITLegacySportAdmission
import org.junit.Assert.*
import org.junit.Test

class LegacySportAdmissionTest {
    @Test fun exclusiveQaIsFailClosed(){
        assertFalse(IBERFITLegacySportAdmission.permits(true,"cl.iberfit.m26.qa",true))
        assertFalse(IBERFITLegacySportAdmission.permits(true,"cl.iberfit.m26.qa",null))
        assertTrue(IBERFITLegacySportAdmission.permits(true,"cl.iberfit.m26.qa",false))
    }
    @Test fun releaseAndOtherAppsRemainUnchanged(){
        listOf(null,true,false).forEach {
            assertTrue(IBERFITLegacySportAdmission.permits(false,"cl.iberfit.m26",it))
            assertTrue(IBERFITLegacySportAdmission.permits(true,"other.application",it))
        }
    }
}
