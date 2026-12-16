package cl.iberfit.m26.phone

import java.security.MessageDigest

/** DEBUG candidate: individually encrypted immutable finished records. One
 * account-scoped key, per-record AAD, bounded reads by known IDs. No listing,
 * eviction, network or deletion. Sole process, atomic storage required. */
internal class Connected360FinishedActivityArchive(
    private val binding: Connected360NativeAccountBinding,
    private val lease: Connected360NativeAccountBinding.Lease,
    private val keys: Connected360FreeActivityNativeCipher.Keys,
    private val authority: () -> Boolean,
    private val storage: (String) -> Connected360AthleticQaRepository.Storage,
) {
    companion object {
        private val lane = Any()
        private val uuid = Regex("[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}")
        const val MAX_PAGE = 10
        fun namespace(lease: Connected360NativeAccountBinding.Lease, id: String): String {
            require(uuid.matches(id))
            return "athletic-archive-v1-" + MessageDigest.getInstance("SHA-256")
                .digest("IBERFIT|finished-archive|v1|${lease.namespace}|$id".toByteArray(Charsets.UTF_8))
                .joinToString("") { "%02x".format(it.toInt() and 255) }
        }
    }
    private var retired = false
    private fun current(): Boolean {
        if (!retired && (!binding.isCurrent(lease) || !runCatching(authority).getOrDefault(false))) retired = true
        return !retired
    }
    private fun guard() = check(current()) { "CL360_ARCHIVE_RETIRED" }
    private fun repo(id: String): Connected360AthleticQaRepository {
        guard()
        val name = namespace(lease,id)
        val cipher = Connected360FreeActivityNativeCipher(lease.projectRef,lease.ownerId,lease.clientId,keys,archiveWorkoutId=id) { current() }
        return Connected360AthleticQaRepository(storage(name),cipher)
    }
    private fun readRecord(repo: Connected360AthleticQaRepository, id: String): Connected360AthleticQaCore.Record? {
        val journal = repo.read(); guard()
        check(journal.current == null && journal.history.size <= 1) { "CL360_ARCHIVE_INVALID" }
        return journal.history.singleOrNull()?.also { check(it.id == id) { "CL360_ARCHIVE_SCOPE" } }
    }
    fun put(record: Connected360AthleticQaCore.Record): Boolean = synchronized(lane) {
        guard(); require(record.state == Connected360AthleticQaCore.State.FINISHED)
        val repo = repo(record.id)
        val previous = readRecord(repo,record.id)
        check(previous == null || previous == record) { "CL360_ARCHIVE_CONFLICT" }
        if (previous == null) repo.checkpoint(record,allowExactArchiveRetry=true)
        guard(); check(readRecord(repo,record.id) == record) { "CL360_ARCHIVE_UNCONFIRMED" }
        guard(); previous == null
    }
    fun readPage(ids: List<String>): List<Connected360AthleticQaCore.Record?> = synchronized(lane) {
        guard(); val requested = ids.toList()
        require(requested.size in 1..MAX_PAGE && requested.distinct().size == requested.size && requested.all(uuid::matches))
        val rows = requested.map { id -> readRecord(repo(id),id) }
        guard(); rows
    }
}
