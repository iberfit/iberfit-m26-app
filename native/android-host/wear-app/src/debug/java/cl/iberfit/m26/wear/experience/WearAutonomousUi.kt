package cl.iberfit.m26.wear.experience

/** Presentation-only Spanish projection. Native Signature renderer may reuse its
 * existing sport icons, metrics typography and 48dp touch targets. */
internal object WearAutonomousUi {
    data class Copy(val title:String,val detail:String,val actions:Map<WearAutonomousHost.Action,String>)
    fun copy(f:WearAutonomousHost.Frame):Copy {
        val (title,detail)=when(f.stage){
            WearAutonomousHost.Stage.LOCKED->"Vincula tu reloj" to "Autoriza este dispositivo desde IBERFIT."
            WearAutonomousHost.Stage.READY->"Entrenar" to "Elige un deporte. Podrás continuar sin el teléfono."
            WearAutonomousHost.Stage.PERMISSIONS->"Prepara tu reloj" to "Permite el pulso y la ubicación precisa; activa el GPS."
            WearAutonomousHost.Stage.SERVICE->"Prepara la captura" to "Vuelve a abrir IBERFIT para activar el servicio de entrenamiento."
            WearAutonomousHost.Stage.OFFLINE->"Sin conexión" to "Conéctate para autorizar un nuevo entrenamiento."
            WearAutonomousHost.Stage.AUTHORIZING->"Preparando…" to "Comprobando que no haya otra actividad activa."
            WearAutonomousHost.Stage.STARTING->"Iniciando…" to "Esperando a los sensores del reloj."
            WearAutonomousHost.Stage.RUNNING->"En entrenamiento" to "Captura desde tu reloj."
            WearAutonomousHost.Stage.PAUSING->"Pausando…" to "Deteniendo los sensores."
            WearAutonomousHost.Stage.PAUSED->"En pausa" to "Reanuda o finaliza cuando quieras."
            WearAutonomousHost.Stage.RESUMING->"Reanudando…" to "Esperando a los sensores."
            WearAutonomousHost.Stage.FINISHING->"Finalizando…" to "Guardando la actividad de forma segura."
            WearAutonomousHost.Stage.SAVED->"Actividad guardada" to "Guardada en el reloj. Pendiente de sincronización."
            WearAutonomousHost.Stage.SYNC_PENDING->"Pendiente de sincronizar" to "Tu actividad se conserva en el reloj."
            WearAutonomousHost.Stage.SYNCED->"Actividad sincronizada" to "Recepción confirmada por IBERFIT."
            WearAutonomousHost.Stage.RECOVERY->when(f.recoveryKind){
                WearBoundRecovery.Kind.NO_CHECKPOINT->"Autorización pendiente" to "No hay un registro deportivo guardado. Comprueba y cierra la reserva antes de empezar otra actividad."
                WearBoundRecovery.Kind.INTERRUPTED_CHECKPOINT->"Actividad interrumpida" to "Conserva los datos guardados sin contabilizar la actividad como completada."
                WearBoundRecovery.Kind.UNVERIFIED_END->"Finalización por comprobar" to "El registro se conservará sin inventar una hora de finalización."
                null->"Actividad por comprobar" to "No se iniciará otra captura hasta comprobar la anterior. Comprueba la autorización o abre IBERFIT en el teléfono."
            }
            WearAutonomousHost.Stage.RECOVERED->"Comprobación completada" to "La reserva se ha cerrado sin contabilizar otro entrenamiento."
        }
        val labels=mapOf(WearAutonomousHost.Action.START to "Comenzar",WearAutonomousHost.Action.PAUSE to "Pausar",WearAutonomousHost.Action.RESUME to "Reanudar",WearAutonomousHost.Action.FINISH to "Finalizar",WearAutonomousHost.Action.SYNC to "Sincronizar",WearAutonomousHost.Action.OPEN_PHONE to "Abrir IBERFIT",WearAutonomousHost.Action.PERMISSIONS to "Revisar permisos",WearAutonomousHost.Action.RECOVER to "Comprobar autorización",WearAutonomousHost.Action.RECOVER_BOUND to "Conservar y cerrar")
        return Copy(title,detail,f.actions.associateWith{labels.getValue(it)})
    }
}
