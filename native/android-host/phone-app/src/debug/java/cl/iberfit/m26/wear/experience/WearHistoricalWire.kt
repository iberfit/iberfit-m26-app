package cl.iberfit.m26.wear.experience

/** Historical lookup only. The old channel is watch-side correlation, not
 * an authorization credential. The current channel is independently authorized, even when unchanged. */
object WearHistoricalWire {
    const val REQUEST_PATH="/iberfit/sport-history/v1/request"
    const val REPLY_PATH="/iberfit/sport-history/v1/reply"
    const val MAX_BYTES=768
    data class Query(val channel:String,val old:WearSportWire.Operation,val attempt:String){
        init{require(WearSportWire.uuid(channel)&&WearSportWire.uuid(attempt)&&
            setOf(old.channel,old.id,old.execution,attempt).size==4 && channel !in setOf(old.id,old.execution,attempt))}
    }
    data class Reply(val query:Query,val result:WearSportWire.Result)
    private fun fields(q:Query)=with(q.old){listOf(q.channel,channel,id,revision.toString(),action.name,execution,sport.name,q.attempt)}
    private fun bytes(f:List<String>)=f.joinToString("|").toByteArray(Charsets.US_ASCII).also{require(it.size<=MAX_BYTES)}
    fun encode(q:Query)=bytes(listOf("WH1","Q")+fields(q))
    fun encode(r:Reply)=bytes(listOf("WH1","R")+fields(r.query)+r.result.name)
    private fun parse(raw:ByteArray):List<String>{require(raw.size in 1..MAX_BYTES&&raw.all{it.toInt() in 33..126});return raw.toString(Charsets.US_ASCII).split('|')}
    private fun query(f:List<String>):Query{
        require(f[5].matches(Regex("0|[1-9][0-9]{0,18}")))
        return Query(f[2],WearSportWire.Operation(f[3],f[4],f[5].toLong(),WearSportWire.Action.valueOf(f[6]),f[7],WearSportWire.Sport.valueOf(f[8])),f[9])
    }
    fun decodeQuery(raw:ByteArray):Query?=runCatching{val f=parse(raw);require(f.size==10&&f[0]=="WH1"&&f[1]=="Q");query(f)}.getOrNull()
    fun decodeReply(raw:ByteArray):Reply?=runCatching{val f=parse(raw);require(f.size==11&&f[0]=="WH1"&&f[1]=="R");Reply(query(f),WearSportWire.Result.valueOf(f[10]))}.getOrNull()
}
