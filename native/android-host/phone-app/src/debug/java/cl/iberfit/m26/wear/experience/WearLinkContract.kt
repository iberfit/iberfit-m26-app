package cl.iberfit.m26.wear.experience

/** Read-only integration contract for the existing Smart Device Connect implementation.
 * All input comes from the trusted native host, never WebView or an advertised capability alone.
 * No node IDs or account identifiers are stored or exposed by the presentation layer.
 */
object WearLinkContract {
    enum class Discovery { UNKNOWN, SEARCHING, READY, ERROR }
    enum class Install { UNKNOWN, MISSING, PRESENT }
    enum class Permission { UNKNOWN, REQUIRED, READY }
    enum class Consent { UNKNOWN, REQUIRED, VERIFIED, REVOKED }
    enum class Status { SIGN_IN, SEARCHING, SEARCH_FAILED, NO_WATCH, SELECT_WATCH, OFFLINE, CHECK_INSTALL, INSTALL_REQUIRED, CHECK_CONSENT, CONSENT_REQUIRED, REVOKED, PERMISSIONS, READY, BUSY, CHECK_ACCOUNT }
    enum class Action { RETRY, SELECT, OPEN_STORE, AUTHORIZE, OPEN_PERMISSIONS, MANAGE }
    data class Node(val id: String, val label: String, val reachable: Boolean, val install: Install) {
        init { require(id.isNotBlank() && id.length<=128 && id.none(Char::isISOControl)); require(label.isNotBlank() && label.length<=60 && label.none(Char::isISOControl)) }
    }
    // A fresh authenticated account binding is independent from the device's transport consent.
    data class Evidence(val scope: String, val node: String, val consent: Consent, val verifiedAt: Long) {
        init { require(scope.isNotBlank() && node.isNotBlank() && verifiedAt>=0) }
    }
    data class Input(val revision: Long, val scope: String?, val accountVerified: Boolean, val discovery: Discovery,
        val nodes: List<Node> = emptyList(), val selected: String? = null, val evidence: Evidence? = null,
        val permission: Permission = Permission.UNKNOWN, val capturedAt: Long = 0,
        val foreground: Boolean = false, val busy: Boolean = false, val storeAvailable: Boolean = false) {
        init { require(revision>=0 && capturedAt>=0 && (scope==null || scope.isNotBlank())); require(nodes.size<=32 && nodes.map{it.id}.distinct().size==nodes.size) }
    }
    data class View(val status: Status, val label: String, val actions: Set<Action>, val link: WearExperience.Link, val ready: Boolean, val accountVerified: Boolean)
    const val MAX_AGE_MS=30_000L // UI freshness policy only; host authorization is independently mandatory.
    private fun fresh(at:Long,now:Long)=at in 0..now && now-at<=MAX_AGE_MS
    fun project(i:Input, now:Long):View {
        fun view(s:Status,label:String,actions:Set<Action> = emptySet(),link:WearExperience.Link=WearExperience.Link.UNKNOWN,ready:Boolean=false)=View(s,label,if(i.foreground&&!i.busy)actions else emptySet(),link,ready,i.scope!=null&&i.accountVerified)
        if(i.scope==null) return view(Status.SIGN_IN,"Accede a IBERFIT en tu teléfono")
        if(!i.accountVerified) return view(Status.CHECK_ACCOUNT,"Comprobando tu cuenta",setOf(Action.RETRY))
        if(i.busy) return view(Status.BUSY,"Comprobando conexión…")
        if(i.discovery==Discovery.ERROR) return view(Status.SEARCH_FAILED,"No se pudo comprobar el reloj",setOf(Action.RETRY))
        if(i.discovery!=Discovery.READY || !fresh(i.capturedAt,now)) return view(Status.SEARCHING,"Buscando tu reloj…",setOf(Action.RETRY))
        val node=i.nodes.singleOrNull{it.id==i.selected}
        if(node==null) return if(i.nodes.isEmpty()) view(Status.NO_WATCH,"No encontramos un reloj",setOf(Action.RETRY),WearExperience.Link.DISCONNECTED) else view(Status.SELECT_WATCH,"Elige tu reloj",setOf(Action.SELECT,Action.RETRY))
        if(!node.reachable) return view(Status.OFFLINE,"Tu reloj no está conectado",setOf(Action.RETRY,Action.SELECT),WearExperience.Link.DISCONNECTED)
        if(node.install==Install.UNKNOWN) return view(Status.CHECK_INSTALL,"Comprobando instalación",setOf(Action.RETRY))
        if(node.install==Install.MISSING) return view(Status.INSTALL_REQUIRED,"Instala IBERFIT en tu reloj",setOf(Action.RETRY,Action.SELECT)+(if(i.storeAvailable)setOf(Action.OPEN_STORE) else emptySet()),WearExperience.Link.CONNECTED_UNAUTHORIZED)
        val evidence=i.evidence?.takeIf{it.scope==i.scope && it.node==node.id && fresh(it.verifiedAt,now)}
        val consent=evidence?.consent ?: Consent.UNKNOWN
        if(consent==Consent.REVOKED) return view(Status.REVOKED,"Autorización retirada",setOf(Action.AUTHORIZE,Action.SELECT),WearExperience.Link.CONNECTED_UNAUTHORIZED)
        if(consent==Consent.UNKNOWN) return view(Status.CHECK_CONSENT,"Comprobando autorización",setOf(Action.RETRY,Action.SELECT),WearExperience.Link.CONNECTED_UNAUTHORIZED)
        if(consent==Consent.REQUIRED) return view(Status.CONSENT_REQUIRED,"Autoriza tu reloj una sola vez",setOf(Action.AUTHORIZE,Action.SELECT),WearExperience.Link.CONNECTED_UNAUTHORIZED)
        if(i.permission!=Permission.READY) return view(Status.PERMISSIONS,"Revisa los permisos del reloj",setOf(Action.OPEN_PERMISSIONS,Action.RETRY),WearExperience.Link.AUTHORIZED)
        return view(Status.READY,"Reloj conectado y autorizado",setOf(Action.MANAGE),WearExperience.Link.AUTHORIZED,true)
    }
    /** Only allow the current UI action against an unchanged, fresh observation.
     * Host must recheck authority and selected peer before performing it. */
    fun allows(i:Input, revision:Long, action:Action, now:Long):Boolean = i.revision==revision && action in project(i,now).actions
    /** Stale state cannot grant start or expose live pulse in the existing presentation. */
    fun constrain(snapshot:WearExperience.Snapshot, view:View):WearExperience.Snapshot = if(!view.accountVerified) WearExperience.Snapshot(link=view.link) else snapshot.copy(
        link=view.link, permissionsReady=snapshot.permissionsReady&&view.ready,
        capabilities=if(view.ready)snapshot.capabilities else snapshot.capabilities.copy(start=false,pause=false,resume=false,finish=false),
        pulse=if(view.ready)snapshot.pulse else null)
}
