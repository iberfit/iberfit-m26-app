import Foundation

/// Process-local workout permission lifecycle, independent of QA one-shot reads.
/// Binding is a random opaque authenticated web-session handle, never a JWT,
/// user identifier, device identifier or proof of an OS read grant.
public struct IBERFITAppleForegroundWorkoutLease: Sendable {
    public struct Ticket: Equatable, Sendable {
        fileprivate let binding: UUID
        fileprivate let generation: UInt64
    }

    private var binding: UUID?
    private var generation: UInt64 = 0
    private var foreground = false
    private var approved = false
    private var approvalPending: Ticket?
    private var reading: Ticket?
    private var lastReadAt: TimeInterval?

    public init() {}

    // Re-entering with a different authenticated session must never inherit
    // the previous account's permission, even on the same phone.
    public mutating func resume(binding next: UUID) {
        if binding != next {
            invalidate()
            binding = next
        }
        foreground = true
    }

    public mutating func suspend() {
        generation &+= 1
        foreground = false
        approvalPending = nil
        reading = nil
        lastReadAt = nil
    }

    public mutating func invalidate() {
        suspend()
        binding = nil
        approved = false
    }

    // Only a trusted native host that has retrieved an exact prior local
    // approval from its device-only store may restore it. Never a JS command.
    public mutating func restorePriorApproval(binding expected: UUID) -> Bool {
        guard foreground, binding == expected, approvalPending == nil, reading == nil else { return false }
        approved = true
        return true
    }

    // Only a deliberate native user action may call this operation.
    public mutating func beginApproval(binding expected: UUID) -> Ticket? {
        guard foreground, binding == expected, approvalPending == nil, reading == nil else { return nil }
        generation &+= 1
        approved = false
        lastReadAt = nil
        let ticket = Ticket(binding: expected, generation: generation)
        approvalPending = ticket
        return ticket
    }

    @discardableResult
    public mutating func completeApproval(_ ticket: Ticket, accepted: Bool) -> Bool {
        guard foreground, binding == ticket.binding, generation == ticket.generation,
              approvalPending == ticket else { return false }
        approvalPending = nil
        approved = accepted
        return accepted
    }

    // No timers or background delivery. Bound repeated reads within one
    // activation without preventing a retry after returning to foreground.
    public mutating func beginRead(binding expected: UUID, uptime: TimeInterval) -> Ticket? {
        guard foreground, binding == expected, approved, approvalPending == nil, reading == nil,
              uptime.isFinite, uptime >= 0 else { return nil }
        if let previous = lastReadAt, uptime - previous < 15 { return nil }
        generation &+= 1
        let ticket = Ticket(binding: expected, generation: generation)
        reading = ticket
        lastReadAt = uptime
        return ticket
    }

    // Exactly one current result may be delivered. A stale completion may
    // not consume, clear or otherwise affect a replacement session's read.
    public mutating func finishRead(_ ticket: Ticket) -> Bool {
        guard foreground, binding == ticket.binding, generation == ticket.generation,
              approved, reading == ticket else { return false }
        reading = nil
        return true
    }
}
