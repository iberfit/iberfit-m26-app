package cl.iberfit.m26.wear

import android.os.Looper
import android.content.Context
import cl.iberfit.m26.wear.experience.*
import java.util.concurrent.atomic.AtomicBoolean

/** DEBUG composition boundary from a verified native account and local
 * consent. No enrollment from an Intent, arbitrary peer or web message.
 * The registration worker and main-thread mount are explicitly split.
 * A phone heartbeat is needed to enroll/reserve/sync, NOT to run a granted
 * workout. Local revocation is independent and always checked. */
internal class WearCaptureEnrollmentMount private constructor(private val accountProof:WearWatchAccountProof,
    private val key:WearCaptureDeviceKey, private val transport:WearCaptureBrokerTransport,
    private val issuer:WearExclusiveCapture.Verifier, private val receipt:WearAutonomousTransfer.Verifier,
    private val elapsed:()->Long,private val localConsent:()->Boolean,
    private val independentOwnerCurrent:()->Boolean,private val firstEnrollment:(()->Boolean)?){
    companion object {
        /** Entry point for the independently verified native account owner.
         * Only the compiled QA signing keys are eligible, never peer input. */
        fun fromCompiledPins(context:Context,accountProof:WearWatchAccountProof,
            key:WearCaptureDeviceKey,transport:WearCaptureBrokerTransport,
            elapsed:()->Long,localConsent:()->Boolean,independentOwnerCurrent:()->Boolean,
            firstEnrollment:(()->Boolean)?):WearCaptureEnrollmentMount?=runCatching {
            val pins=checkNotNull(WearCaptureSignerPins.load(
                context.getString(R.string.cl360_capture_grant_spki),
                context.getString(R.string.cl360_capture_grant_pin_sha256),
                context.getString(R.string.cl360_capture_receipt_spki),
                context.getString(R.string.cl360_capture_receipt_pin_sha256)))
            WearCaptureEnrollmentMount(accountProof,key,transport,pins.issuer,pins.receipt,
                elapsed,localConsent,independentOwnerCurrent,firstEnrollment)
        }.getOrNull()
    }
    private val revoked=AtomicBoolean(false)
    private val attempted=AtomicBoolean(false)
    @Volatile private var completed:Registered?=null
    private var installed:WearAutonomousMount.Enrollment?=null // main only
    private fun current()=!revoked.get()&&runCatching{localConsent()&&independentOwnerCurrent()}.getOrDefault(false)
    internal class Registered internal constructor(val owner:WearCaptureEnrollmentMount,val session:String)
    /** Worker only, from explicit native gesture. The same account proof must
     * remain current until registration is verified. */
    fun register(gestureConfirmed:()->Boolean):Registered?=runCatching{
        check(Looper.myLooper()!=Looper.getMainLooper()&&attempted.compareAndSet(false,true)&&current()&&gestureConfirmed())
        val a=checkNotNull(accountProof.current());check(a.scope()==key.scope&&key.side==WearExclusiveCapture.Side.WATCH)
        val authorized={current()&&accountProof.current()==a&&transport.available()}
        val enrollment=WearCaptureEnrollment(key,receipt,elapsed,authorized,transport::enrollmentCall)
        check(enrollment.register(a.session,gestureConfirmed)&&authorized());Registered(this,a.session).also{completed=it}
    }.getOrNull()
    fun install(r:Registered):Boolean{
        check(Looper.myLooper()==Looper.getMainLooper())
        if(r.owner!==this||completed!==r||installed!=null||!current()||!transport.available()||
            accountProof.current()?.let{it.scope()==key.scope&&it.session==r.session}!=true)return false
        val identity=WearAutonomousServiceOwner.Identity(key.scope,r.session,key.pin,issuer,key.verifier,receipt,key::signSport)
        val e=WearAutonomousMount.Enrollment(identity,::current,{current()&&transport.available()},transport,firstEnrollment)
        if(!WearAutonomousMount.installFromVerifiedNativeOwner(e))return false
        completed=null;installed=e;return true
    }
    /** Logout, account replacement, local consent removal, or verified device
     * revocation. Pending encrypted evidence is not erased or transferred. */
    fun retire(){
        check(Looper.myLooper()==Looper.getMainLooper())
        revoked.set(true);completed=null;installed?.let{WearAutonomousMount.retireEnrollment(it)};installed=null;transport.close()
    }
}
