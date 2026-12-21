package cl.iberfit.m26.wear.experience

/** Domain-separated recovery for a REQUESTED slot only. A bound grant or
 * interrupted journal can NEVER be closed through this protocol. */
internal object WearUnstartedRecovery {
    fun requestMessage(r:WearExclusiveCapture.Request) =
        (listOf("IBERFIT_CAPTURE_REQUEST_V1")+r.fields()).joinToString("|")
    fun parseRequest(message:String):WearExclusiveCapture.Request {
        require(message.length in 1..768&&message.all{it.code in 33..126})
        val f=message.split('|');require(f.size==10&&f[0]=="IBERFIT_CAPTURE_REQUEST_V1")
        return WearExclusiveCapture.Request(WearPhoneCommandGate.Scope(f[2],f[3],f[1]),f[4],f[5],
            WearExclusiveCapture.Side.valueOf(f[6]),f[7],WearPhoneCommandGate.Sport.valueOf(f[8]),f[9])
            .also{require(it.side==WearExclusiveCapture.Side.WATCH&&requestMessage(it)==message)}
    }
    fun terminal(r:WearExclusiveCapture.Request)="IBERFIT_WATCH_UNSTARTED_V1|${WearAutonomousTransfer.digest(requestMessage(r))}|CANCEL_LATCHED_NO_BIND"
    fun receipt(r:WearExclusiveCapture.Request)="IBERFIT_CAPTURE_CANCEL_V1|${WearAutonomousTransfer.digest(requestMessage(r))}|TOMBSTONE_COMMITTED"
    data class Proof(val request:WearExclusiveCapture.Request,val signed:WearAutonomousTransfer.Signed) {
        fun verify(v:WearAutonomousTransfer.Verifier){require(request.side==WearExclusiveCapture.Side.WATCH);v.verify(signed,terminal(request))}
    }
    class Receipt private constructor(val request:WearExclusiveCapture.Request) {
        companion object {
            fun verify(r:WearExclusiveCapture.Request,s:WearAutonomousTransfer.Signed,v:WearAutonomousTransfer.Verifier):Receipt {
                require(r.side==WearExclusiveCapture.Side.WATCH);v.verify(s,WearUnstartedRecovery.receipt(r));return Receipt(r)
            }
        }
    }
}
