package cl.iberfit.m26.phone

import java.io.File
import java.util.TreeSet

/** Logical names for the existing encrypted formats. No lab journal, paths,
 * arbitrary extensions or plaintext names. Android AtomicFile may leave a
 * recoverable .bak or an uncertain .new; neither is silently hidden. */
internal object Connected360PrivateActivityFiles {
    private val ordinary = Regex("athletic-(account|offline|archive)-v1-[0-9a-f]{64}")
    private val marker = Regex("athletic-catalog-v1-[0-9a-f]{64}-[0-9a-f]{64}")
    private val prefixPattern = Regex("athletic-catalog-v1-[0-9a-f]{64}-")
    fun valid(name: String) = ordinary.matches(name) || marker.matches(name)
    fun file(directory: File, name: String): File {
        require(valid(name))
        check(directory.isDirectory && directory.canRead()) { "CL360_PRIVATE_DIR_UNAVAILABLE" }
        val root = directory.canonicalFile
        val base = File(root,"$name.enc")
        // Do not follow redirected base or AtomicFile sidecars.
        listOf(base,File(base.path+".bak"),File(base.path+".new")).forEach {
            check(it.canonicalFile == it && (!it.exists() || it.isFile)) { "CL360_PRIVATE_PATH_INVALID" }
        }
        return base
    }
    fun absent(base:File):Boolean {
        val parent=checkNotNull(base.parentFile)
        check(parent.isDirectory && parent.canRead()) { "CL360_PRIVATE_DIR_UNAVAILABLE" }
        return !base.exists() && !File(base.path+".bak").exists() && !File(base.path+".new").exists()
    }
    fun listAfter(directory: File, prefix: String, after: String?, limit: Int): List<String> {
        require(prefixPattern.matches(prefix) && limit in 1..11)
        require(after==null || (marker.matches(after) && after.startsWith(prefix)))
        check(directory.isDirectory && directory.canRead()) { "CL360_PRIVATE_DIR_UNAVAILABLE" }
        val names=checkNotNull(directory.list()) { "CL360_PRIVATE_LIST_FAILED" }
        val selected=TreeSet<String>()
        for (physical in names) {
            val logical=when {
                physical.endsWith(".enc.bak") || physical.endsWith(".enc.new") -> physical.dropLast(8)
                physical.endsWith(".enc") -> physical.dropLast(4)
                else -> continue
            }
            if (!marker.matches(logical) || !logical.startsWith(prefix) || (after!=null && logical<=after)) continue
            selected.add(logical)
            if (selected.size>limit) selected.pollLast()
        }
        // Validate the chosen logical files (including sidecars) before exposing names.
        selected.forEach { file(directory,it) }
        return selected.toList()
    }
}
