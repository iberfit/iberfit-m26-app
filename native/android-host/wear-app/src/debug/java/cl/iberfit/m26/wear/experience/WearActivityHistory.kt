package cl.iberfit.m26.wear.experience

import java.time.Instant
import java.time.ZoneId
import java.time.LocalDate

/** Read-only bounded projection of the existing native archive. No storage,
 * transport, sensor restart or remote ACK synthesis. Main-thread confined.
 * Host supplies pages from its current verified, owner-bound history lease. */
class WearActivityHistory(private val scope: Scope) {
    data class Scope(val projectRef:String,val ownerId:String,val clientId:String,val leaseId:String) {
        init { require(Regex("[a-z0-9]{20}").matches(projectRef)&&uuid(ownerId)&&uuid(clientId)&&leaseId.isNotBlank()&&leaseId.length<=200) }
    }
    enum class Sport(val maxSpeed:Double) { WALKING(4.0), RUNNING(12.0), CYCLING(35.0) }
    data class Pulse(val count:Int,val sum:Long,val min:Int,val max:Int,val bleCount:Int,val wearCount:Int) {
        init { require(count in 0..21601&&bleCount in 0..count&&wearCount in 0..(count-bleCount))
            require(if(count==0)sum==0L&&min==0&&max==0 else min in 25..240&&max in min..240&&
                if(count==1)min==max&&sum==min.toLong() else sum in (min.toLong()*(count-1)+max)..(max.toLong()*(count-1)+min)) }
    }
    data class Record(val sport:Sport,val startedAt:Long,val endedAt:Long?,val activeMs:Long,val meters:Double,val fixes:Int,val partial:Boolean,val pulse:Pulse) {
        init { require(startedAt in 1..MAX_DATE&&activeMs in 0..21600000L&&
            (endedAt==null||endedAt in (startedAt+activeMs)..MAX_DATE)&&meters.isFinite()&&meters>=0&&meters<=sport.maxSpeed*(activeMs/1000.0+30)&&
            fixes in 0..100000&&(meters==0.0||fixes>=2)) }
    }
    data class Entry(val activityId:String,val record:Record?) { init { require(uuid(activityId)) } }
    data class Page(val scope:Scope,val entries:List<Entry>,val next:String?)
    data class Ticket internal constructor(val generation:Long,val request:Long,val after:String?)
    enum class Coverage { UNLOADED, LOADING, PARTIAL, COMPLETE, ERROR, RETIRED }
    enum class Retained { MISSING_END, UNKNOWN_PULSE_SOURCE }
    enum class Sync { NOT_VERIFIED, OFFLINE, PENDING, RUNNING, ERROR, LAST_SWEEP_CONFIRMED }
    data class Activity(val id:String,val sport:Sport,val day:LocalDate?,val endedAt:Long?,val activeMs:Long,
        val distanceMeters:Double?,val distancePartial:Boolean,val meanBpm:Double?,val retained:Retained?)
    data class Frame(val coverage:Coverage,val activities:List<Activity>,val pendingRecords:Int,val canLoadMore:Boolean,val sync:Sync,val notice:String?)
    private var pages=0; private var generation=0L; private var serial=0L; private var pending:Ticket?=null
    private var cursor:String?=null; private var coverage=Coverage.UNLOADED; private var sync=Sync.NOT_VERIFIED
    private var notice:String?=null; private var rows=linkedMapOf<String,Record?>(); private var syncRevision=-1L
    fun retire(){ generation++;pending=null;rows.clear();cursor=null;coverage=Coverage.RETIRED;sync=Sync.NOT_VERIFIED;notice=null }
    /** New sweep. Partial results never described as a complete timeline. */
    fun refresh():Boolean { if(coverage==Coverage.RETIRED)return false;generation++;pages=0;pending=null;cursor=null;rows.clear();coverage=Coverage.UNLOADED;sync=Sync.NOT_VERIFIED;notice=null;return true }
    fun requestNext():Ticket? {
        if(pending!=null||coverage in setOf(Coverage.RETIRED,Coverage.COMPLETE)||rows.size>=MAX_ROWS||pages>=MAX_PAGES)return null
        return Ticket(generation,++serial,cursor).also{pending=it;coverage=Coverage.LOADING;notice=null}
    }
    fun fail(ticket:Ticket):Boolean { if(pending!==ticket)return false;pending=null;coverage=Coverage.ERROR;notice="No se pudo leer el historial. Reintentar.";return true }
    fun accept(ticket:Ticket,page:Page):Boolean {
        if(pending!==ticket||coverage==Coverage.RETIRED)return false
        if(page.scope!=scope){retire();return false}
        val entries=page.entries.toList(); val next=page.next
        fun invalid():Boolean {pending=null;coverage=Coverage.ERROR;notice="Historial incoherente. Actualiza desde el teléfono.";return false}
        if(entries.size>10||entries.map{it.activityId}.distinct().size!=entries.size||
            (next!=null&&(entries.isEmpty()||!CURSOR.matches(next)||(ticket.after!=null&&next<=ticket.after)))||
            (ticket.after!=null&&next!=null&&next.substringBeforeLast('-')!=ticket.after.substringBeforeLast('-')))return invalid()
        val merged=LinkedHashMap(rows)
        for(e in entries){
            if(merged.containsKey(e.activityId)){
                val old=merged[e.activityId]
                // Finalized records immutable; pending markers can resolve.
                if(old!=null&&old!=e.record)return invalid()
            }
            merged[e.activityId]=e.record
        }
        if(merged.size>MAX_ROWS){pending=null;coverage=Coverage.PARTIAL;notice="Vista limitada. Consulta el historial completo en el teléfono.";return false}
        rows=merged;cursor=next;pending=null;pages++
        coverage=if(next==null)Coverage.COMPLETE else Coverage.PARTIAL
        notice=if(next!=null&&(rows.size>=MAX_ROWS||pages>=MAX_PAGES))"Vista limitada. Consulta el historial completo en el teléfono." else null
        return true
    }
    /** Aggregate status only. Never interprets a transport ACK as readback.
     * Host maps LAST_SWEEP_CONFIRMED only from verified completed sweep. */
    fun currentGeneration():Long = generation
    fun syncStatus(expected:Scope,expectedGeneration:Long,revision:Long,state:Sync):Boolean {
        if(coverage==Coverage.RETIRED||expected!=scope||expectedGeneration!=generation||revision<0||revision<=syncRevision)return false
        syncRevision=revision;sync=state;return true
    }
    fun frame(zone:ZoneId=ZoneId.of("America/Santiago")):Frame {
        val activities=rows.mapNotNull{(id,r)->r?.let{
            val reason=when {it.endedAt==null->Retained.MISSING_END;it.pulse.count!=it.pulse.bleCount+it.pulse.wearCount->Retained.UNKNOWN_PULSE_SOURCE;else->null}
            Activity(id,it.sport,it.endedAt?.let{e->Instant.ofEpochMilli(e).atZone(zone).toLocalDate()},it.endedAt,it.activeMs,
                it.meters.takeIf{m->m>0},true,it.pulse.takeIf{p->p.count>0&&p.count==p.bleCount+p.wearCount}?.let{p->p.sum.toDouble()/p.count},reason)
        }}.sortedWith(compareByDescending<Activity>{it.endedAt?:Long.MIN_VALUE}.thenBy{it.id})
        return Frame(coverage,activities,rows.values.count{it==null},pending==null&&coverage !in setOf(Coverage.COMPLETE,Coverage.RETIRED)&&rows.size<MAX_ROWS&&pages<MAX_PAGES,sync,notice)
    }
    companion object {
        const val MAX_ROWS=100
        const val MAX_PAGES=10
        private const val MAX_DATE=8640000000000000L
        private val UUID=Regex("[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}")
        private val CURSOR=Regex("athletic-catalog-v1-[0-9a-f]{64}-[0-9a-f]{64}")
        private fun uuid(s:String)=UUID.matches(s)
    }
}
