package cl.iberfit.m26.phone

import cl.iberfit.m26.wear.experience.WearPhoneCommandGate as G
import cl.iberfit.m26.wear.experience.WearSportPhoneRouter
import java.util.concurrent.atomic.AtomicBoolean

/** Native process-memory composition only. The original signed service
 * admission remains required; neither this object nor a watch command can
 * authorize capture. Host must supply independently verified current account
 * and account-scoped journal (not merely selected peer or link lifetime).
 * onAttached/onDetached run on the existing service worker; remote messages
 * and local notification commands must use that same bounded worker. */
internal class WearServiceControlAdmission(
    private val scope:G.Scope,
    private val accountCurrent:()->Boolean,
    private val openJournal:(G.Scope,()->Boolean)->G.RecoveryJournal,
    private val binding:()->WearSportPhoneRouter.Binding?,
    private val onAttached:(WearCanonicalWorker)->Unit,
    private val onDetached:()->Unit,
) {
    private val used=AtomicBoolean(false)
    private var attached=false
    private fun current()=runCatching(accountCurrent).getOrDefault(false)
    fun accepts(grant:Connected360OfflineCaptureAuthorization.Grant)=
        current()&&grant.active()&&grant.scope.projectRef==scope.project&&grant.scope.ownerId==scope.account&&grant.scope.clientId==scope.client
    fun create(grant:Connected360OfflineCaptureAuthorization.Grant,sport:Connected360AthleticQaCore.Sport,
        coordinator:Connected360OfflineServiceOrchestrator,elapsed:()->Long,
        enqueue:(()->Unit)->Boolean,changed:()->Unit):WearCanonicalWorker {
        check(used.compareAndSet(false,true)&&accepts(grant))
        val journal=openJournal(scope,::current);journal.pending(scope);check(accepts(grant))
        return WearCanonicalWorker(scope,grant.workoutId,G.Sport.valueOf(sport.name),coordinator,journal,elapsed,::current,binding,enqueue,changed)
    }
    fun attach(worker:WearCanonicalWorker){check(used.get()&&!attached&&current());attached=true;onAttached(worker)}
    fun detach(){if(attached){attached=false;onDetached()}}
}
