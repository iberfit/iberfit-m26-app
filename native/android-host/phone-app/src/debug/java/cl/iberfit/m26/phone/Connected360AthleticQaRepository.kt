package cl.iberfit.m26.phone

/** Single-writer journal, testable with real JCA encryption and a file backend.
 * A missing key, unreadable file or failed replacement is not an empty journal. */
internal class Connected360AthleticQaRepository(private val storage: Storage, private val cipher: Connected360FreeActivityNativeCipher) {
    interface Storage { fun read(): ByteArray?; fun replace(bytes: ByteArray) }
    @Synchronized fun read(): Connected360AthleticQaCodec.Journal = load(storage.read())
    private fun load(raw: ByteArray?): Connected360AthleticQaCodec.Journal {
        if(raw==null) return Connected360AthleticQaCodec.Journal()
        require(raw.size in 29..16_412)
        val plain=cipher.open(raw.copyOfRange(0,12),raw.copyOfRange(12,raw.size))
        return try { Connected360AthleticQaCodec.decode(plain) } finally { plain.fill(0) }
    }
    @Synchronized fun checkpoint(record: Connected360AthleticQaCore.Record, allowExactArchiveRetry: Boolean = false): Connected360AthleticQaCodec.Journal {
        val existing=storage.read(); val before=load(existing)
        // Account-scoped retry after a lost acknowledgement: exact archived
        // content is already durable. Divergent records still fail closed.
        if(allowExactArchiveRetry && record.state==Connected360AthleticQaCore.State.FINISHED) {
            before.history.firstOrNull { it.id==record.id }?.let { archived ->
                check(archived==record) { "ATHLETIC_QA_ARCHIVE_CONFLICT" }
                return before
            }
        }
        val next=before.checkpoint(record)
        val plain=Connected360AthleticQaCodec.encode(next)
        val encrypted=try { cipher.seal(plain,existing==null) } finally { plain.fill(0) }
        val envelope=encrypted.iv+encrypted.ciphertext
        storage.replace(envelope)
        // A write reported successful is checked by read-back, not assumed.
        check(storage.read()?.contentEquals(envelope)==true) { "ATHLETIC_QA_WRITE_UNCONFIRMED" }
        return next
    }
}
