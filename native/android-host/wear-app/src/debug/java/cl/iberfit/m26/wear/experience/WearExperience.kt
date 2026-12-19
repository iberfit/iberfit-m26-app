package cl.iberfit.m26.wear.experience

/** Read-only UI projection. The existing authenticated phone/session engine remains authoritative.
 * No sensors, remote requests, persistence, credentials or command transport are implemented here. */
object WearExperience {
    enum class Sport(val title: String) { WALKING("Caminar"), RUNNING("Correr"), CYCLING("Ciclismo") }
    enum class Screen { HOME, SPORTS, PREPARE, WORKOUT, PAUSE, SUMMARY, HISTORY, CONNECTION }
    enum class Phase { IDLE, STARTING, RUNNING, PAUSING, PAUSED, RESUMING, FINISHING, SAVING, FINISHED, INTERRUPTED }
    enum class Link { UNKNOWN, DISCONNECTED, CONNECTED_UNAUTHORIZED, AUTHORIZED }
    enum class Action { SPORTS, SELECT_SPORT, HISTORY, CONNECTION, BACK, AUTHORIZE, RETRY, START, PAUSE, RESUME, FINISH, OPEN_PHONE }
    enum class Sync { UNKNOWN, LOCAL_ONLY, PENDING, CONFIRMED, FAILED }
    data class Capabilities(val start: Boolean = false, val pause: Boolean = false, val resume: Boolean = false,
        val finish: Boolean = false, val history: Boolean = false, val authorize: Boolean = false)
    data class Pulse(val bpm: Int, val receivedElapsedMs: Long)
    data class Snapshot(val phase: Phase = Phase.IDLE, val link: Link = Link.UNKNOWN,
        val capabilities: Capabilities = Capabilities(), val sport: Sport? = null,
        val activeMs: Long? = null, val meters: Double? = null, val pulse: Pulse? = null,
        val permissionsReady: Boolean = false, val pending: Boolean = false, val sync: Sync = Sync.UNKNOWN, val checking:Boolean = false, val recovery:Boolean = false, val awaitingPhone:Boolean = false, val partial:Boolean = false, val meanBpm:Double?=null)
    data class View(val screen: Screen, val title: String, val status: String, val actions: Set<Action>,
        val time: String, val distance: String, val heartRate: String)
    private const val MAX_PULSE_AGE_MS = 10_000L // Presentation policy; source may invalidate sooner.
    fun project(requested: Screen, snapshot: Snapshot, now: Long): View {
        val s = snapshot
        val screen = when (s.phase) {
            Phase.STARTING, Phase.RUNNING, Phase.PAUSING, Phase.RESUMING, Phase.FINISHING, Phase.SAVING -> Screen.WORKOUT
            Phase.PAUSED, Phase.INTERRUPTED -> Screen.PAUSE
            Phase.FINISHED -> if (requested in setOf(Screen.WORKOUT, Screen.PAUSE, Screen.PREPARE, Screen.SUMMARY)) Screen.SUMMARY else requested
            Phase.IDLE -> if (requested in setOf(Screen.WORKOUT, Screen.PAUSE, Screen.SUMMARY)) Screen.HOME else requested
        }
        val ready = s.link == Link.AUTHORIZED && s.permissionsReady && !s.pending
        val actions = when (screen) {
            Screen.HOME -> setOf(Action.SPORTS, Action.HISTORY, Action.CONNECTION)
            Screen.SPORTS -> setOf(Action.BACK, Action.SELECT_SPORT)
            Screen.PREPARE -> setOf(Action.BACK) + if (ready && s.capabilities.start && s.sport != null && s.phase == Phase.IDLE) setOf(Action.START) else setOf(Action.OPEN_PHONE)
            Screen.WORKOUT -> if (ready && s.phase == Phase.RUNNING) buildSet { if(s.capabilities.pause) add(Action.PAUSE); if(s.capabilities.finish) add(Action.FINISH) } else if (s.phase == Phase.RUNNING && !ready && !s.pending) setOf(Action.OPEN_PHONE) else emptySet()
            Screen.PAUSE -> if(s.phase==Phase.INTERRUPTED) { if(!s.pending) setOf(Action.OPEN_PHONE) else emptySet() } else if (ready) buildSet { if(s.capabilities.resume) add(Action.RESUME); if(s.capabilities.finish) add(Action.FINISH) } else setOf(Action.OPEN_PHONE)
            Screen.SUMMARY -> setOf(Action.BACK, Action.HISTORY)
            Screen.HISTORY -> setOf(Action.BACK) + if (!s.capabilities.history) setOf(Action.OPEN_PHONE) else emptySet()
            Screen.CONNECTION -> setOf(Action.BACK, Action.RETRY) + if (s.capabilities.authorize && s.link == Link.CONNECTED_UNAUTHORIZED && !s.pending) setOf(Action.AUTHORIZE) else emptySet()
        }
        val pulse = s.pulse?.takeIf { s.phase == Phase.RUNNING && s.link == Link.AUTHORIZED && s.permissionsReady && now >= 0 && it.receivedElapsedMs in 0..now && now-it.receivedElapsedMs <= MAX_PULSE_AGE_MS && it.bpm in 1..250 }
        val time = s.activeMs?.takeIf { it in 0..21_600_000L }?.let { val sec=it/1000; "%02d:%02d:%02d".format(java.util.Locale.ROOT,sec/3600,sec/60%60,sec%60) } ?: "—"
        val distance = s.meters?.takeIf { it.isFinite() && it >= 0 && it <= 1_000_000 }?.let { "%.2f km".format(java.util.Locale.ROOT,it/1000).replace('.',',') } ?: "—"
        val status = when {
            s.recovery -> "Registro pendiente de comprobar"
            s.awaitingPhone -> "Confirma el inicio en el teléfono"
            s.checking -> "Comprobando actividad…"
            s.phase == Phase.INTERRUPTED -> "Actividad interrumpida"
            s.phase == Phase.SAVING -> "Guardando…"
            s.phase == Phase.FINISHING -> "Finalizando…"
            s.phase == Phase.STARTING -> "Iniciando…"
            s.phase == Phase.PAUSING -> "Pausando…"
            s.phase == Phase.RESUMING -> "Reanudando…"
            s.phase == Phase.FINISHED && screen == Screen.SUMMARY -> when(s.sync) {
                Sync.CONFIRMED -> "Sincronización confirmada"
                Sync.LOCAL_ONLY -> if(s.partial) "Guardado localmente · medición parcial" else "Guardado localmente"
                Sync.PENDING -> "Sincronización pendiente"
                Sync.FAILED -> "Sincronización no confirmada"
                Sync.UNKNOWN -> "Estado de sincronización desconocido"
            }
            s.link != Link.AUTHORIZED -> "Conecta tu teléfono"
            !s.permissionsReady -> "Revisa los permisos"
            s.pending -> "Esperando confirmación…"
            s.phase == Phase.PAUSED -> "En pausa"
            s.phase == Phase.RUNNING -> if(s.partial) "En entrenamiento · medición parcial" else "En entrenamiento"
            else -> "Teléfono autorizado"
        }
        val title = when(screen) {
            Screen.HOME -> "IBERFIT"; Screen.SPORTS -> "Entrenar"; Screen.PREPARE -> s.sport?.title ?: "Preparación"
            Screen.WORKOUT -> s.sport?.title ?: "Entrenamiento"; Screen.PAUSE -> "Actividad en pausa"
            Screen.SUMMARY -> "Resumen"; Screen.HISTORY -> "Historial"; Screen.CONNECTION -> "Conexión"
        }
        return View(screen,title,status,actions,time,distance,pulse?.bpm?.toString() ?: s.meanBpm?.takeIf{s.phase==Phase.FINISHED&&s.link==Link.AUTHORIZED&&it.isFinite()&&it in 25.0..240.0}?.let{java.lang.Math.round(it).toString()} ?: "—")
    }
}
