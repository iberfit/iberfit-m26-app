package cl.iberfit.m26.phone
import java.security.KeyPairGenerator
import java.security.Signature
import java.security.spec.ECGenParameterSpec

fun main() {
    val key = KeyPairGenerator.getInstance("EC").apply { initialize(ECGenParameterSpec("secp256r1")) }.generateKeyPair()
    var wall = 1700000000000L
    var elapsed = 1000L
    var visible = true
    var broken = false
    val binding = Connected360NativeAccountBinding(key.public, { wall }, { elapsed })
    val a = Connected360ForegroundAccountAuthority(binding) { check(!broken); visible }
    val owner = "00000000-0000-4000-8000-000000000001"
    val client = "00000000-0000-4000-8000-000000000010"
    val session = "00000000-0000-4000-8000-000000000021"
    val other = "00000000-0000-4000-8000-000000000022"
    var count = 0
    fun ok(value: Boolean, name: String) { check(value) { name }; count++; println("PASS $name") }
    fun deny(name: String, action: () -> Unit) = ok(runCatching(action).isFailure, name)
    fun proof(nonce: String, sid: String = session): Pair<String,String> {
        val m = "IBERFIT_NATIVE_BINDING_V1|gjztkdwfmunnzhtvxrsu|$owner|$client|$sid|$nonce|$wall|${wall+60000}"
        val s = Signature.getInstance("SHA256withECDSAinP1363Format").run { initSign(key.private); update(m.toByteArray()); sign() }.joinToString("") { "%02x".format(it.toInt() and 255) }
        return m to s
    }
    fun accept(p: Pair<String,String>) = a.accept(p.first,p.second)
    fun fresh() = accept(proof(a.challenge()))
    fun advance(n: Long) { elapsed += n; wall += n }
    ok(!a.hasCurrent(), "initial authority unavailable")
    deny("history admission without proof") { a.historyLease() }
    ok(fresh() && a.hasCurrent(), "signed foreground authority")
    val oldHistory=a.historyLease()
    ok(binding.isCurrent(oldHistory) && oldHistory.ownerId==owner, "history admission exact signed owner")
    advance(30000)
    val renewal = a.challenge()
    ok(a.hasCurrent(), "overlapping renewal retains old authority")
    deny("history admission blocked while renewal pending") { a.historyLease() }
    ok(accept(proof(renewal)) && a.hasCurrent(), "same signed session renews")
    ok(!binding.isCurrent(oldHistory) && binding.isCurrent(a.historyLease()), "renewal retires old history receipt")
    advance(30000)
    ok(a.hasCurrent(), "renewed proof valid beyond old deadline")
    val switched = a.challenge()
    deny("different session denied during renewal") { accept(proof(switched,other)) }
    ok(!a.hasCurrent(), "scope mismatch retires authority")
    ok(fresh(), "fresh explicit exchange after retirement")
    val focusHistory=a.historyLease()
    visible = false
    ok(!a.hasCurrent(), "loss of foreground retires authority")
    ok(!binding.isCurrent(focusHistory), "focus retirement fences disk worker")
    visible = true
    ok(!a.hasCurrent(), "foreground return cannot resurrect proof")
    val pending = proof(a.challenge())
    a.retire()
    deny("late signed proof after navigation denied") { accept(pending) }
    ok(!a.hasCurrent(), "late proof cannot restore authority")
    ok(fresh(), "fresh proof after navigation")
    val expired = proof(a.challenge())
    advance(60000)
    deny("renewal after old deadline denied") { accept(expired) }
    ok(!a.hasCurrent(), "expiry clears authority")
    ok(fresh(), "new proof after expiry")
    broken = true
    ok(!a.hasCurrent(), "throwing visibility fails closed")
    broken = false
    ok(!a.hasCurrent(), "recovered visibility does not restore proof")
    val duplicated = proof(a.challenge())
    deny("duplicate outstanding challenge denied") { a.challenge() }
    deny("duplicate challenge invalidates earlier proof") { accept(duplicated) }
    ok(fresh(), "fresh proof after duplicate challenge")
    a.retire()
    a.retire()
    ok(!a.hasCurrent(), "retirement idempotent")
    val workout = "00000000-0000-4000-8000-000000000081"
    var localSession: String? = session
    var brokenSource = false
    val lifecycle = Connected360NativeCaptureAuthority { check(!brokenSource); it.sessionId == localSession }
    val next = Connected360NativeCaptureAuthority { it.sessionId == localSession }
    fun prepare(l: Connected360NativeCaptureAuthority = lifecycle) = a.prepareCapture(l,workout,{wall},{elapsed})
    fun offlineProof(p: Connected360NativeCaptureAuthority.Attempt): Pair<String,String> {
        val m = "IBERFIT_OFFLINE_CAPTURE_V1|gjztkdwfmunnzhtvxrsu|$owner|$client|$session|$workout|${p.challenge}|$wall|${wall+21600000}"
        val s = Signature.getInstance("SHA256withECDSAinP1363Format").run { initSign(key.private); update(m.toByteArray()); sign() }.joinToString("") { "%02x".format(it.toInt() and 255) }
        return m to s
    }
    fun grant(l: Connected360NativeCaptureAuthority, p: Connected360NativeCaptureAuthority.Attempt): Connected360OfflineCaptureAuthorization.Grant {
        val (m,s) = offlineProof(p); return l.accept(p,m,s)
    }
    fun handoff(l: Connected360NativeCaptureAuthority, p: Connected360NativeCaptureAuthority.Attempt): Connected360NativeCaptureAuthority.ServiceAdmission {
        val (m,s) = offlineProof(p); return l.acceptForService(p,m,s)
    }
    deny("capture requires foreground proof") { prepare() }
    ok(fresh(), "fresh capture proof")
    localSession=other
    deny("independent session mismatch") { prepare() }
    localSession=session
    brokenSource=true
    deny("independent authority exception") { prepare() }
    brokenSource=false
    val cancelled=prepare()
    deny("only one pending capture") { prepare() }
    deny("second host blocked") { prepare(next) }
    ok(lifecycle.cancel(cancelled), "cancel releases reservation")
    deny("cancelled challenge rejected") { grant(lifecycle,cancelled) }
    val pendingCapture=prepare()
    visible=false
    deny("pending grant rejected after foreground loss") { grant(lifecycle,pendingCapture) }
    visible=true
    ok(fresh(), "fresh proof after failed admission")
    val p=prepare();val g=grant(lifecycle,p)
    ok(g.active(), "signed grant admitted")
    deny("grant replay rejected") { grant(lifecycle,p) }
    visible=false
    ok(!a.hasCurrent() && g.active(), "grant independent of foreground")
    advance(61000)
    ok(g.active(), "grant survives online TTL")
    localSession=other
    ok(!g.active(), "session replacement revokes grant")
    localSession=session
    ok(!g.active(), "session restoration cannot resurrect grant")
    visible=true
    ok(fresh(), "fresh online proof")
    deny("uncertain shutdown blocks next capture") { prepare() }
    deny("uncertain shutdown blocks second host") { prepare(next) }
    ok(!lifecycle.cancel(p), "cancel after handoff cannot release")
    ok(lifecycle.confirmStopped(p), "confirmed stop releases")
    ok(!lifecycle.confirmStopped(p), "stale confirmation rejected")
    val p2=prepare();val g2=grant(lifecycle,p2)
    lifecycle.retire()
    ok(!g2.active(), "explicit logout revokes grant")
    deny("retired authority cannot be reused") { prepare() }
    deny("retired host retains reservation") { prepare(next) }
    ok(lifecycle.confirmStopped(p2), "retired host accepts stop confirmation")
    val p3=prepare(next);val g3=grant(next,p3)
    advance(21600000)
    ok(!g3.active(), "six hour grant expiry")
    ok(next.confirmStopped(p3), "expired grant releases after stop")
    ok(fresh(), "new signed proof for service handoff")
    val p4=prepare(next); val h=handoff(next,p4)
    deny("service ticket cannot be issued twice") { handoff(next,p4) }
    ok(!h.stopped(true), "unclaimed ticket cannot report sensor shutdown")
    val liveGrant=requireNotNull(h.claim())
    ok(liveGrant.active(), "service claims signed grant")
    ok(h.claim()==null && !h.abandonBeforeClaim(), "service claim is single use")
    ok(!h.stopped(false) && !liveGrant.active(), "uncertain shutdown retires capture without release")
    deny("uncertain service shutdown holds lane") { prepare(next) }
    ok(h.stopped(true), "confirmed shutdown releases same reservation")
    ok(!h.stopped(true), "duplicate shutdown cannot release another reservation")
    val p5=prepare(next); val h2=handoff(next,p5)
    ok(!h.stopped(true), "stale service completion rejected")
    ok(h2.abandonBeforeClaim() && h2.claim()==null, "unused service ticket safely abandoned")
    val p6=prepare(next); val h3=handoff(next,p6); val g6=requireNotNull(h3.claim())
    next.retire()
    ok(!g6.active(), "host logout revokes service grant")
    ok(h3.stopped(true), "service can confirm shutdown after logout")
    // Foreground capture uses continuity only, never a fresh proof after a gap.
    ok(fresh(), "new online proof for foreground continuity")
    val continuous = Connected360NativeCaptureAuthority { binding.isContinuous(it) }
    val first = a.historyLease()
    val c1 = prepare(continuous); val ch1 = handoff(continuous,c1)
    val cg1 = requireNotNull(ch1.claim())
    ok(ch1.isActive(), "claimed capture can renew")
    advance(30000)
    ok(accept(proof(a.challenge())), "capture proof overlapping renewal")
    ok(!binding.isCurrent(first) && binding.isContinuous(first), "history exact, capture continuous")
    advance(31000)
    ok(cg1.active() && ch1.isActive(), "capture survives original 60 second deadline")
    ok(accept(proof(a.challenge())), "second continuous renewal")
    advance(60000)
    ok(!binding.isContinuous(first) && !cg1.active() && !ch1.isActive(), "gap retires capture")
    ok(fresh() && !binding.isContinuous(first) && !cg1.active(), "fresh same-account proof cannot resurrect capture")
    ok(ch1.stopped(true), "confirmed stop releases expired capture")
    val c2=prepare(continuous); val ch2=handoff(continuous,c2); requireNotNull(ch2.claim())
    deny("different session renewal denied during capture") { accept(proof(a.challenge(),other)) }
    ok(!ch2.isActive(), "mismatched session revokes capture")
    ok(ch2.stopped(true), "revoked capture shuts down")
    println("FOREGROUND_AUTHORITY_CHECKS=$count")
}
