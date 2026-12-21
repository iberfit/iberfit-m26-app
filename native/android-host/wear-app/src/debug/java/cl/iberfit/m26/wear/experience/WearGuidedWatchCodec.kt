package cl.iberfit.m26.wear.experience

import org.json.JSONObject
import org.json.JSONTokener

/** Android platform JSON decoding + exact semantic validation. No COMMIT,
 * credentials, arbitrary script or mutation route. Terminal metadata is NOT
 * proof that the canonical snapshot agrees; the guided reducer must confirm. */
internal class WearGuidedWatchCodec(private val elapsed: () -> Long, private val expectedScope: () -> WearGuidedTraining.Scope?) : WearGuidedWatchLane.Codec {
    sealed class Value {
        data class Offer(val wire: WearGuidedWire.Offer, val title: String?, val group: WearGuidedTraining.Group, val totalSets: Int) : Value()
        data class Pending(val operationId: String) : Value()
        object Empty : Value()
        data class Receipt(val operationId: String, val outcome: String, val receiptHash: String? = null,
            val occurrenceRevision: Long? = null, val executionRevision: Long? = null) : Value()
    }
    private fun obj(raw: String): JSONObject {
        val tokener = JSONTokener(raw)
        val o = tokener.nextValue() as? JSONObject ?: error("GUIDED_JSON_OBJECT")
        require(tokener.nextClean() == '\u0000')
        return o
    }
    private fun exact(o: JSONObject, vararg keys: String) = o.length() == keys.size && keys.all { o.has(it) }
    private fun str(o: JSONObject, k: String) = o.opt(k) as? String ?: error("GUIDED_JSON_STRING")
    private fun uuid(o: JSONObject, k: String) = str(o,k).also {
        require(it.matches(Regex("[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}")))
    }
    private fun integer(o: JSONObject, k: String, min: Long, max: Long = 9_007_199_254_740_991L): Long {
        val n = o.opt(k)
        val result = when(n) { is Int -> n.toLong(); is Long -> n; else -> error("GUIDED_INTEGER") }
        require(result in min..max); return result
    }
    private fun safe(s: String,max: Int) = s.length in 1..max && s.none(Char::isISOControl)
    private fun scope(o: JSONObject, revision: Long): WearGuidedTraining.Scope {
        require(exact(o,"accountId","clientId","occurrenceId","sessionId","executionId"))
        return WearGuidedTraining.Scope(uuid(o,"accountId"),uuid(o,"clientId"),uuid(o,"occurrenceId"),uuid(o,"executionId"),uuid(o,"sessionId"),revision)
    }
    override fun request(kind: WearGuidedWatchLane.Kind, requestId: String, operationId: String?, body: String): String? = runCatching {
        val b = obj(body)
        when(kind) {
            WearGuidedWatchLane.Kind.OFFER -> require(operationId == null && b.length() == 0)
            WearGuidedWatchLane.Kind.INSPECT -> require(exact(b,"operationId") && uuid(b,"operationId") == operationId)
            WearGuidedWatchLane.Kind.SUBMIT -> {
                require(uuid(b,"operationId") == operationId); uuid(b,"token")
                when(str(b,"action")) {
                    "RECORD" -> {
                        require(exact(b,"token","operationId","action","observed"))
                        val o = b.optJSONObject("observed") ?: error("GUIDED_OBSERVED")
                        val permitted = setOf("reps","seconds","loadKg","loadBasis","rpe","rir")
                        require(o.keys().asSequence().all { it in permitted })
                        fun number(k: String): Double? {
                            if(!o.has(k)) return null
                            return (o.opt(k) as? Number)?.toDouble() ?: error("GUIDED_NUMBER")
                        }
                        val reps = if(o.has("reps")) integer(o,"reps",1,10000).toInt() else null
                        val seconds = if(o.has("seconds")) integer(o,"seconds",1,86400).toInt() else null
                        val rir = if(o.has("rir")) integer(o,"rir",0,10).toInt() else null
                        val basis = if(!o.has("loadBasis")) null else when(str(o,"loadBasis")){
                            "total"->WearGuidedTraining.LoadBasis.TOTAL;"per-hand"->WearGuidedTraining.LoadBasis.PER_HAND
                            "per-side"->WearGuidedTraining.LoadBasis.PER_SIDE;"per-implement"->WearGuidedTraining.LoadBasis.PER_IMPLEMENT
                            "bodyweight"->WearGuidedTraining.LoadBasis.BODYWEIGHT;"assistance"->WearGuidedTraining.LoadBasis.ASSISTANCE
                            else->error("GUIDED_LOAD_BASIS")
                        }
                        val observed=WearGuidedTraining.Observed(reps,seconds,number("loadKg"),basis,number("rpe"),rir)
                        require(observed.validFor(if(seconds!=null) WearGuidedTraining.Profile.TIMED else WearGuidedTraining.Profile.REPS))
                    }
                    "SKIP" -> require(exact(b,"token","operationId","action","reason","confirmed") && b.opt("confirmed") == true && safe(str(b,"reason").trim(),500))
                    else -> error("GUIDED_ACTION")
                }
            }
        }
        JSONObject().put("version",1).put("requestId",requestId).put("kind",kind.name).put("body",b).toString()
    }.getOrNull()
    override fun reply(json: String): WearGuidedWatchLane.Decoded? = runCatching {
        val o = obj(json)
        require(exact(o,"status","version","requestId","kind","scope","value") && str(o,"status") == "OK" && integer(o,"version",1,1)==1L)
        val rid=uuid(o,"requestId"); val kind=WearGuidedWatchLane.Kind.valueOf(str(o,"kind")); val s=o.optJSONObject("scope")?:error("GUIDED_SCOPE")
        val trusted=expectedScope() ?: error("GUIDED_NO_CANONICAL_SCOPE")
        val target=scope(s,trusted.sourceRevision); require(target==trusted); val v=o.optJSONObject("value")?:error("GUIDED_VALUE")
        var op: String? = null
        val value: Value = when(kind){
            WearGuidedWatchLane.Kind.OFFER -> {
                if(exact(v,"pendingOperationId")) Value.Pending(uuid(v,"pendingOperationId"))
                else {
                    require(exact(v,"offer"))
                    if(v.isNull("offer")) Value.Empty else {
                        val a=v.optJSONObject("offer")?:error("GUIDED_OFFER")
                        require(exact(a,"token","ttlMs","coordinate","occurrenceRevision","executionRevision","group","title","totalSets","profile","actions","scope"))
                        val occ=integer(a,"occurrenceRevision",0);val rev=integer(a,"executionRevision",1)
                        val ascope=scope(a.optJSONObject("scope")?:error("GUIDED_SCOPE"),trusted.sourceRevision)
                        require(ascope==target)
                        val c=a.optJSONObject("coordinate")?:error("GUIDED_COORDINATE")
                        require(exact(c,"blockId","exerciseId","setNumber"))
                        val coord=WearGuidedTraining.Coordinate(str(c,"blockId"),str(c,"exerciseId"),integer(c,"setNumber",1,100).toInt())
                        val total=integer(a,"totalSets",coord.setNumber.toLong(),100).toInt()
                        val profile=WearGuidedTraining.Profile.valueOf(str(a,"profile"))
                        val actions=a.optJSONArray("actions")?:error("GUIDED_ACTIONS")
                        require(actions.length() in 1..2)
                        val allowed=(0 until actions.length()).map { WearGuidedTraining.Action.valueOf(actions.opt(it) as? String ?: error("GUIDED_ACTION")) }.toSet()
                        require(allowed.size==actions.length() && allowed==(if(profile==WearGuidedTraining.Profile.OTHER) setOf(WearGuidedTraining.Action.SKIP) else setOf(WearGuidedTraining.Action.RECORD,WearGuidedTraining.Action.SKIP)))
                        val ttl=integer(a,"ttlMs",15000,15000);val title=if(a.isNull("title")) null else str(a,"title").also{require(safe(it,100))}
                        Value.Offer(WearGuidedWire.Offer(uuid(a,"token"),ascope,coord,occ,rev,profile,allowed,elapsed().also{require(it>=0)},ttl),title,
                            WearGuidedTraining.Group.valueOf(str(a,"group")),total)
                    }
                }
            }
            WearGuidedWatchLane.Kind.SUBMIT,WearGuidedWatchLane.Kind.INSPECT -> {
                op=uuid(v,"operationId");val outcome=str(v,"outcome")
                if(outcome in setOf("STAGED_LOCAL","UNKNOWN")){
                    require(exact(v,"operationId","outcome"));Value.Receipt(requireNotNull(op),outcome)
                }else{
                    require(kind==WearGuidedWatchLane.Kind.INSPECT && outcome in setOf("APPLIED","REJECTED") && exact(v,"operationId","outcome","receiptHash","occurrenceRevision","executionRevision"))
                    val hash=str(v,"receiptHash");require(hash.matches(Regex("[a-f0-9]{64}")))
                    Value.Receipt(requireNotNull(op),outcome,hash,integer(v,"occurrenceRevision",0),integer(v,"executionRevision",1))
                }
            }
        }
        WearGuidedWatchLane.Decoded(kind,rid,target.account,target.client,target.occurrence,target.session,target.execution,op,value)
    }.getOrNull()
}
