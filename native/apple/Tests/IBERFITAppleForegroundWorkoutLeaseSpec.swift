import Foundation

@main
struct IBERFITAppleForegroundWorkoutLeaseSpec {
    static func main() {
        let a = UUID(), b = UUID()
        var lease = IBERFITAppleForegroundWorkoutLease()
        precondition(lease.beginRead(binding: a, uptime: 1) == nil)
        lease.resume(binding: a)
        precondition(lease.beginRead(binding: a, uptime: 1) == nil)
        let denied = lease.beginApproval(binding: a)!
        precondition(!lease.completeApproval(denied, accepted: false))
        precondition(lease.beginRead(binding: a, uptime: 2) == nil)
        let approved = lease.beginApproval(binding: a)!
        precondition(lease.completeApproval(approved, accepted: true))
        precondition(!lease.completeApproval(approved, accepted: true))
        let first = lease.beginRead(binding: a, uptime: 10)!
        precondition(lease.beginRead(binding: a, uptime: 30) == nil)
        precondition(lease.finishRead(first))
        precondition(!lease.finishRead(first))
        precondition(lease.beginRead(binding: a, uptime: 24) == nil)
        let pending = lease.beginRead(binding: a, uptime: 25)!
        lease.suspend()
        precondition(!lease.finishRead(pending))
        precondition(lease.beginRead(binding: a, uptime: 40) == nil)
        lease.resume(binding: a)
        let resumed = lease.beginRead(binding: a, uptime: 41)!
        precondition(!lease.finishRead(pending))
        precondition(lease.finishRead(resumed))
        lease.resume(binding: b)
        precondition(lease.beginRead(binding: a, uptime: 60) == nil)
        precondition(lease.beginRead(binding: b, uptime: 60) == nil)
        let staleApproval = lease.beginApproval(binding: b)!
        lease.suspend()
        lease.resume(binding: b)
        precondition(!lease.completeApproval(staleApproval, accepted: true))
        precondition(lease.beginRead(binding: b, uptime: 61) == nil)
        let newApproval = lease.beginApproval(binding: b)!
        precondition(lease.completeApproval(newApproval, accepted: true))
        let other = lease.beginRead(binding: b, uptime: 62)!
        lease.invalidate()
        lease.resume(binding: b)
        precondition(!lease.finishRead(other))
        precondition(lease.beginRead(binding: b, uptime: 80) == nil)
        var fresh = IBERFITAppleForegroundWorkoutLease()
        fresh.resume(binding: b)
        precondition(fresh.beginRead(binding: b, uptime: 90) == nil)
        precondition(!fresh.restorePriorApproval(binding: a))
        precondition(fresh.restorePriorApproval(binding: b))
        let restored = fresh.beginRead(binding: b, uptime: 91)!
        fresh.invalidate()
        precondition(!fresh.finishRead(restored))
        fresh.resume(binding: a)
        precondition(fresh.beginRead(binding: a, uptime: 100) == nil)
        print("CONNECTED360_APPLE_FOREGROUND_WORKOUT_LEASE_SUCCESS")
    }
}
