package cl.iberfit.m26.wear.experience

import java.util.UUID

class WearWatchLink(private val clock:()->Long,private val chosen: () -> String?, private val eligible: () -> Boolean) {
        private data class Attempt(val peer:String,val nonce:String,val deadline:WearLinkDeadline,var channel:String?=null,var ready:Boolean=false,var confirmedSent:Boolean=false,var sequence:Long=0,var renewal:Renewal?=null)
        private data class Renewal(val nonce:String,val sequence:Long,val began:Long,var issued:Boolean=false)
        private var attempt: Attempt? = null
        private fun current(a: Attempt) = a.deadline.live() && linkSelected(a.peer,chosen) && runCatching(eligible).getOrDefault(false)
        private fun clean() { val a=attempt; if(a!=null&&!current(a))retire() }
        @Synchronized fun retire(){attempt=null}
        /** Explicit local gesture, not permission or account proof. */
        @Synchronized fun begin(peer: String): WearLinkOutbound? {
            clean();if(attempt!=null||!WearSportWire.peer(peer)||!linkSelected(peer,chosen))return null
            val a=Attempt(peer,UUID.randomUUID().toString(),WearLinkDeadline(clock));if(!current(a))return null
            attempt=a;return outgoing(a,WearLinkWire.Kind.HELLO)
        }
        @Synchronized fun binding(): WearSportWatchLane.Binding? {
            clean();val a=attempt?:return null
            return if(a.ready)WearSportWatchLane.Binding(requireNotNull(a.channel),a.peer) else null
        }
        /** Called by a bounded host heartbeat, never from a sporting command.
         * No implicit restart of an expired link. A lost ACK may be replaced by
         * a fresh challenge, not a retransmitted sporting operation. */
        @Synchronized fun renewIfDue(): WearLinkOutbound? {
            clean();val a=attempt?:return null
            if(!a.ready || (a.deadline.age()?:return null)<8_000L) return null
            val now=clock();val pending=a.renewal
            if(pending!=null && (now<pending.began || now-pending.began<3_000L))return null
            if(a.sequence>=Long.MAX_VALUE-2){retire();return null}
            val r=Renewal(UUID.randomUUID().toString(),++a.sequence,now);a.renewal=r
            return WearLinkOutbound(a.peer,WearLinkWire.REQUEST_PATH,WearLinkWire.Frame(WearLinkWire.Kind.RENEW,r.nonce,a.channel,r.sequence)){
                synchronized(this){clean();val valid=attempt===a && current(a) && a.ready && a.renewal===r && !r.issued
                    if(valid)r.issued=true;valid}
            }
        }
        @Synchronized fun receive(source: String,path: String,raw: ByteArray): WearLinkOutbound? {
            clean();val a=attempt?:return null
            if(path!=WearLinkWire.REPLY_PATH||source!=a.peer||!current(a))return null
            val f=WearLinkWire.decode(raw)?:return null
            if(f.kind==WearLinkWire.Kind.RENEWED){
                val r=a.renewal?:return null
                if(!a.ready||!r.issued||f.channel!=a.channel||f.nonce!=r.nonce||f.sequence!=r.sequence)return null
                if(!current(a)||!a.deadline.renew())return null
                a.renewal=null;return null
            }
            if(f.nonce!=a.nonce)return null
            return when(f.kind){
                WearLinkWire.Kind.OFFER->{if(a.channel!=null||a.ready)return null;a.channel=f.channel;outgoing(a,WearLinkWire.Kind.CONFIRM)}
                WearLinkWire.Kind.READY->{if(a.channel==null||a.channel!=f.channel||a.ready||!a.confirmedSent)return null;a.ready=true;null}
                else->null
            }
        }
        private fun outgoing(a: Attempt,kind:WearLinkWire.Kind)=WearLinkOutbound(a.peer,WearLinkWire.REQUEST_PATH,WearLinkWire.Frame(kind,a.nonce,a.channel)){
            synchronized(this){clean(); val ok=attempt===a&&current(a)&&!a.ready&&(if(kind==WearLinkWire.Kind.HELLO)a.channel==null else a.channel!=null);if(ok&&kind==WearLinkWire.Kind.CONFIRM)a.confirmedSent=true;ok}
        }
    }
