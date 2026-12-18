package cl.iberfit.m26.wear.experience

import java.nio.channels.FileChannel
import java.nio.file.*
import java.security.MessageDigest
import javax.crypto.SecretKey

/** Native composition candidate. No identity is inferred from a key, directory,
 * or Data Layer node. The host must supply independent scope authority and an
 * explicit trusted first-enrollment decision. A failed enrollment leaves a
 * durable directory fence; no automatic retry, repair, key replacement or erase.
 * A simultaneous loss/rollback of all local evidence needs server reconciliation.
 * All methods belong on the serialized disk worker. */
internal class WearScopedJournalAdmission(private val base:Path, private val keys:Keys) {
    enum class Side { PHONE, WATCH, AUTONOMOUS_WATCH }
    interface Keys {
        fun existing(alias:String):SecretKey?
        /** Must refuse an existing alias. Only called after durable fence. */
        fun create(alias:String):SecretKey
    }
    private fun guard(current:()->Boolean) = check(current()) { "WX_ANDROID_JOURNAL_AUTHORITY" }
    private fun root():Path {
        check(Files.isDirectory(base,LinkOption.NOFOLLOW_LINKS)&&!Files.isSymbolicLink(base))
        return base.toRealPath()
    }
    internal fun identifier(side:Side,scope:WearPhoneCommandGate.Scope):String {
        val input="IBERFIT|android-journal|v1|${side.name}|${scope.project}|${scope.account}|${scope.client}"
        return "iberfit-wx-journal-v1-"+MessageDigest.getInstance("SHA-256").digest(input.toByteArray(Charsets.UTF_8)).joinToString(""){"%02x".format(it.toInt() and 255)}
    }
    private fun <T> locked(id:String,current:()->Boolean,block:(Path)->T):T = synchronized(lock) {
        guard(current);val root=root();val file=root.resolve("$id.admission-lock")
        check(!Files.isSymbolicLink(file));FileChannel.open(file,StandardOpenOption.CREATE,StandardOpenOption.WRITE,LinkOption.NOFOLLOW_LINKS).use { c ->
            c.lock().use { guard(current);block(root.resolve(id)).also{guard(current)} }
        }
    }
    fun <T> open(side:Side,scope:WearPhoneCommandGate.Scope,current:()->Boolean,
        factory:(Path,()->SecretKey,()->Boolean)->T, verify:(T)->Unit):T {
        val id=identifier(side,scope)
        return locked(id,current){ directory ->
            check(Files.isDirectory(directory,LinkOption.NOFOLLOW_LINKS)&&!Files.isSymbolicLink(directory)){"WX_ANDROID_JOURNAL_MISSING"}
            val key=keyReader(id,current);key()
            factory(directory,key,current).also{verify(it);guard(current)}
        }
    }
    fun <T> enroll(side:Side,scope:WearPhoneCommandGate.Scope,current:()->Boolean,firstEnrollment:()->Boolean,
        factory:(Path,()->SecretKey,()->Boolean)->T,provision:(T)->Unit,verify:(T)->Unit):T {
        val id=identifier(side,scope)
        return locked(id,current){directory ->
            guard(current);check(firstEnrollment()){"WX_ANDROID_ENROLLMENT_NOT_AUTHORIZED"}
            check(Files.notExists(directory,LinkOption.NOFOLLOW_LINKS)&&keys.existing(id)==null){"WX_ANDROID_ENROLLMENT_ALREADY_EXISTS_OR_UNCERTAIN"}
            guard(current);check(firstEnrollment());Files.createDirectory(directory)
            // Fence before creating key. If fsync fails, do not proceed or remove it.
            FileChannel.open(directory.parent,StandardOpenOption.READ).use{it.force(true)}
            guard(current);check(firstEnrollment());keys.create(id);guard(current)
            val key=keyReader(id,current);key()
            factory(directory,key,current).also { provision(it);verify(it);guard(current) }
        }
    }
    private fun keyReader(id:String,current:()->Boolean):()->SecretKey = {
        guard(current);val key=checkNotNull(keys.existing(id)){"WX_ANDROID_JOURNAL_KEY_MISSING"}
        check(key.algorithm=="AES");guard(current);key
    }
    companion object {private val lock=Any()}
}
