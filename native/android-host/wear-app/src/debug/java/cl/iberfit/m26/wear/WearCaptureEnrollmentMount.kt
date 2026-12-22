package cl.iberfit.m26.wear

import android.os.Looper
import android.content.Context
import java.nio.file.Files
import java.nio.file.LinkOption
import java.nio.file.StandardOpenOption
import java.nio.channels.FileChannel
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
    private val independentOwnerCurrent:()->Boolean,private val firstEnrollment:(()->Boolean)?, private val app:Context){
    companion object {
        // One process registration owner; link transport is replaceable only after
        // another independently verified registration for the EXACT same identity.
        private var mounted:Mounted?=null
        private class Relay:WearAutonomousServiceOwner.Transport {
            @Volatile private var port:WearCaptureBrokerTransport?=null
            fun attach(p:WearCaptureBrokerTransport){port=p}
            fun detach(p:WearCaptureBrokerTransport){if(port===p)port=null}
            fun available()=port?.available()==true
            private fun <T> call(c:()->Boolean,f:(WearCaptureBrokerTransport,()->Boolean)->T?):T? {
                val p=port?:return null
                val live={port===p&&c()&&p.available()}
                return if(live()) f(p,live).takeIf{live()} else null
            }
            override fun reserve(r:WearExclusiveCapture.Request,stillCurrent:()->Boolean)=call(stillCurrent){p,c->p.reserve(r,c)}
            override fun cancelUnstarted(p:WearUnstartedRecovery.Proof,stillCurrent:()->Boolean)=call(stillCurrent){t,c->t.cancelUnstarted(p,c)}
            override fun recoverBound(p:WearBoundRecovery.Payload,stillCurrent:()->Boolean)=call(stillCurrent){t,c->t.recoverBound(p,c)}
            override fun importFinished(p:WearAutonomousTransfer.Payload,stillCurrent:()->Boolean)=call(stillCurrent){t,c->t.importFinished(p,c)}
        }
        private class Mounted(val scope:WearPhoneCommandGate.Scope,val session:String,val device:String,
            val enrollment:WearAutonomousMount.Enrollment,val relay:Relay,val current:()->Boolean)
        fun detachTransport(port:WearCaptureBrokerTransport){
            check(Looper.myLooper()==Looper.getMainLooper())
            mounted?.relay?.detach(port)
            WearAutonomousMount.transportChanged()
        }
        fun revokeLocal(){
            check(Looper.myLooper()==Looper.getMainLooper())
            mounted?.let{WearAutonomousMount.retireEnrollment(it.enrollment)}
            mounted=null
        }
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
                elapsed,localConsent,independentOwnerCurrent,firstEnrollment,context.applicationContext)
        }.getOrNull()
    }
    private val revoked=AtomicBoolean(false)
    private val attempted=AtomicBoolean(false)
    @Volatile private var completed:Registered?=null
    private var installed=false // main only
    private fun current()=!revoked.get()&&runCatching{localConsent()&&independentOwnerCurrent()}.getOrDefault(false)
    internal class Registered internal constructor(val owner:WearCaptureEnrollmentMount,val session:String)
    /** Worker only, from explicit native gesture. The same account proof must
     * remain current until registration is verified. */
    fun register(gestureConfirmed:()->Boolean):Registered?=runCatching{
        check(Looper.myLooper()!=Looper.getMainLooper()&&attempted.compareAndSet(false,true)&&current()&&gestureConfirmed())
        val a=checkNotNull(accountProof.current());check(a.scope()==key.scope&&key.side==WearExclusiveCapture.Side.WATCH)
        val authorized={current()&&accountProof.current()==a&&transport.available()}
        val enrollment=WearCaptureEnrollment(key,receipt,elapsed,authorized,transport::enrollmentCall)
        check(enrollment.register(a.session,gestureConfirmed)&&authorized())
        prepareJournal(authorized)
        check(authorized());Registered(this,a.session).also{completed=it}
    }.getOrNull()
    // First-use fence is durable and created only after a signed registration
    // and a local gesture. A failed/partial bundle is never erased or rebuilt.
    private fun prepareJournal(authorized:()->Boolean){
        check(authorized())
        val marker=app.noBackupFilesDir.toPath().resolve("wear-journal-v1-"+key.pin)
        val storage=WearAutonomousAndroidStore(app)
        if(Files.notExists(marker,LinkOption.NOFOLLOW_LINKS)){
            check(firstEnrollment?.invoke()==true&&authorized())
            FileChannel.open(marker,StandardOpenOption.CREATE_NEW,StandardOpenOption.WRITE,LinkOption.NOFOLLOW_LINKS).use{it.force(true)}
            FileChannel.open(marker.parent,StandardOpenOption.READ).use{it.force(true)}
            storage.enrollBundle(key.scope,key.pin,authorized){firstEnrollment?.invoke()==true&&authorized()}
        }else{
            check(Files.isRegularFile(marker,LinkOption.NOFOLLOW_LINKS)&&!Files.isSymbolicLink(marker))
            storage.openBundle(key.scope,key.pin,authorized)
        }
    }
    fun install(r:Registered):Boolean{
        check(Looper.myLooper()==Looper.getMainLooper())
        if(r.owner!==this||completed!==r||installed||!current()||!transport.available()||
            accountProof.current()?.let{it.scope()==key.scope&&it.session==r.session}!=true)return false
        val prior=mounted
        if(prior!=null){
            // Never silently change account, device or session while evidence
            // may still be bound to the original owner.
            if(!prior.current()||prior.scope!=key.scope||prior.session!=r.session||prior.device!=key.pin)return false
            prior.relay.attach(transport);WearAutonomousMount.transportChanged()
        }else{
            val relay=Relay()
            val local=localConsent
            val independent=independentOwnerCurrent
            val still={runCatching{local()&&independent()}.getOrDefault(false)}
            val identity=WearAutonomousServiceOwner.Identity(key.scope,r.session,key.pin,issuer,key.verifier,receipt,key::signSport)
            val expectedProject=if(cl.iberfit.nativebridge.runtime.IBERFITLegacySportAdmission.productionEnabled(app)) WearAccountProofWire.PRODUCTION_PROJECT else WearAccountProofWire.PROJECT
            if(key.scope.project!=expectedProject)return false
            val e=WearAutonomousMount.Enrollment(identity,still,{still()&&relay.available()},relay,null,expectedProject)
            if(!WearAutonomousMount.installFromVerifiedNativeOwner(e))return false
            relay.attach(transport);mounted=Mounted(key.scope,r.session,key.pin,e,relay,still)
            WearAutonomousMount.transportChanged()
        }
        completed=null;installed=true;return true
    }
    /** Logout, account replacement, local consent removal, or verified device
     * revocation. Pending encrypted evidence is not erased or transferred. */
    fun retire(){
        check(Looper.myLooper()==Looper.getMainLooper())
        revoked.set(true);completed=null;detachTransport(transport);installed=false;transport.close()
    }
}
