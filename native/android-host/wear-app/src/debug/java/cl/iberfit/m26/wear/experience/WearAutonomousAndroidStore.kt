package cl.iberfit.m26.wear.experience

import android.content.Context

/** Separate no-backup storage and key namespace. Fresh enrollment is explicit;
 * missing journal/key is not a new account. Requires actual host authority. */
internal class WearAutonomousAndroidStore private constructor(private val admission:WearScopedJournalAdmission){
    constructor(context:Context):this(WearScopedJournalAdmission(context.applicationContext.noBackupFilesDir.toPath(),WearAndroidJournalKeys))
    internal constructor(base:java.nio.file.Path,keys:WearScopedJournalAdmission.Keys):this(WearScopedJournalAdmission(base,keys))
    fun open(scope:WearPhoneCommandGate.Scope,current:()->Boolean):WearAutonomousStore=admission.open(
        WearScopedJournalAdmission.Side.AUTONOMOUS_WATCH,scope,current,{p,k,a->WearAutonomousStore(p,scope,k,a)},{it.snapshot()})
    fun enroll(scope:WearPhoneCommandGate.Scope,current:()->Boolean,first:()->Boolean):WearAutonomousStore=admission.enroll(
        WearScopedJournalAdmission.Side.AUTONOMOUS_WATCH,scope,current,first,{p,k,a->WearAutonomousStore(p,scope,k,a)},{it.provisionNew()},{it.snapshot()})
    /** Compose all 3 durable owners using the existing scoped key and distinct
     * AEAD domains. The legacy journal-only API is retained for review; the
     * runtime MUST use bundle open/enroll. Missing siblings never auto-create. */
    data class Bundle(val journal:WearAutonomousStore,val outbox:WearAutonomousOutbox,val replay:WearExclusiveReplayStore)
    private fun bundle(scope:WearPhoneCommandGate.Scope,device:String,p:java.nio.file.Path,k:()->javax.crypto.SecretKey,a:()->Boolean)=
        Bundle(WearAutonomousStore(p,scope,k,a),WearAutonomousOutbox(p,scope,device,k,a),
            WearExclusiveReplayStore(p,scope,device,WearExclusiveCapture.Side.WATCH,k,a))
    private fun verify(b:Bundle){b.journal.snapshot();b.outbox.state();b.replay.verifyExisting()}
    fun openBundle(scope:WearPhoneCommandGate.Scope,device:String,current:()->Boolean):Bundle=admission.open(
        WearScopedJournalAdmission.Side.AUTONOMOUS_WATCH,scope,current,{p,k,a->bundle(scope,device,p,k,a)},::verify)
    fun enrollBundle(scope:WearPhoneCommandGate.Scope,device:String,current:()->Boolean,first:()->Boolean):Bundle=admission.enroll(
        WearScopedJournalAdmission.Side.AUTONOMOUS_WATCH,scope,current,first,{p,k,a->bundle(scope,device,p,k,a)},
        {b->check(first());b.journal.provisionNew();b.outbox.provisionNew(first);b.replay.provisionNew(first)},::verify)
}
