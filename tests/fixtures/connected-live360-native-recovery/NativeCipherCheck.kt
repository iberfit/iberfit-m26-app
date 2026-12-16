package cl.iberfit.m26.phone
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey

fun main() {
    val project = "abcdefghijklmnopqrst"
    val owner = "00000000-0000-4000-8000-000000000001"
    val client = "00000000-0000-4000-8000-000000000002"
    val other = "00000000-0000-4000-8000-000000000003"
    var count = 0
    fun checkCase(label: String, ok: Boolean) { check(ok) { label }; println("PASS $label"); count++ }
    fun fails(block: () -> Unit) = runCatching(block).isFailure
    class Keys : Connected360FreeActivityNativeCipher.Keys {
        val map = mutableMapOf<String, SecretKey>(); var created = 0; var beforeGet: () -> Unit = {}
        override fun existing(alias: String): SecretKey? { beforeGet(); return map[alias] }
        override fun getOrCreate(alias: String): SecretKey = existing(alias) ?: KeyGenerator.getInstance("AES").apply { init(256) }.generateKey().also { map[alias] = it; created++ }
    }
    val keys = Keys(); var active = true
    fun cipher(o: String = owner, c: String = client, p: String = project) = Connected360FreeActivityNativeCipher(p,o,c,keys) { active }
    val a = cipher(); val payload = "synthetic exercise data".toByteArray()
    checkCase("scope rejects malformed project", fails { cipher(p="wrong") })
    checkCase("scope rejects malformed account", fails { cipher(o="wrong") })
    checkCase("hashed alias has no owner plaintext", !a.alias.contains(owner) && a.alias.matches(Regex("iberfit\\.free\\.activity\\.qa\\.v2\\.[a-f0-9]{64}")))
    checkCase("missing key cannot encrypt existing record", fails { a.seal(payload,false) } && keys.created == 0)
    checkCase("missing key cannot decrypt", fails { a.open(ByteArray(12),ByteArray(32)) } && keys.created == 0)
    val s = a.seal(payload,true); val t = a.seal(payload,true)
    checkCase("one key for repeated provisioning", keys.created == 1)
    checkCase("provider random IVs", s.iv.size==12 && !s.iv.contentEquals(t.iv))
    checkCase("GCM tag and encrypted payload", s.ciphertext.size==payload.size+16 && !s.ciphertext.contentEquals(t.ciphertext))
    checkCase("recreated instance recovers", cipher().open(s.iv,s.ciphertext).contentEquals(payload))
    checkCase("existing-only save works", a.seal(payload,false).ciphertext.size==payload.size+16)
    val changed = s.ciphertext.copyOf(); changed[0] = (changed[0].toInt() xor 1).toByte()
    checkCase("tampering rejected", fails { a.open(s.iv,changed) })
    checkCase("wrong IV rejected", fails { a.open(ByteArray(12),s.ciphertext) })
    checkCase("wrong IV length rejected", fails { a.open(ByteArray(11),s.ciphertext) })
    checkCase("short ciphertext rejected", fails { a.open(s.iv,ByteArray(16)) })
    checkCase("oversized plaintext rejected", fails { a.seal(ByteArray(131073),true) })
    checkCase("empty plaintext rejected", fails { a.seal(ByteArray(0),true) })
    val b = cipher(o=other); val c = cipher(c=other); val d = cipher(p="abcdefghijklmnopqrsu")
    checkCase("different owner key alias", a.alias!=b.alias)
    checkCase("different client key alias", a.alias!=c.alias)
    checkCase("different project key alias", a.alias!=d.alias)
    // Even if a faulty backend shares the key, AAD still isolates identities.
    for ((name, foreign) in listOf("owner" to b,"client" to c,"project" to d)) {
        keys.map[foreign.alias] = keys.map.getValue(a.alias)
        checkCase("AAD rejects foreign $name", fails { foreign.open(s.iv,s.ciphertext) })
    }
    val e = cipher(); keys.beforeGet = { active=false }
    checkCase("revoked lease during key read rejected", fails { e.open(s.iv,s.ciphertext) })
    active=true; keys.beforeGet={}
    checkCase("revoked lease cannot reactivate", fails { e.open(s.iv,s.ciphertext) })
    var throwing = true
    val g = Connected360FreeActivityNativeCipher(project,owner,client,keys) { if (throwing) error("identity unavailable") else true }
    checkCase("identity provider error retires lease", fails { g.open(s.iv,s.ciphertext) })
    throwing = false
    checkCase("identity provider recovery requires new lease", fails { g.open(s.iv,s.ciphertext) })
    val f = cipher(); f.retire()
    checkCase("explicit retire rejects reads and writes", fails { f.open(s.iv,s.ciphertext) } && fails { f.seal(payload,false) })
    keys.map.remove(a.alias)
    checkCase("key loss does not provision on open", fails { a.open(s.iv,s.ciphertext) } && keys.created==1)
    checkCase("key loss does not provision on existing save", fails { a.seal(payload,false) } && keys.created==1)
    println("NATIVE_CIPHER_CHECKS=$count")
}
