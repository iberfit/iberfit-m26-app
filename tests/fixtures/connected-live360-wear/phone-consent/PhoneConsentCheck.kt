package cl.iberfit.m26.wear
import android.content.Context
import cl.iberfit.m26.phone.Connected360WearQaPreference
import cl.iberfit.m26.phone.Connected360WearQaCapture
import cl.iberfit.nativebridge.runtime.IBERFITWearQaDurableSelection
import cl.iberfit.nativebridge.runtime.IBERFITWearPreferredPeer
fun main() {
    var count = 0
    fun verify(name: String, result: Boolean) { check(result) { name }; count++; println("OK $name") }
    val context = Context(true)
    val first = Connected360WearQaPhoneConsent(context)
    verify("debug enabled", first.enabled())
    verify("no implicit authorization", !first.permits("phone-a"))
    verify("cannot persist invalid node", !first.save("bad node"))
    verify("user selected node saved", first.save("phone-a"))
    verify("exact source admitted", first.permits("phone-a"))
    verify("other source rejected", !first.permits("phone-b"))
    verify("recreated adapter remembers selection", Connected360WearQaPhoneConsent(context).permits("phone-a"))
    verify("case sensitive", !first.permits("PHONE-A"))
    verify("selection must survive fresh discovery", IBERFITWearPreferredPeer.confirm("phone-a", listOf("phone-a"), listOf("phone-b")) == null)
    verify("not offered cannot be substituted", IBERFITWearPreferredPeer.confirm("phone-b", listOf("phone-a"), listOf("phone-b")) == null)
    context.side("_a").fail = true
    verify("read failure blocks access", !first.permits("phone-a"))
    verify("write failure reported", !first.save("phone-b"))
    verify("revocation failure reported", !first.clear())
    context.side("_a").fail = false
    verify("uncertain write fences every adapter", !first.permits("phone-a") && !Connected360WearQaPhoneConsent(context).permits("phone-b"))
    verify("explicit replacement", first.save("phone-b") && first.permits("phone-b") && !first.permits("phone-a"))
    verify("revocation committed", first.clear())
    verify("revocation persists after recreation", !Connected360WearQaPhoneConsent(context).permits("phone-b"))
    context.side("_a").value = "bad node"
    verify("invalid persisted node ignored", !first.permits("bad node"))
    val broken = Context(true).apply { unavailable = true }
    val brokenAdapter = Connected360WearQaPhoneConsent(broken)
    verify("unavailable storage denies command", !brokenAdapter.permits("phone-a"))
    verify("unavailable storage cannot save", !brokenAdapter.save("phone-a"))
    val release = Context(false).apply { unavailable = true }
    val releaseAdapter = Connected360WearQaPhoneConsent(release)
    verify("release legacy route unchanged", releaseAdapter.permits("phone-a"))
    verify("release does not open QA preferences", releaseAdapter.load() == null && release.openCount == 0)
    verify("release cannot save or clear QA consent", !releaseAdapter.save("phone-a") && !releaseAdapter.clear())
    val partial = Context(true)
    val selected = Connected360WearQaPhoneConsent(partial)
    verify("new v2 pair saved", selected.save("phone-a"))
    val stale = partial.side("_a").durable
    partial.side("_a").fail = true
    verify("one side fails revoke", !selected.clear())
    verify("other side independently invalidates old pair", partial.side("_a").durable == stale && partial.side("_b").durable == null)
    partial.side("_a").fail = false
    partial.restartDiskView()
    // New namespace represents a fresh process lock; copy only durable records.
    val restarted = IBERFITWearQaDurableSelection(partial, "restart")
    partial.getSharedPreferences("restart_a", 0).value = partial.side("consent_v2_a").durable
    partial.getSharedPreferences("restart_b", 0).value = partial.side("consent_v2_b").durable
    verify("partial old pair rejected without in-process fence", restarted.load() == null)
    verify("new consent after failed revoke", selected.save("phone-b"))
    partial.side("consent_v2_b").failNonNull = true
    verify("second activation write fails", !selected.save("phone-c"))
    verify("compensation leaves both durable records empty", partial.side("consent_v2_a").durable == null && partial.side("consent_v2_b").durable == null)
    partial.side("consent_v2_b").failNonNull = false
    verify("recover by explicit selection", selected.save("phone-c"))
    partial.side("consent_v2_b").value = stale
    verify("different epochs rejected", selected.load() == null)
    val phoneContext = Context(true)
    val phone = Connected360WearQaPreference(phoneContext)
    verify("phone no implicit selection", phone.load() == null)
    verify("phone remembers explicitly selected watch", phone.save("watch-a") && Connected360WearQaPreference(phoneContext).load() == "watch-a")
    phoneContext.side("_b").fail = true
    verify("phone failed revoke reported and fenced", !phone.clear() && phone.load() == null)
    verify("phone first record durably invalidated", phoneContext.side("_a").durable == null)
    phoneContext.side("_b").fail = false
    verify("phone can explicitly select again", phone.save("watch-b") && phone.load() == "watch-b")
    verify("phone release never touches storage", !Connected360WearQaPreference(release).save("watch-a") && release.openCount == 0)
    val legacy = Context(true)
    legacy.getSharedPreferences("iberfit_wear_qa_phone_consent_v1", 0).value = "phone-old"
    verify("legacy one-record selection requires explicit consent", Connected360WearQaPhoneConsent(legacy).load() == null)
    val failedDisk = Context(true)
    val oldConsent = Connected360WearQaPhoneConsent(failedDisk)
    verify("establish pair before total failure", oldConsent.save("phone-a"))
    failedDisk.side("_a").fail = true; failedDisk.side("_b").fail = true
    verify("total disk failure reported and process fenced", !oldConsent.clear() && !oldConsent.permits("phone-a"))
    verify("total disk failure cannot prove durable revocation", failedDisk.side("_a").durable != null && failedDisk.side("_b").durable != null)
    failedDisk.side("_a").fail = false; failedDisk.side("_b").fail = false
    verify("explicit retry restores durable revocation", oldConsent.clear() && oldConsent.load() == null)
    val token = Any()
    verify("capture lease acquired", Connected360WearQaCapture.gate.claim(token))
    verify("active capture pins local selection", !phone.save("watch-c") && !phone.clear() && phone.load() == "watch-b")
    Connected360WearQaCapture.gate.release(token, true)
    verify("confirmed stop allows explicit selection", phone.save("watch-c") && phone.load() == "watch-c")
    verify("new capture lease acquired", Connected360WearQaCapture.gate.claim(token))
    Connected360WearQaCapture.gate.release(token, false)
    verify("unconfirmed stop cannot switch device", !phone.save("watch-b") && phone.load() == "watch-c")
    verify("uncertain close still allows privacy revocation", phone.clear() && phone.load() == null && !phone.save("watch-b"))
    println("TOTAL $count")
}
