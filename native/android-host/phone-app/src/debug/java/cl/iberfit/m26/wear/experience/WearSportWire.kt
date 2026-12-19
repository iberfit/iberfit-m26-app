package cl.iberfit.m26.wear.experience

import java.util.UUID

/** Separate DEBUG command lane. No account IDs, lease secrets, sensor values or
 * implicit authority on wire. Channel is a correlation ID bound out of band
 * to a fresh authorized phone/watch pair; not a bearer credential. */
object WearSportWire {
    const val REQUEST_PATH="/iberfit/sport-control/v1/request"
    const val REPLY_PATH="/iberfit/sport-control/v1/reply"
    const val MAX_BYTES=512
    enum class Mode { SUBMIT, INSPECT }
    enum class Action { START, PAUSE, RESUME, FINISH }
    enum class Sport { WALKING, RUNNING, CYCLING }
    enum class Result { APPLIED, REJECTED, UNKNOWN }
    internal fun uuid(s:String)=runCatching{UUID.fromString(s).toString()==s}.getOrDefault(false)
    internal fun peer(s:String)=s.isNotBlank()&&s.length<=200&&s.none(Char::isISOControl)
    data class Operation(val channel:String,val id:String,val revision:Long,val action:Action,val execution:String,val sport:Sport){
        init {require(uuid(channel)&&uuid(id)&&uuid(execution)&&setOf(channel,id,execution).size==3&&revision>=0&&revision<Long.MAX_VALUE)}
    }
    data class Request(val operation:Operation,val attempt:String,val mode:Mode){
        init {require(uuid(attempt)&&attempt !in setOf(operation.channel,operation.id,operation.execution))}
    }
    data class Reply(val request:Request,val result:Result)
    private fun fields(r:Request):List<String> = with(r.operation){listOf(channel,id,revision.toString(),action.name,execution,sport.name,r.attempt,r.mode.name)}
    fun encode(r:Request)=bytes(listOf("WX1","Q")+fields(r))
    fun encode(r:Reply)=bytes(listOf("WX1","R")+fields(r.request)+r.result.name)
    private fun bytes(fields:List<String>)=fields.joinToString("|").toByteArray(Charsets.US_ASCII).also{require(it.size<=MAX_BYTES)}
    private fun parse(raw:ByteArray):List<String>{
        require(raw.size in 1..MAX_BYTES&&raw.all{it.toInt() in 33..126})
        return raw.toString(Charsets.US_ASCII).split('|')
    }
    private fun request(f:List<String>):Request{
        require(f[4].matches(Regex("0|[1-9][0-9]{0,18}")))
        return Request(Operation(f[2],f[3],f[4].toLong(),Action.valueOf(f[5]),f[6],Sport.valueOf(f[7])),f[8],Mode.valueOf(f[9]))
    }
    fun decodeRequest(raw:ByteArray):Request?=runCatching{val f=parse(raw);require(f.size==10&&f[0]=="WX1"&&f[1]=="Q");request(f)}.getOrNull()
    fun decodeReply(raw:ByteArray):Reply?=runCatching{val f=parse(raw);require(f.size==11&&f[0]=="WX1"&&f[1]=="R");Reply(request(f),Result.valueOf(f[10]))}.getOrNull()
}
