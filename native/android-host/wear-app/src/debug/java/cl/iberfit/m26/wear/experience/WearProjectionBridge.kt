package cl.iberfit.m26.wear.experience

/** One read-only composition boundary. All supplied values still require the
 * verified native host and its current ticket. Never grants account authority. */
object WearProjectionBridge {
    data class Evidence(val scope: WearAthleticMetrics.Scope, val revision: Long,
        val supported: Set<WearAthleticMetrics.Metric>, val speed: WearAthleticMetrics.Sample? = null,
        val steps: WearAthleticMetrics.Sample? = null)

    /** Link observations can only reduce existing capabilities. Missing or stale
     * link evidence must not silently authorize any mutation. */
    fun constrain(input: WearNavigator.Input, link: WearLinkContract.Input, now: Long): WearNavigator.Input? {
        if (input.scope == null || link.scope != input.scope || input.revision != link.revision || now < 0) return null
        val v = WearLinkContract.project(link, now)
        if (!v.accountVerified) return null
        val s = WearLinkContract.constrain(input.snapshot, v)
        // Device readiness never elevates the host's own link authority.
        val combined = if (input.snapshot.link != WearExperience.Link.AUTHORIZED && s.link == WearExperience.Link.AUTHORIZED)
            s.copy(link=input.snapshot.link, permissionsReady=false, pulse=null,
                capabilities=s.capabilities.copy(start=false,pause=false,resume=false,finish=false)) else s
        return input.copy(snapshot=combined)
    }

    fun metrics(input: WearNavigator.Input, now: Long): WearAthleticMetrics.Page? {
        val e = input.athletic ?: return null
        val account = input.scope ?: return null
        val execution = input.execution ?: return null
        val s = input.snapshot
        val sport = s.sport ?: return null
        val expected = WearAthleticMetrics.Scope(account, execution, sport)
        if (e.scope != expected || e.revision != input.revision || s.link != WearExperience.Link.AUTHORIZED || !s.permissionsReady) return null
        return WearAthleticMetrics.project(WearAthleticMetrics.Input(expected,s,input.revision,true,e.supported,e.speed,e.steps),expected,now)
    }
}
