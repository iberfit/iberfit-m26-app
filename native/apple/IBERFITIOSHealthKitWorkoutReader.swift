import Foundation

// Platform-neutral validation. IDs remain local to the native QA preview;
// neither workout UUIDs nor raw samples are sent to the web or server.
public struct IBERFITLocalWorkout: Sendable, Identifiable {
    public let id: UUID
    public let sport: String
    public let start: Date
    public let end: Date
    public let activeSeconds: Double
    public let distanceMeters: Double?
    public let averageHeartRate: Double?

    public init?(id: UUID, sport: String, start: Date, end: Date,
                 activeSeconds: Double, distanceMeters: Double?, averageHeartRate: Double? = nil, from: Date, until: Date) {
        let elapsed = end.timeIntervalSince(start)
        guard ["running","cycling","walking","strength","hiit","swimming","other"].contains(sport),
              start >= from, end <= until, elapsed.isFinite, elapsed > 0,
              elapsed <= 86_400, activeSeconds.isFinite, activeSeconds > 0,
              activeSeconds <= elapsed + 1 else { return nil }
        self.id = id
        self.sport = sport
        self.start = start
        self.end = end
        self.activeSeconds = activeSeconds
        self.averageHeartRate = averageHeartRate.flatMap {
            $0.isFinite && $0 >= 25 && $0 <= 240 ? $0 : nil
        }
        self.distanceMeters = distanceMeters.flatMap {
            $0.isFinite && $0 >= 0 && $0 <= 500_000 ? $0 : nil
        }
    }
}

public struct IBERFITLocalWorkoutPreview: Sendable {
    public let workouts: [IBERFITLocalWorkout]
    public let mayHaveMore: Bool
    public init(workouts: [IBERFITLocalWorkout], returnedCount: Int) {
        var ids = Set<UUID>()
        self.workouts = Array(workouts.sorted {
            $0.start == $1.start ? $0.id.uuidString < $1.id.uuidString : $0.start > $1.start
        }.filter { ids.insert($0.id).inserted }.prefix(60))
        self.mayHaveMore = returnedCount > 60
    }
}

// Separate candidate projection for V54. It is NOT used by the one-shot
// preview, does not send data, does not assert source identity, and contains
// no biometric data or raw HealthKit identifier. Persist only after a
// certified account-scoped consent and native import channel exist.
#if canImport(CryptoKit)
import CryptoKit

public struct IBERFITAppleWorkoutImportRow: Encodable, Sendable {
    public let observationKey: String
    public let sport: String
    public let startedAt: String
    public let endedAt: String
    public let activeSeconds: Double
    public let distanceMeters: Double?

    // Domain-separated stable pseudonym; not an anonymous identifier or
    // a cryptographic attestation of the device. No device-specific salt:
    // a retry or another phone reading the same HK UUID must not duplicate it.
    public init?(workout: IBERFITLocalWorkout) {
        let material = "iberfit:apple-health:exercise:v54:" + workout.id.uuidString.lowercased()
        self.observationKey = SHA256.hash(data: Data(material.utf8)).map {
            String(format: "%02x", Int($0))
        }.joined()
        let iso = ISO8601DateFormatter()
        iso.timeZone = TimeZone(secondsFromGMT: 0)
        iso.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        let start = iso.string(from: workout.start)
        let end = iso.string(from: workout.end)
        guard let parsedStart = iso.date(from: start), let parsedEnd = iso.date(from: end),
              parsedEnd > parsedStart,
              parsedEnd.timeIntervalSince(parsedStart) <= 86_400,
              workout.activeSeconds <= parsedEnd.timeIntervalSince(parsedStart) + 1 else { return nil }
        self.sport = workout.sport
        self.startedAt = start
        self.endedAt = end
        self.activeSeconds = workout.activeSeconds
        self.distanceMeters = workout.distanceMeters
    }

    private enum CodingKeys: String, CodingKey {
        case observationKey, sport, startedAt, endedAt, activeSeconds, distanceMeters
    }
    public func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(observationKey, forKey: .observationKey)
        try c.encode(sport, forKey: .sport)
        try c.encode(startedAt, forKey: .startedAt)
        try c.encode(endedAt, forKey: .endedAt)
        try c.encode(activeSeconds, forKey: .activeSeconds)
        // V54 requires an explicit null instead of omitting the unknown field.
        if let distanceMeters { try c.encode(distanceMeters, forKey: .distanceMeters) }
        else { try c.encodeNil(forKey: .distanceMeters) }
    }
}

// V54 candidate paging over a complete, bounded native snapshot. Not mounted
// by the DEBUG preview or production. The caller must own the native
// foreground/consent lease and invalidate on navigation or account change.
// Keep only projected rows, never raw HealthKit UUIDs, tokens or account IDs.
public struct IBERFITAppleWorkoutCandidatePage: Encodable, Sendable {
    public let days: Int
    public let cursor: UUID?
    public let nextCursor: UUID?
    public let acquiredAt: String
    public let records: [IBERFITAppleWorkoutImportRow]

    private enum CodingKeys: String, CodingKey {
        case schema, provider, days, cursor, nextCursor, acquiredAt, records, readPermissionStatus, persisted
    }
    public func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode("iberfit.connected360.v54.apple.page.v1", forKey: .schema)
        try c.encode("apple_health", forKey: .provider)
        try c.encode(days, forKey: .days)
        if let cursor { try c.encode(cursor.uuidString.lowercased(), forKey: .cursor) }
        else { try c.encodeNil(forKey: .cursor) }
        if let nextCursor { try c.encode(nextCursor.uuidString.lowercased(), forKey: .nextCursor) }
        else { try c.encodeNil(forKey: .nextCursor) }
        try c.encode(acquiredAt, forKey: .acquiredAt)
        try c.encode(records, forKey: .records)
        try c.encode("not_disclosed", forKey: .readPermissionStatus)
        try c.encode(false, forKey: .persisted)
    }
}

public struct IBERFITAppleWorkoutCandidatePager: Sendable {
    public static let maximumRows = 1200
    public static let pageSize = 20
    public static let leaseSeconds: TimeInterval = 120
    private let days: Int
    private let acquiredAt: String
    private let openedAt: TimeInterval
    private var rows: [IBERFITAppleWorkoutImportRow]
    private var handles: [UUID]
    private var valid = true

    // A truncated or filtered source result is not a complete snapshot.
    // Do not silently publish a terminal page for an incomplete acquisition.
    public init?(workouts: [IBERFITLocalWorkout], returnedCount: Int, days: Int,
                 acquiredAt: Date, uptime: TimeInterval = ProcessInfo.processInfo.systemUptime) {
        guard [7, 30].contains(days), returnedCount == workouts.count,
              returnedCount <= Self.maximumRows, uptime.isFinite, uptime >= 0,
              acquiredAt.timeIntervalSince1970.isFinite else { return nil }
        let from = acquiredAt.addingTimeInterval(-Double(days) * 86_400)
        guard workouts.allSatisfy({ $0.start >= from && $0.end <= acquiredAt }),
              Set(workouts.map(\.id)).count == workouts.count else { return nil }
        let ordered = workouts.sorted {
            $0.start == $1.start ? $0.id.uuidString < $1.id.uuidString : $0.start > $1.start
        }
        let projected = ordered.compactMap { IBERFITAppleWorkoutImportRow(workout: $0) }
        guard projected.count == returnedCount else { return nil }
        let formatter = ISO8601DateFormatter()
        formatter.timeZone = TimeZone(secondsFromGMT: 0)
        formatter.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        self.days = days
        self.acquiredAt = formatter.string(from: acquiredAt)
        self.openedAt = uptime
        self.rows = projected
        let continuationCount = max(0, (projected.count - 1) / Self.pageSize)
        self.handles = (0..<continuationCount).map { _ in UUID() }
    }

    // A retry of the same opaque handle returns the same page; the JS
    // coordinator advances only after a full server ACK. No new OS reads
    // or additional approval occur during continuation. Expiry erases rows.
    public mutating func page(days requestedDays: Int, cursor: UUID?,
                              uptime: TimeInterval = ProcessInfo.processInfo.systemUptime) -> IBERFITAppleWorkoutCandidatePage? {
        let age = uptime - openedAt
        guard valid, age.isFinite, age >= 0, age <= Self.leaseSeconds else {
            invalidate()
            return nil
        }
        guard requestedDays == days else { return nil }
        let pageIndex: Int
        if let cursor {
            guard let offset = handles.firstIndex(of: cursor) else { return nil }
            pageIndex = offset + 1
        } else { pageIndex = 0 }
        let start = pageIndex * Self.pageSize
        let end = min(start + Self.pageSize, rows.count)
        guard start <= end else { return nil }
        return IBERFITAppleWorkoutCandidatePage(days: days, cursor: cursor,
            nextCursor: pageIndex < handles.count ? handles[pageIndex] : nil,
            acquiredAt: acquiredAt, records: Array(rows[start..<end]))
    }

    public mutating func invalidate() {
        valid = false
        rows.removeAll(keepingCapacity: false)
        handles.removeAll(keepingCapacity: false)
    }
}
#endif

#if canImport(HealthKit) && os(iOS)
import HealthKit

/// Read-only, one-shot local QA; not a production or background bridge.
public final class IBERFITIOSHealthKitWorkoutReader: @unchecked Sendable {
    public init() {}
    public enum ReaderError: Error {
        case unavailable, approvalRequired, invalidWindow, invalidated, timedOut, noResult, incompleteSnapshot
    }
    private let store = HKHealthStore()
    private let lock = NSLock()
    private var generation: UInt64 = 0
    private var approvedAt: TimeInterval?
    private var heartRateApproved = false
    private var candidateApproved = false
    private var foregroundLease = IBERFITAppleForegroundWorkoutLease()
    private func begin() -> UInt64 {
        lock.lock(); defer { lock.unlock() }
        generation &+= 1
        foregroundLease.invalidate()
        approvedAt = nil
        heartRateApproved = false
        candidateApproved = false
        return generation
    }
    private func current(_ lease: UInt64) -> Bool {
        lock.lock(); defer { lock.unlock() }
        return generation == lease
    }
    private func approve(_ lease: UInt64, includeHeartRate: Bool, candidate: Bool) -> Bool {
        lock.lock(); defer { lock.unlock() }
        guard generation == lease else { return false }
        approvedAt = ProcessInfo.processInfo.systemUptime
        heartRateApproved = includeHeartRate
        candidateApproved = candidate
        return true
    }
    private func consume(candidate: Bool) -> (generation: UInt64, includeHeartRate: Bool)? {
        lock.lock(); defer { lock.unlock() }
        guard let at = approvedAt, candidateApproved == candidate else { return nil }
        approvedAt = nil
        let age = ProcessInfo.processInfo.systemUptime - at
        let includeHeartRate = heartRateApproved
        heartRateApproved = false
        candidateApproved = false
        guard age >= 0 && age <= 120 else { return nil }
        return (generation, includeHeartRate)
    }
    private func retire(_ lease: UInt64) -> Bool {
        lock.lock(); defer { lock.unlock() }
        guard generation == lease else { return false }
        generation &+= 1
        approvedAt = nil
        heartRateApproved = false
        candidateApproved = false
        return true
    }
    public func invalidate() { _ = begin() }

    public func requestExplicitWorkoutAccess(includeHeartRate: Bool = false, completion: @escaping @Sendable (Result<Void, Error>) -> Void) {
        requestWorkoutAccess(includeHeartRate: includeHeartRate, candidate: false, completion: completion)
    }

    // Independent native approval for the candidate acquisition. Preview
    // approval can never authorize this purpose, even with OS permission.
    public func requestExplicitCandidateWorkoutAccess(completion: @escaping @Sendable (Result<Void, Error>) -> Void) {
        requestWorkoutAccess(includeHeartRate: false, candidate: true, completion: completion)
    }

    private func requestWorkoutAccess(includeHeartRate: Bool, candidate: Bool,
                                      completion: @escaping @Sendable (Result<Void, Error>) -> Void) {
        let lease = begin()
        guard HKHealthStore.isHealthDataAvailable() else {
            completion(.failure(ReaderError.unavailable)); return
        }
        // Successful callback is not proof of granted read permission.
        var types: Set<HKObjectType> = [HKObjectType.workoutType()]
        if includeHeartRate, let heartRate = HKObjectType.quantityType(forIdentifier: .heartRate) {
            types.insert(heartRate)
        }
        store.requestAuthorization(toShare: Set<HKSampleType>(), read: types) { [weak self] success, error in
            guard let self, self.current(lease) else {
                completion(.failure(ReaderError.invalidated)); return
            }
            if let error { completion(.failure(error)); return }
            guard success else { completion(.failure(ReaderError.unavailable)); return }
            completion(self.approve(lease, includeHeartRate: includeHeartRate, candidate: candidate) ? .success(()) : .failure(ReaderError.invalidated))
        }
    }

    public func readOnce(days: Int = 30, now: Date = Date(),
                         completion: @escaping @Sendable (Result<IBERFITLocalWorkoutPreview, Error>) -> Void) {
        guard (1...30).contains(days), now.timeIntervalSince1970.isFinite else {
            completion(.failure(ReaderError.invalidWindow)); return
        }
        guard let approval = consume(candidate: false) else { completion(.failure(ReaderError.approvalRequired)); return }
        queryWorkouts(days: days, now: now, limit: 61, approval: approval,
            project: { rows, count in
                .success(IBERFITLocalWorkoutPreview(workouts: rows, returnedCount: count))
            }, completion: completion)
    }

    #if canImport(CryptoKit)
    // Candidate only. No WebKit handler, user IDs, server calls or implicit
    // authorization. The future host owns and invalidates the returned pager.
    // Request one extra HKWorkout to detect a truncated acquisition exactly.
    public func readCandidateOnce(days: Int, now: Date = Date(),
                                  completion: @escaping @Sendable (Result<IBERFITAppleWorkoutCandidatePager, Error>) -> Void) {
        guard [7, 30].contains(days), now.timeIntervalSince1970.isFinite else {
            completion(.failure(ReaderError.invalidWindow)); return
        }
        guard let approval = consume(candidate: true), !approval.includeHeartRate else {
            completion(.failure(ReaderError.approvalRequired)); return
        }
        queryWorkouts(days: days, now: now, limit: IBERFITAppleWorkoutCandidatePager.maximumRows + 1,
            approval: approval, project: { rows, count in
                guard let pager = IBERFITAppleWorkoutCandidatePager(workouts: rows, returnedCount: count,
                    days: days, acquiredAt: now) else {
                    return .failure(ReaderError.incompleteSnapshot)
                }
                return .success(pager)
            }, completion: completion)
    }
    #endif

    // Separate foreground acquisition candidate. Not installed in either QA
    // WebView or production. The future authenticated host must pass its
    // opaque session binding, suspend on background and invalidate on logout.
    // These methods never store health data, dispatch network calls, request
    // background delivery or authorize an account on the server.
    public func resumeForegroundCandidate(binding: UUID) {
        lock.lock(); defer { lock.unlock() }
        foregroundLease.resume(binding: binding)
    }

    public func restoreForegroundCandidateApproval(binding: UUID) -> Bool {
        lock.lock(); defer { lock.unlock() }
        return foregroundLease.restorePriorApproval(binding: binding)
    }

    public func suspendForegroundCandidate() {
        lock.lock(); defer { lock.unlock() }
        generation &+= 1
        foregroundLease.suspend()
        approvedAt = nil
        heartRateApproved = false
        candidateApproved = false
    }

    public func requestExplicitForegroundWorkoutAccess(binding: UUID,
        completion: @escaping @Sendable (Result<Void, Error>) -> Void) {
        lock.lock()
        let ticket = foregroundLease.beginApproval(binding: binding)
        lock.unlock()
        guard let ticket else { completion(.failure(ReaderError.approvalRequired)); return }
        guard HKHealthStore.isHealthDataAvailable() else {
            _ = completeForegroundApproval(ticket, accepted: false)
            completion(.failure(ReaderError.unavailable)); return
        }
        store.requestAuthorization(toShare: Set<HKSampleType>(), read: [HKObjectType.workoutType()]) { [weak self] success, error in
            guard let self else { completion(.failure(ReaderError.invalidated)); return }
            let accepted = error == nil && success
            guard self.completeForegroundApproval(ticket, accepted: accepted) else {
                completion(.failure(error ?? ReaderError.approvalRequired)); return
            }
            // HealthKit hides read permission status; success is local intent
            // plus a completed authorization request, not evidence of access.
            completion(.success(()))
        }
    }

    private func completeForegroundApproval(_ ticket: IBERFITAppleForegroundWorkoutLease.Ticket, accepted: Bool) -> Bool {
        lock.lock(); defer { lock.unlock() }
        return foregroundLease.completeApproval(ticket, accepted: accepted)
    }

    private func beginForegroundRead(binding: UUID) -> (IBERFITAppleForegroundWorkoutLease.Ticket, UInt64)? {
        lock.lock(); defer { lock.unlock() }
        guard let ticket = foregroundLease.beginRead(binding: binding, uptime: ProcessInfo.processInfo.systemUptime) else { return nil }
        generation &+= 1
        approvedAt = nil
        heartRateApproved = false
        candidateApproved = false
        return (ticket, generation)
    }

    private func finishForegroundRead(_ ticket: IBERFITAppleForegroundWorkoutLease.Ticket) -> Bool {
        lock.lock(); defer { lock.unlock() }
        return foregroundLease.finishRead(ticket)
    }

    #if canImport(CryptoKit)
    public func readForegroundCandidate(binding: UUID, days: Int, now: Date = Date(),
        completion: @escaping @Sendable (Result<IBERFITAppleWorkoutCandidatePager, Error>) -> Void) {
        guard [7, 30].contains(days), now.timeIntervalSince1970.isFinite else {
            completion(.failure(ReaderError.invalidWindow)); return
        }
        guard let (ticket, queryGeneration) = beginForegroundRead(binding: binding) else {
            completion(.failure(ReaderError.approvalRequired)); return
        }
        queryWorkouts(days: days, now: now, limit: IBERFITAppleWorkoutCandidatePager.maximumRows + 1,
            approval: (queryGeneration, false), project: { rows, count -> Result<IBERFITAppleWorkoutCandidatePager, Error> in
                guard let pager = IBERFITAppleWorkoutCandidatePager(workouts: rows, returnedCount: count,
                    days: days, acquiredAt: now) else { return .failure(ReaderError.incompleteSnapshot) }
                return .success(pager)
            }, completion: { [weak self] result in
                guard let self, self.finishForegroundRead(ticket) else {
                    completion(.failure(ReaderError.invalidated)); return
                }
                completion(result)
            })
    }
    #endif

    private func queryWorkouts<Value: Sendable>(days: Int, now: Date, limit: Int,
                approval: (generation: UInt64, includeHeartRate: Bool),
                project: @escaping @Sendable ([IBERFITLocalWorkout], Int) -> Result<Value, Error>,
                completion: @escaping @Sendable (Result<Value, Error>) -> Void) {
        let lease = approval.generation
        let includeHeartRate = approval.includeHeartRate
        let from = now.addingTimeInterval(-Double(days)*86_400)
        let predicate = HKQuery.predicateForSamples(withStart: from, end: now,
                                                    options: [.strictStartDate,.strictEndDate])
        let reply = IBERFITHealthKitSingleReply<Value>(completion)
        let query = HKSampleQuery(sampleType: HKObjectType.workoutType(),
            predicate: predicate, limit: limit,
            sortDescriptors: [NSSortDescriptor(key: HKSampleSortIdentifierStartDate, ascending: false)]) {
                [weak self] _, samples, error in
                guard let self, self.current(lease) else {
                    reply.finish(.failure(ReaderError.invalidated)); return
                }
                let result: Result<Value, Error>
                if let error {
                    result = .failure(error)
                } else if let workouts = samples as? [HKWorkout] {
                    let rows = workouts.compactMap { workout -> IBERFITLocalWorkout? in
                        let (sport, distanceType) = Self.sportAndDistance(workout.workoutActivityType)
                        let distance = distanceType.flatMap { HKObjectType.quantityType(forIdentifier: $0) }
                            .flatMap { workout.statistics(for: $0)?.sumQuantity()?.doubleValue(for: .meter()) }
                        // Associated workout statistic only, and never for
                        // the separate candidate acquisition purpose.
                        let averageHeartRate = includeHeartRate
                            ? HKObjectType.quantityType(forIdentifier: .heartRate).flatMap {
                                workout.statistics(for: $0)?.averageQuantity()?.doubleValue(for: HKUnit.count().unitDivided(by: .minute()))
                            } : nil
                        return IBERFITLocalWorkout(id: workout.uuid, sport: sport,
                            start: workout.startDate, end: workout.endDate, activeSeconds: workout.duration,
                            distanceMeters: distance, averageHeartRate: averageHeartRate, from: from, until: now)
                    }
                    result = project(rows, workouts.count)
                } else {
                    result = .failure(ReaderError.noResult)
                }
                // Retire only after projection, so timeout/invalidation
                // during mapping cannot deliver the stale snapshot.
                guard self.retire(lease) else {
                    reply.finish(.failure(ReaderError.invalidated)); return
                }
                reply.finish(result)
            }
        DispatchQueue.global(qos: .utility).asyncAfter(deadline: .now() + 18) { [weak self] in
            guard let self, self.retire(lease) else { return }
            reply.finish(.failure(ReaderError.timedOut))
        }
        store.execute(query)
    }

    private static func sportAndDistance(_ type: HKWorkoutActivityType) -> (String, HKQuantityTypeIdentifier?) {
        switch type {
        case .running: return ("running", .distanceWalkingRunning)
        case .walking: return ("walking", .distanceWalkingRunning)
        case .cycling: return ("cycling", .distanceCycling)
        case .swimming: return ("swimming", .distanceSwimming)
        case .traditionalStrengthTraining, .functionalStrengthTraining: return ("strength", nil)
        case .highIntensityIntervalTraining: return ("hiit", nil)
        default: return ("other", nil)
        }
    }
}
#endif
