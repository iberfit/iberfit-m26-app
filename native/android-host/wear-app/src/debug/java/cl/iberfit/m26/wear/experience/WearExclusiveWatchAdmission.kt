package cl.iberfit.m26.wear.experience

import cl.iberfit.m26.phone.Connected360AthleticQaCore as Core

/** Exact CP16 admission adapter; cannot manufacture a grant from pairing. */
internal class WearExclusiveWatchAdmission(private val grant:WearExclusiveCapture.Grant):WearAutonomousWorkout.Admission {
    private fun matches(a:WearAutonomousWorkout.Assignment):Boolean {val r=grant.claims.request;return r.side==WearExclusiveCapture.Side.WATCH&&r.scope==a.scope&&r.activity==a.id&&r.sport.name==a.sport.name&&a.untilElapsed==grant.deadline}
    fun assignment():WearAutonomousWorkout.Assignment {val r=grant.claims.request;require(r.side==WearExclusiveCapture.Side.WATCH);return WearAutonomousWorkout.Assignment(r.scope,r.activity,Core.Sport.valueOf(r.sport.name),grant.deadline)}
    override fun consume(assignment:WearAutonomousWorkout.Assignment)=matches(assignment)&&grant.consume()
    override fun active(assignment:WearAutonomousWorkout.Assignment)=matches(assignment)&&grant.active()
}
