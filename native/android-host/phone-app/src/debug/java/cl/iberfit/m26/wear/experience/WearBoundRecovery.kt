package cl.iberfit.m26.wear.experience

import cl.iberfit.m26.phone.Connected360AthleticQaCore as Core
import cl.iberfit.m26.phone.Connected360AthleticQaCodec as Codec

/** Distinct from completed-activity import and pre-bind cancellation.
 * Original checkpoint bytes are retained exactly. Neither an end time nor
 * additional measurements are reconstructed after interruption. */
internal object WearBoundRecovery {
    interface Fence:WearExclusiveCapture.ReplayFence {
        fun retireExact(c:WearExclusiveCapture.Claims):Boolean
        fun retiredExact(c:WearExclusiveCapture.Claims):Boolean
    }
    enum class Kind { NO_CHECKPOINT, INTERRUPTED_CHECKPOINT, UNVERIFIED_END }
    fun kind(j:Codec.Journal):Kind {
        if(j.current!=null){require(j.history.isEmpty());return Kind.INTERRUPTED_CHECKPOINT}
        if(j.history.isEmpty())return Kind.NO_CHECKPOINT
        require(j.history.size==1&&j.history.single().endedEpochMs==null)
        return Kind.UNVERIFIED_END
    }
    fun requireMatches(j:Codec.Journal,c:WearExclusiveCapture.Claims):Kind {
        val k=kind(j)
        val r=j.current?:j.history.singleOrNull()
        if(r!=null){
            require(r.id==c.request.activity&&r.sport.name==c.request.sport.name)
            require(r.endedEpochMs==null&&r.startedEpochMs<=8640000000000000L)
            require(r.meters==0.0||r.fixes>=2);if(c.request.side==WearExclusiveCapture.Side.WATCH)require(r.pulse.count==r.pulse.wearCount)
            require(if(k==Kind.INTERRUPTED_CHECKPOINT)r.state!=Core.State.FINISHED else r.state==Core.State.FINISHED)
        }
        return k
    }
    private fun digest(v:String)=WearAutonomousTransfer.digest(v)
    fun terminal(e:WearExclusiveCapture.Envelope,j:String,k:Kind)=
        "IBERFIT_${WearAutonomousTransfer.request(e).side.name}_BOUND_RECOVERY_V1|${digest(e.message)}|${digest(j)}|${k.name}|IDLE_FENCE_RETIRED"
    data class Payload(val grant:WearExclusiveCapture.Envelope,val journal:String,val kind:Kind,val terminal:WearAutonomousTransfer.Signed) {
        init{require(journal.length in 1..1024)}
        fun journalValue():Codec.Journal {
            val raw=WearAutonomousTransfer.decode(journal,768);val j=Codec.decode(raw)
            require(Codec.encode(j).contentEquals(raw)&&WearBoundRecovery.kind(j)==kind);return j
        }
        fun expectedTerminal()=WearBoundRecovery.terminal(grant,journal,kind)
        fun expectedReceipt()="IBERFIT_CAPTURE_RECOVERY_V1|${digest(grant.message)}|${digest(journal)}|${digest(terminal.message)}|${kind.name}|ARCHIVED_CLOSED"
        fun validate(issuer:WearExclusiveCapture.Verifier,device:WearAutonomousTransfer.Verifier):WearExclusiveCapture.Claims {
            val c=WearAutonomousTransfer.claims(grant,issuer);require(requireMatches(journalValue(),c)==kind)
            device.verify(terminal,expectedTerminal());return c
        }
    }
    fun make(e:WearExclusiveCapture.Envelope,j:Codec.Journal,sign:(String)->WearAutonomousTransfer.Signed):Payload {
        val k=kind(j);val encoded=WearAutonomousTransfer.encode(Codec.encode(j))
        return Payload(e,encoded,k,sign(terminal(e,encoded,k)))
    }
    class Receipt private constructor(val payload:Payload,val signed:WearAutonomousTransfer.Signed) {
        companion object {
            fun verify(p:Payload,s:WearAutonomousTransfer.Signed,v:WearAutonomousTransfer.Verifier):Receipt {
                v.verify(s,p.expectedReceipt());return Receipt(p,s)
            }
        }
    }
}
