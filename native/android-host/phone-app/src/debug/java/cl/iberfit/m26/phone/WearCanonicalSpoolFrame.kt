package cl.iberfit.m26.phone

import cl.iberfit.m26.wear.experience.WearCheckpointEvidence
import cl.iberfit.m26.wear.experience.WearPhoneCommandGate as Gate

/** Dormant adapter to the real canonical codec. Both the encrypted spool writer
 * and every spool reader must migrate together before any new frame is written.
 * Ordinary account journal/archive codecs are unchanged. No Android registration.
 * The caller retains the existing single-writer lane, grant and encrypted
 * storage; it must verify a full readback before acknowledging persistence. */
internal class WearCanonicalSpoolFrame(scope:Gate.Scope, workoutId:String) {
    private fun canonical(bytes:ByteArray):Connected360AthleticQaCodec.Journal {
        val j=Connected360AthleticQaCodec.decode(bytes)
        require(if(j.current!=null)j.history.isEmpty() else j.history.size==1)
        return j
    }
    private val codec=WearCheckpointEvidence(scope,workoutId){bytes->
        val j=canonical(bytes);val r=j.current?:j.history.single()
        WearCheckpointEvidence.RecordIdentity(r.id,Gate.Sport.valueOf(r.sport.name),r.state.name.takeUnless { it=="INTERRUPTED" }?.let(Gate.Phase::valueOf))
    }
    fun decode(authenticatedPlain:ByteArray):Connected360AthleticQaCodec.Journal = canonical(codec.decode(authenticatedPlain).canonical)
    private fun checkedNext(previous:ByteArray,next:Connected360AthleticQaCodec.Journal):ByteArray {
        val before=decode(previous)
        require(before.current!=null)
        val record=next.current?:next.history.single()
        require(before.checkpoint(record)==next)
        return Connected360AthleticQaCodec.encode(next)
    }
    fun transition(previousAuthenticatedPlain:ByteArray,next:Connected360AthleticQaCodec.Journal,entry:Gate.Entry,journal:Gate.Journal,stopped:Boolean):ByteArray =
        codec.transition(previousAuthenticatedPlain,checkedNext(previousAuthenticatedPlain,next),entry,journal,stopped)
    fun retain(previousAuthenticatedPlain:ByteArray,next:Connected360AthleticQaCodec.Journal):ByteArray =
        codec.retain(previousAuthenticatedPlain,checkedNext(previousAuthenticatedPlain,next))
    fun proof(authenticatedPlain:ByteArray,entry:Gate.Entry,stillCurrent:()->Boolean):WearCheckpointEvidence.Proof = codec.proof(authenticatedPlain,entry,stillCurrent)
}
