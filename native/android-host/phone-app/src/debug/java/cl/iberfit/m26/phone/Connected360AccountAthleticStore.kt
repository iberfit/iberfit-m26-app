package cl.iberfit.m26.phone

import android.content.Context
import android.util.AtomicFile
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.FileNotFoundException

/** DEBUG-only private-files adapter. Sole process; call from a disk worker.
 * Never access the fixed lab journal. No sensor or bridge activation. */
internal object Connected360AccountAthleticStore {
    private fun storage(directory:File,name:String):Connected360AthleticQaRepository.Storage {
        val base=Connected360PrivateActivityFiles.file(directory,name)
        val atomic=AtomicFile(base)
        return object:Connected360AthleticQaRepository.Storage {
            override fun read():ByteArray? = try {
                Connected360PrivateActivityFiles.file(directory,name)
                // AtomicFile.openRead can discard an orphan .new. Preserve uncertain
                // bytes and fail closed if there is no durable base or backup.
                check(base.exists() || File(base.path+".bak").exists() || !File(base.path+".new").exists()) { "CL360_PRIVATE_UNCONFIRMED" }
                atomic.openRead().use { stream ->
                    val out=ByteArrayOutputStream();val buffer=ByteArray(1024)
                    while(true){val n=stream.read(buffer);if(n<0)break;require(out.size()+n<=16_412);out.write(buffer,0,n)}
                    out.toByteArray()
                }
            } catch(e:FileNotFoundException) {
                if(!Connected360PrivateActivityFiles.absent(base))throw e
                null
            }
            override fun replace(bytes:ByteArray) {
                require(bytes.size in 29..16_412)
                Connected360PrivateActivityFiles.file(directory,name)
                check(base.exists() || File(base.path+".bak").exists() || !File(base.path+".new").exists()) { "CL360_PRIVATE_UNCONFIRMED" }
                val out=atomic.startWrite()
                try {out.write(bytes);atomic.finishWrite(out)} catch(e:Exception){atomic.failWrite(out);throw e}
            }
        }
    }
    fun open(context:Context,binding:Connected360NativeAccountBinding,
             lease:Connected360NativeAccountBinding.Lease,sessionStillCurrent:()->Boolean):Connected360AccountAthleticSession {
        val directory=context.applicationContext.noBackupFilesDir
        return Connected360AccountAthleticSession(binding,lease,Connected360FreeActivityAndroidKeys,sessionStillCurrent) { name ->
            require(name==lease.namespace);storage(directory,name)
        }
    }
    /** Capture-only storage factory; never grants history or network access.
     * The caller must own the verified grant and the serialized sensor worker. */
    fun offlineSpool(context:Context,grant:Connected360OfflineCaptureAuthorization.Grant):Connected360OfflineCaptureSpool {
        check(grant.active())
        val directory=context.applicationContext.noBackupFilesDir
        val catalog=catalog(directory,grant.scope)
        return Connected360OfflineCaptureSpool(grant,Connected360FreeActivityAndroidKeys,
            registerPending={ Connected360IndexedActivityArchive.registerCapture(grant,Connected360FreeActivityAndroidKeys,catalog) }) { name ->
            require(name==grant.namespace);storage(directory,name)
        }
    }
    /** Build one coherent set of adapters from an already verified online lease.
     * The caller must retire the authority on logout and serialize service I/O. */
    fun history(context:Context,binding:Connected360NativeAccountBinding,
                lease:Connected360NativeAccountBinding.Lease,sessionStillCurrent:()->Boolean):Connected360NativeHistoryAccess {
        val directory=context.applicationContext.noBackupFilesDir
        val catalog=catalog(directory,lease)
        return Connected360NativeHistoryAccess(binding,lease,Connected360FreeActivityAndroidKeys,sessionStillCurrent,
            { name -> require(name==lease.namespace);storage(directory,name) },
            { name -> require(name.startsWith("athletic-offline-v1-"));storage(directory,name) },
            { name -> require(name.startsWith("athletic-archive-v1-"));storage(directory,name) },catalog)
    }
    private fun catalog(directory:File,lease:Connected360NativeAccountBinding.Lease):Connected360IndexedActivityArchive.Catalog {
        val prefix=Connected360IndexedActivityArchive.prefix(lease)
        return object:Connected360IndexedActivityArchive.Catalog {
            override fun storage(name:String):Connected360AthleticQaRepository.Storage {
                require(name.startsWith(prefix));return Connected360AccountAthleticStore.storage(directory,name)
            }
            override fun listAfter(prefix:String,after:String?,limit:Int):List<String> {
                require(prefix==Connected360IndexedActivityArchive.prefix(lease))
                return Connected360PrivateActivityFiles.listAfter(directory,prefix,after,limit)
            }
        }
    }

}
