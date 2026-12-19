package cl.iberfit.m26.phone

import cl.iberfit.m26.wear.experience.WearExclusiveCapture
import cl.iberfit.m26.wear.experience.WearPhoneCommandGate

/** Candidate host gate. Must be required at every physical phone capture entry
 * including delegated watch commands and legacy offline authorization. No host
 * wiring here: the existing canonical grant remains additionally mandatory. */
internal class WearExclusivePhoneAdmission(private val grant:WearExclusiveCapture.Grant){
    private fun matches(scope:WearPhoneCommandGate.Scope,activity:String,sport:WearPhoneCommandGate.Sport):Boolean {val r=grant.claims.request;return r.side==WearExclusiveCapture.Side.PHONE&&r.scope==scope&&r.activity==activity&&r.sport==sport}
    fun consume(scope:WearPhoneCommandGate.Scope,activity:String,sport:WearPhoneCommandGate.Sport)=matches(scope,activity,sport)&&grant.consume()
    fun active(scope:WearPhoneCommandGate.Scope,activity:String,sport:WearPhoneCommandGate.Sport)=matches(scope,activity,sport)&&grant.active()
    fun retire()=grant.retire()
}
