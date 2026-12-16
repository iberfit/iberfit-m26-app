package cl.iberfit.m26.phone

import java.security.MessageDigest

/** DEBUG-only discoverable archive. Write-ahead encrypted markers precede each
 * immutable record; a marker without a record is PENDING, never an ACK.
 * No eviction, remote ACK or deletion. Listing adapter must enumerate durable
 * logical marker names (including recoverable AtomicFile backups), sorted,
 * exclusively after cursor, scoped to prefix; one process only. */
internal class Connected360IndexedActivityArchive(
    private val binding: Connected360NativeAccountBinding,
    private val lease: Connected360NativeAccountBinding.Lease,
    private val keys: Connected360FreeActivityNativeCipher.Keys,
    private val authority: () -> Boolean,
    private val archiveStorage: (String) -> Connected360AthleticQaRepository.Storage,
    private val catalog: Catalog,
) {
    interface Catalog {
        fun storage(name: String): Connected360AthleticQaRepository.Storage
        fun listAfter(prefix: String, after: String?, limit: Int): List<String>
    }
    data class Entry(val id: String, val record: Connected360AthleticQaCore.Record?)
    data class Page(val entries: List<Entry>, val next: String?)
    companion object {
        private val lane = Any()
        private val uuid = Regex("[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}")
        private val hex = Regex("[0-9a-f]{64}")
        private fun digest(s: String) = MessageDigest.getInstance("SHA-256").digest(s.toByteArray(Charsets.UTF_8)).joinToString("") { "%02x".format(it.toInt() and 255) }
        fun prefix(lease: Connected360NativeAccountBinding.Lease) = "athletic-catalog-v1-${digest(lease.namespace)}-"
        fun name(lease: Connected360NativeAccountBinding.Lease,id: String): String {
            require(uuid.matches(id)); return prefix(lease)+digest("IBERFIT|catalog-marker|v1|${lease.namespace}|$id")
        }
        /** Capture capability may register ONLY its own identifier. This does
         * not grant archive/history reads or permit arbitrary ID selection. */
        fun registerCapture(grant: Connected360OfflineCaptureAuthorization.Grant,
                            keys: Connected360FreeActivityNativeCipher.Keys, catalog: Catalog) {
            registerMarker(grant.scope,keys,catalog,{ grant.active() },grant.workoutId)
        }
        private fun registerMarker(lease: Connected360NativeAccountBinding.Lease,
                                   keys: Connected360FreeActivityNativeCipher.Keys, catalog: Catalog,
                                   current: () -> Boolean, id: String) = synchronized(lane) {
            fun guard() = check(current()) { "CL360_CATALOG_RETIRED" }
            guard(); val name = name(lease,id); val store = catalog.storage(name); val previous = store.read(); guard()
            val cipher = Connected360FreeActivityNativeCipher(lease.projectRef,lease.ownerId,lease.clientId,keys,catalogMarker=name.takeLast(64),isCurrent=current)
            if (previous != null) {
                require(previous.size==64)
                val plain=cipher.open(previous.copyOfRange(0,12),previous.copyOfRange(12,previous.size))
                try { check(plain.toString(Charsets.UTF_8)==id) { "CL360_CATALOG_SCOPE" } } finally { plain.fill(0) }
                guard();return@synchronized
            }
            val existingKey=keys.existing(cipher.alias);guard()
            if(existingKey==null) {
                check(catalog.listAfter(prefix(lease),null,1).isEmpty()) { "CL360_CATALOG_KEY_MISSING" };guard()
            }
            val plain=id.toByteArray(Charsets.UTF_8)
            val sealed=try { cipher.seal(plain,existingKey==null) } finally { plain.fill(0) }
            val raw=sealed.iv+sealed.ciphertext
            guard();store.replace(raw);guard()
            check(store.read()?.contentEquals(raw)==true) { "CL360_CATALOG_UNCONFIRMED" };guard()
        }

    }
    private var retired = false
    private fun current(): Boolean {
        if (!retired && (!binding.isCurrent(lease) || !runCatching(authority).getOrDefault(false))) retired = true
        return !retired
    }
    private fun guard() = check(current()) { "CL360_CATALOG_RETIRED" }
    private fun valid(name: String) = name.startsWith(prefix(lease)) && hex.matches(name.removePrefix(prefix(lease)))
    private fun cipher(name: String): Connected360FreeActivityNativeCipher {
        require(valid(name)); guard()
        return Connected360FreeActivityNativeCipher(lease.projectRef,lease.ownerId,lease.clientId,keys,catalogMarker=name.takeLast(64)) { current() }
    }
    private fun decode(name: String, raw: ByteArray): String {
        require(raw.size == 64) // 36 ASCII UUID + 12 IV + 16 tag
        val plaintext = cipher(name).open(raw.copyOfRange(0,12),raw.copyOfRange(12,raw.size))
        val id = try { plaintext.toString(Charsets.UTF_8) } finally { plaintext.fill(0) }
        check(uuid.matches(id) && name(lease,id)==name) { "CL360_CATALOG_SCOPE" }; guard(); return id
    }
    private fun register(id: String) = registerMarker(lease,keys,catalog,{ current() },id)
    private fun archive() = Connected360FinishedActivityArchive(binding,lease,keys,{ current() },archiveStorage)
    fun put(record: Connected360AthleticQaCore.Record): Boolean = synchronized(lane) {
        guard(); require(record.state==Connected360AthleticQaCore.State.FINISHED)
        register(record.id) // durable discovery even if the next write is interrupted
        val added = archive().put(record); guard(); added
    }
    /** Explicit known-ID backfill; never invents a record from a marker. */
    fun indexKnown(ids: List<String>): Int = synchronized(lane) {
        guard(); val rows = archive().readPage(ids); var found=0
        rows.filterNotNull().forEach { register(it.id); found++ }; guard(); found
    }
    /** Migrate one bounded page of the legacy account journal without removing
     * any legacy record. Repeating the page is safe. Cursor is an activity ID;
     * use a new sweep to catch records added before the cursor. */
    fun importLegacyPage(legacyStorage: (String) -> Connected360AthleticQaRepository.Storage,
                         afterId: String? = null, limit: Int = 10): String? = synchronized(lane) {
        guard(); require(limit in 1..10 && (afterId==null || uuid.matches(afterId)))
        val legacy=Connected360AccountAthleticJournal(binding,lease,keys,legacyStorage) { current() }.read()
        val rows=legacy.history.sortedBy { it.id }.filter { afterId==null || it.id>afterId }
        rows.take(limit).forEach { put(it) }; guard()
        if(rows.size>limit) rows[limit-1].id else null
    }
    fun discover(after: String? = null, limit: Int = 10): Page = synchronized(lane) {
        guard(); require(limit in 1..10 && (after==null || valid(after)))
        val names = catalog.listAfter(prefix(lease),after,limit+1).toList(); guard()
        check(names.size<=limit+1 && names.all { valid(it) && (after==null || it>after) } && names.zipWithNext().all { (a,b)->a<b }) { "CL360_CATALOG_LIST_INVALID" }
        val page = names.take(limit)
        val ids = page.map { n -> decode(n,checkNotNull(catalog.storage(n).read()) { "CL360_CATALOG_MISSING" }) }
        val rows = if(ids.isEmpty()) emptyList() else archive().readPage(ids)
        guard(); Page(ids.zip(rows).map { (id,record)->Entry(id,record) },if(names.size>limit) page.last() else null)
    }
}
