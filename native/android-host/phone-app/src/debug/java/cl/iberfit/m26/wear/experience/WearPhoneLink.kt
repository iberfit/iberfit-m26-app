package cl.iberfit.m26.wear.experience

import java.util.UUID

class WearPhoneLink(private val clock:()->Long,private val proof: () -> Proof?, private val chosen: () -> String?, private val eligible: () -> Boolean, private val canArm: () -> Boolean = { true }) {
        data class Proof(val scope:WearPhoneCommandGate.Scope,val lease:String){init{require(lease.isNotBlank()&&lease.length<=200&&lease.none(Char::isISOControl))}}
        private data class Arm(val peer:String,val proof:Proof,val deadline:WearLinkDeadline)
        private data class Exchange(val arm:Arm,val nonce:String,val channel:String,var ready:Boolean=false,var sequence:Long=0)
        private var arm: Arm? = null
        private var exchange: Exchange? = null
        private fun current(a: Arm): Boolean = a.deadline.live() && linkSelected(a.peer, chosen) && runCatching { eligible() && proof() == a.proof }.getOrDefault(false)
        private fun clean() { val a = arm; if (a != null && !current(a)) retire() }
        /** Explicit native gesture; cannot replace a live link or an unresolved
         * operation. canArm must check pending journal and admission. eligible is the
         * ongoing independent lifecycle/consent fence, not the busy flag. */
        @Synchronized fun arm(peer: String): Boolean {
            clean(); if (arm != null || !runCatching(canArm).getOrDefault(false) || !WearSportWire.peer(peer) || !linkSelected(peer, chosen)) return false
            val p = runCatching(proof).getOrNull() ?: return false
            val a = Arm(peer, p, WearLinkDeadline(clock)); if (!current(a)) return false
            arm = a; return true
        }
        @Synchronized fun retire() { arm = null; exchange = null }
        @Synchronized fun binding(): WearSportPhoneRouter.Binding? {
            clean(); val x = exchange ?: return null
            return if (x.ready && current(x.arm)) WearSportPhoneRouter.Binding(x.channel, x.arm.proof.scope, x.arm.proof.lease, x.arm.peer) else null
        }
        @Synchronized fun receive(source: String, path: String, raw: ByteArray): WearLinkOutbound? {
            clean(); val a = arm ?: return null
            if (path != WearLinkWire.REQUEST_PATH || source != a.peer || !current(a)) return null
            val f = WearLinkWire.decode(raw) ?: return null
            val x = exchange
            return when (f.kind) {
                WearLinkWire.Kind.HELLO -> {
                    if (x != null) return null // never replace or refresh a live challenge
                    val next = Exchange(a, f.nonce, UUID.randomUUID().toString())
                    exchange = next
                    outgoing(next, WearLinkWire.Kind.OFFER)
                }
                WearLinkWire.Kind.CONFIRM -> {
                    if (x == null || x.ready || f.nonce != x.nonce || f.channel != x.channel) return null
                    x.ready = true
                    outgoing(x, WearLinkWire.Kind.READY)
                }
                WearLinkWire.Kind.RENEW -> {
                    if(x==null || !x.ready || f.channel!=x.channel || f.nonce==x.nonce || f.sequence==null || f.sequence<=x.sequence) return null
                    // Renewal changes only transport freshness; the same verified
                    // proof, selected peer and channel remain mandatory.
                    if(!current(a) || !a.deadline.renew()) return null
                    x.sequence=f.sequence
                    WearLinkOutbound(a.peer,WearLinkWire.REPLY_PATH,WearLinkWire.Frame(WearLinkWire.Kind.RENEWED,f.nonce,x.channel,f.sequence)) {
                        synchronized(this){clean();exchange===x && current(a) && x.ready && x.sequence==f.sequence}
                    }
                }
                else -> null
            }
        }
        private fun outgoing(x: Exchange, kind: WearLinkWire.Kind) = WearLinkOutbound(x.arm.peer, WearLinkWire.REPLY_PATH, WearLinkWire.Frame(kind,x.nonce,x.channel)) {
            synchronized(this) { clean(); exchange === x && current(x.arm) && (if (kind == WearLinkWire.Kind.READY) x.ready else !x.ready) }
        }
    }
