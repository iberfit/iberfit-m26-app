package cl.iberfit.m26.wear.experience

import android.content.Context

/** DEBUG native-only assembly. No manifest registration. Scope authority must
 * be verified by the phone host independently of the selected watch node. */
internal class WearAndroidPhoneJournal(context:Context){
    private val admission=WearScopedJournalAdmission(context.applicationContext.noBackupFilesDir.toPath(),WearAndroidJournalKeys)
    fun open(scope:WearPhoneCommandGate.Scope,current:()->Boolean):WearDurableCommandJournal = admission.open(
        WearScopedJournalAdmission.Side.PHONE,scope,current,{p,k,a->WearDurableCommandJournal(p,scope,k,a)},{it.pending(scope)})
    fun enroll(scope:WearPhoneCommandGate.Scope,current:()->Boolean,first:()->Boolean):WearDurableCommandJournal = admission.enroll(
        WearScopedJournalAdmission.Side.PHONE,scope,current,first,{p,k,a->WearDurableCommandJournal(p,scope,k,a)},
        {it.provisionNew()},{it.pending(scope)})
}
