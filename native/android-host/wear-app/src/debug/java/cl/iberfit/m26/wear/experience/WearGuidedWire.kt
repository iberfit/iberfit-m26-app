package cl.iberfit.m26.wear.experience

import cl.iberfit.m26.wear.experience.WearGuidedTraining.*
import java.util.UUID

/** Maps only CP27's supported actions. Host must authenticate the offer and
 * correlate it with a fresh canonical snapshot before calling this mapper.
 * No network retry or receipt acceptance is performed here. */
object WearGuidedWire {
    data class Offer(val token:String,val scope:Scope,val coordinate:Coordinate,
        val occurrenceRevision:Long,val executionRevision:Long,val profile:Profile,
        val actions:Set<Action>,val receivedElapsedMs:Long,val ttlMs:Long=15000)
    private fun uuid(s:String)=runCatching{UUID.fromString(s).toString()==s}.getOrDefault(false)
    fun submit(request:Request,offer:Offer,now:Long):Map<String,Any>? {
        if(!uuid(offer.token)||!uuid(request.operationId)||request.scope!=offer.scope||request.coordinate!=offer.coordinate||
            request.occurrenceRevision!=offer.occurrenceRevision||request.executionRevision!=offer.executionRevision||
            offer.ttlMs!=15000L||offer.receivedElapsedMs<0||now<offer.receivedElapsedMs||now-offer.receivedElapsedMs>=offer.ttlMs||request.action !in offer.actions)return null
        val body=linkedMapOf<String,Any>("token" to offer.token,"operationId" to request.operationId,"action" to request.action.name)
        when(request.action){
            Action.RECORD -> {
                val o=request.observed?:return null
                if(request.reason!=null||!o.validFor(offer.profile))return null
                val observed=linkedMapOf<String,Any>()
                o.reps?.let{observed["reps"]=it};o.seconds?.let{observed["seconds"]=it};o.loadKg?.let{observed["loadKg"]=it}
                o.loadBasis?.let{observed["loadBasis"]=when(it){LoadBasis.TOTAL->"total";LoadBasis.PER_HAND->"per-hand";LoadBasis.PER_SIDE->"per-side";LoadBasis.PER_IMPLEMENT->"per-implement";LoadBasis.BODYWEIGHT->"bodyweight";LoadBasis.ASSISTANCE->"assistance"}}
                o.rpe?.let{observed["rpe"]=it};o.rir?.let{observed["rir"]=it};body["observed"]=observed
            }
            Action.SKIP -> {val reason=request.reason?.trim()?:return null;if(request.observed!=null||reason.isBlank()||reason.length>500||reason.any(Char::isISOControl))return null;body["reason"]=reason;body["confirmed"]=true}
            else -> return null
        }
        return mapOf("version" to 1,"requestId" to UUID.randomUUID().toString(),"kind" to "SUBMIT","body" to body)
    }
}
