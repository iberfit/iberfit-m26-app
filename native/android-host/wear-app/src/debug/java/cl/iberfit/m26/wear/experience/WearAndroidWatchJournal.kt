package cl.iberfit.m26.wear.experience

import android.content.Context

/** DEBUG native-only assembly. Requires independently authorized account scope
 * on watch. CP05 link alone does NOT supply that scope. Do not mount yet. */
internal class WearAndroidWatchJournal(context:Context){
    private val admission=WearScopedJournalAdmission(context.applicationContext.noBackupFilesDir.toPath(),WearAndroidJournalKeys)
    fun open(scope:WearPhoneCommandGate.Scope,current:()->Boolean):WearPersistentWatchStore = admission.open(
        WearScopedJournalAdmission.Side.WATCH,scope,current,{p,k,a->WearPersistentWatchStore(p,scope,k,a)},{it.pending()})
    fun enroll(scope:WearPhoneCommandGate.Scope,current:()->Boolean,first:()->Boolean):WearPersistentWatchStore = admission.enroll(
        WearScopedJournalAdmission.Side.WATCH,scope,current,first,{p,k,a->WearPersistentWatchStore(p,scope,k,a)},
        {it.provisionNew()},{it.pending()})
}
