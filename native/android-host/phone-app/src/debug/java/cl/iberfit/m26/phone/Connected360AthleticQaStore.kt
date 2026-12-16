package cl.iberfit.m26.phone

import android.content.Context
import android.util.AtomicFile
import java.io.File
import java.io.FileNotFoundException
import java.util.concurrent.Executors

/** One process, one serialized disk lane. No WebView or account binding.
 * The fixed QA scope is NOT a user identity and must never be used in release. */
internal object Connected360AthleticQaStore {
    val io=Executors.newSingleThreadExecutor()
    @Volatile private var repository: Connected360AthleticQaRepository?=null
    @Synchronized fun repository(context: Context): Connected360AthleticQaRepository {
        repository?.let{return it}
        val base=File(context.noBackupFilesDir,"athletic-qa-v1.enc")
        val atomic=AtomicFile(base)
        val storage=object:Connected360AthleticQaRepository.Storage {
            override fun read(): ByteArray? {
                return try { atomic.openRead().use { stream ->
                    val out=java.io.ByteArrayOutputStream(); val buffer=ByteArray(1024)
                    while(true){ val n=stream.read(buffer); if(n<0)break; require(out.size()+n<=16_412); out.write(buffer,0,n) }; out.toByteArray()
                } } catch(e:FileNotFoundException) {
                    if(base.exists()||File(base.path+".bak").exists()||File(base.path+".new").exists()) throw e
                    null
                }
            }
            override fun replace(bytes:ByteArray) {
                val out=atomic.startWrite()
                try { out.write(bytes); atomic.finishWrite(out) } catch(e:Exception) { atomic.failWrite(out); throw e }
            }
        }
        val cipher=Connected360FreeActivityNativeCipher("gjztkdwfmunnzhtvxrsu","00000000-0000-4000-8000-000000000026",
            "00000000-0000-4000-8000-000000000027",Connected360FreeActivityAndroidKeys){true}
        return Connected360AthleticQaRepository(storage,cipher).also{repository=it}
    }
}
