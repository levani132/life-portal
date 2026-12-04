import Capacitor
import HealthKit
import Security

/// LP-132: Apple Health, read directly (no Shortcut). The web app asks for access once
/// (`requestAuthorization`, the system's sheet), then reads what it needs and sends it to the
/// server itself (`lib/native-health.ts`):
///
/// - `readActivity`: steps and active energy as hourly totals (`HKStatisticsCollectionQuery`,
///   which merges iPhone and Watch without counting anything twice), one row per hour.
/// - `readWeights`: body-mass samples, newest last, in grams.
///
/// Health data never leaves the phone except to our own server, for the person's own targets and
/// coach. Needs the HealthKit capability on the app target (Xcode, Signing & Capabilities); without
/// it every call answers `unavailable` and the web hides the feature.
@objc(LpHealthPlugin)
public class LpHealthPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "LpHealthPlugin"
    public let jsName = "LpHealth"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "isAvailable", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "requestAuthorization", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "readActivity", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "readWeights", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "readWorkouts", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "requestWriteAuthorization", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "writeStatus", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "writeWorkouts", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "writeWeights", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "writeMeals", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setBackgroundUpload", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "clearBackgroundUpload", returnType: CAPPluginReturnPromise),
    ]

    private let store = HKHealthStore()

    private var readTypes: Set<HKObjectType> {
        var types = Set<HKObjectType>()
        if let steps = HKObjectType.quantityType(forIdentifier: .stepCount) { types.insert(steps) }
        if let energy = HKObjectType.quantityType(forIdentifier: .activeEnergyBurned) { types.insert(energy) }
        if let mass = HKObjectType.quantityType(forIdentifier: .bodyMass) { types.insert(mass) }
        types.insert(HKObjectType.workoutType())
        return types
    }

    @objc func isAvailable(_ call: CAPPluginCall) {
        call.resolve(["available": HKHealthStore.isHealthDataAvailable()])
    }

    /// Shows the system sheet the first time; after that it answers at once. iOS never says which
    /// types were allowed for reading (privacy), so "granted" only means the sheet was answered.
    @objc func requestAuthorization(_ call: CAPPluginCall) {
        guard HKHealthStore.isHealthDataAvailable() else {
            call.reject("Health is not available on this device.", "unavailable")
            return
        }
        store.requestAuthorization(toShare: nil, read: readTypes) { success, error in
            if let error = error {
                call.reject(error.localizedDescription, "unavailable")
                return
            }
            call.resolve(["granted": success])
        }
    }

    /// Hourly totals since `since` (ISO 8601), for steps and active energy.
    @objc func readActivity(_ call: CAPPluginCall) {
        guard let since = LpHealthPlugin.date(call.getString("since")) else {
            call.reject("A valid `since` is required.")
            return
        }
        let kinds: [(String, HKQuantityTypeIdentifier, HKUnit)] = [
            ("steps", .stepCount, .count()),
            ("activeEnergy", .activeEnergyBurned, .kilocalorie()),
        ]
        let group = DispatchGroup()
        let lock = NSLock()
        var rows: [[String: Any]] = []
        var failure: Error?
        for (name, identifier, unit) in kinds {
            guard let type = HKQuantityType.quantityType(forIdentifier: identifier) else { continue }
            group.enter()
            let calendar = Calendar.current
            let anchor = calendar.date(bySettingHour: 0, minute: 0, second: 0, of: since) ?? since
            let query = HKStatisticsCollectionQuery(
                quantityType: type,
                quantitySamplePredicate: HKQuery.predicateForSamples(withStart: since, end: Date(), options: []),
                options: .cumulativeSum,
                anchorDate: anchor,
                intervalComponents: DateComponents(hour: 1)
            )
            query.initialResultsHandler = { _, results, error in
                defer { group.leave() }
                if let error = error {
                    lock.lock(); failure = error; lock.unlock()
                    return
                }
                var found: [[String: Any]] = []
                results?.enumerateStatistics(from: since, to: Date()) { statistics, _ in
                    guard let sum = statistics.sumQuantity() else { return }
                    let value = sum.doubleValue(for: unit)
                    if value <= 0 { return }
                    found.append([
                        "type": name,
                        "start": LpHealthPlugin.iso(statistics.startDate),
                        "end": LpHealthPlugin.iso(statistics.endDate),
                        "value": value,
                    ])
                }
                lock.lock(); rows.append(contentsOf: found); lock.unlock()
            }
            store.execute(query)
        }
        group.notify(queue: .main) {
            if let failure = failure, rows.isEmpty {
                call.reject(failure.localizedDescription)
                return
            }
            call.resolve(["hours": rows])
        }
    }

    /// Body-mass samples since `since`, oldest first, as `{id, at, grams}`.
    @objc func readWeights(_ call: CAPPluginCall) {
        guard let since = LpHealthPlugin.date(call.getString("since")),
              let type = HKQuantityType.quantityType(forIdentifier: .bodyMass) else {
            call.reject("A valid `since` is required.")
            return
        }
        let query = HKSampleQuery(
            sampleType: type,
            predicate: HKQuery.predicateForSamples(withStart: since, end: Date(), options: []),
            limit: 500,
            sortDescriptors: [NSSortDescriptor(key: HKSampleSortIdentifierStartDate, ascending: true)]
        ) { _, samples, error in
            if let error = error {
                call.reject(error.localizedDescription)
                return
            }
            // Never our own writes back (a weigh-in typed in LifePortal and saved to Health).
            let others = (samples as? [HKQuantitySample] ?? []).filter { $0.sourceRevision.source.bundleIdentifier != Bundle.main.bundleIdentifier }
            let rows: [[String: Any]] = others.map { sample in
                [
                    "id": sample.uuid.uuidString,
                    "at": LpHealthPlugin.iso(sample.startDate),
                    "grams": sample.quantity.doubleValue(for: .gram()),
                    "source": sample.sourceRevision.source.name,
                ]
            }
            call.resolve(["weights": rows])
        }
        store.execute(query)
    }

    /// LP-153: workouts other apps saved (never ours), with what was deleted since `anchor` (a
    /// base64 `HKQueryAnchor` from the last call; without one, the last 60 days). Answers the new anchor.
    @objc func readWorkouts(_ call: CAPPluginCall) {
        var anchor: HKQueryAnchor?
        if let text = call.getString("anchor"), let data = Data(base64Encoded: text) {
            anchor = try? NSKeyedUnarchiver.unarchivedObject(ofClass: HKQueryAnchor.self, from: data)
        }
        let predicate = anchor == nil ? HKQuery.predicateForSamples(withStart: Date().addingTimeInterval(-60 * 86_400), end: nil, options: []) : nil
        let query = HKAnchoredObjectQuery(type: HKObjectType.workoutType(), predicate: predicate, anchor: anchor, limit: 500) { _, added, deleted, newAnchor, error in
            if let error = error {
                call.reject(error.localizedDescription)
                return
            }
            let calendar = Calendar.current
            let workouts: [[String: Any]] = (added as? [HKWorkout] ?? [])
                .filter { $0.sourceRevision.source.bundleIdentifier != Bundle.main.bundleIdentifier }
                .map { workout in
                    let parts = calendar.dateComponents([.year, .month, .day], from: workout.startDate)
                    var row: [String: Any] = [
                        "healthId": workout.uuid.uuidString,
                        "activity": LpHealthPlugin.activity(workout.workoutActivityType),
                        "sourceName": workout.sourceRevision.source.name,
                        "startedAt": LpHealthPlugin.iso(workout.startDate),
                        "endedAt": LpHealthPlugin.iso(workout.endDate),
                        "day": String(format: "%04d-%02d-%02d", parts.year ?? 1970, parts.month ?? 1, parts.day ?? 1),
                        "durationSeconds": Int(workout.duration.rounded()),
                    ]
                    if let kcal = LpHealthPlugin.energy(workout) { row["energyKcal"] = Int(kcal.rounded()) }
                    if let meters = workout.totalDistance?.doubleValue(for: .meter()), meters > 0 { row["distanceMeters"] = Int(meters.rounded()) }
                    return row
                }
            var result: [String: Any] = ["workouts": workouts, "deleted": (deleted ?? []).map { $0.uuid.uuidString }]
            if let newAnchor = newAnchor, let data = try? NSKeyedArchiver.archivedData(withRootObject: newAnchor, requiringSecureCoding: true) {
                result["anchor"] = data.base64EncodedString()
            }
            call.resolve(result)
        }
        store.execute(query)
    }

    private static func energy(_ workout: HKWorkout) -> Double? {
        if #available(iOS 16.0, *), let type = HKQuantityType.quantityType(forIdentifier: .activeEnergyBurned),
           let sum = workout.statistics(for: type)?.sumQuantity() {
            return sum.doubleValue(for: .kilocalorie())
        }
        return workout.totalEnergyBurned?.doubleValue(for: .kilocalorie())
    }

    /// Health's activity types, in the few groups Training shows (`EXTERNAL_WORKOUT_ACTIVITIES`).
    private static func activity(_ type: HKWorkoutActivityType) -> String {
        switch type {
        case .running: return "run"
        case .walking: return "walk"
        case .hiking: return "hike"
        case .cycling, .handCycling: return "ride"
        case .swimming, .waterFitness: return "swim"
        case .traditionalStrengthTraining, .functionalStrengthTraining, .coreTraining: return "strength"
        case .highIntensityIntervalTraining, .crossTraining, .mixedCardio: return "hiit"
        case .yoga, .pilates, .mindAndBody, .flexibility: return "yoga"
        case .rowing, .paddleSports: return "row"
        case .elliptical, .stairClimbing, .stairs, .stepTraining: return "elliptical"
        case .dance, .socialDance, .cardioDance: return "dance"
        case .soccer, .basketball, .tennis, .badminton, .volleyball, .americanFootball, .australianFootball, .rugby,
             .hockey, .handball, .baseball, .softball, .cricket, .squash, .tableTennis, .racquetball, .golf,
             .boxing, .kickboxing, .martialArts, .wrestling, .climbing, .skatingSports, .snowSports, .crossCountrySkiing,
             .downhillSkiing, .snowboarding, .surfingSports, .sailing, .waterPolo, .pickleball:
            return "sport"
        default: return "other"
        }
    }

    // MARK: Writing (LP-132 step 2). Each kind is its own permission, asked when it is switched on.

    private static func shareTypes(_ kinds: [String]) -> Set<HKSampleType> {
        var types = Set<HKSampleType>()
        for kind in kinds {
            switch kind {
            case "workouts":
                types.insert(HKObjectType.workoutType())
            case "weight":
                if let mass = HKObjectType.quantityType(forIdentifier: .bodyMass) { types.insert(mass) }
            case "nutrition":
                for id in nutritionIdentifiers { if let type = HKObjectType.quantityType(forIdentifier: id) { types.insert(type) } }
            default:
                break
            }
        }
        return types
    }

    private static let nutritionIdentifiers: [HKQuantityTypeIdentifier] = [.dietaryEnergyConsumed, .dietaryProtein, .dietaryCarbohydrates, .dietaryFatTotal]

    @objc func requestWriteAuthorization(_ call: CAPPluginCall) {
        let kinds = call.getArray("kinds", String.self) ?? []
        guard HKHealthStore.isHealthDataAvailable() else {
            call.reject("Health is not available on this device.", "unavailable")
            return
        }
        store.requestAuthorization(toShare: Self.shareTypes(kinds), read: readTypes) { _, error in
            if let error = error {
                call.reject(error.localizedDescription, "unavailable")
                return
            }
            call.resolve(self.writeStatusResult(kinds))
        }
    }

    /// Whether each kind may be written (iOS does say this for writing, unlike reading).
    @objc func writeStatus(_ call: CAPPluginCall) {
        call.resolve(writeStatusResult(call.getArray("kinds", String.self) ?? ["workouts", "weight", "nutrition"]))
    }

    private func writeStatusResult(_ kinds: [String]) -> [String: Any] {
        var result: [String: Any] = [:]
        for kind in kinds {
            let types = Self.shareTypes([kind])
            result[kind] = !types.isEmpty && types.allSatisfy { store.authorizationStatus(for: $0) == .sharingAuthorized }
        }
        return result
    }

    /// Our metadata: the record's id and version, so writing it again replaces it in Health.
    private static func sync(_ id: String, _ version: Int) -> [String: Any] {
        return [HKMetadataKeySyncIdentifier: "lifeportal:\(id)", HKMetadataKeySyncVersion: NSNumber(value: version)]
    }

    /// `workouts`: [{id, version, start, end}], strength training, built with `HKWorkoutBuilder`
    /// (the direct `HKWorkout` initializer is deprecated since iOS 17). The workout carries no
    /// energy: a builder can only total energy from energy samples it saves, and saving our estimate
    /// as samples would count toward the Activity rings and come back to us as "active energy"
    /// when the food targets read it. One at a time, in order.
    @objc func writeWorkouts(_ call: CAPPluginCall) {
        let rows = call.getArray("workouts", JSObject.self) ?? []
        var pending: [(start: Date, end: Date, metadata: [String: Any])] = []
        for row in rows {
            guard let id = row["id"] as? String, let start = Self.date(row["start"] as? String), let end = Self.date(row["end"] as? String), end > start else { continue }
            let version = (row["version"] as? NSNumber)?.intValue ?? 0
            pending.append((start, end, Self.sync(id, version)))
        }
        guard !pending.isEmpty else { call.resolve(["saved": 0]); return }
        var saved = 0
        func next(_ index: Int) {
            guard index < pending.count else { call.resolve(["saved": saved]); return }
            let item = pending[index]
            let configuration = HKWorkoutConfiguration()
            configuration.activityType = .traditionalStrengthTraining
            let builder = HKWorkoutBuilder(healthStore: store, configuration: configuration, device: nil)
            builder.beginCollection(withStart: item.start) { began, error in
                guard began, error == nil else { return call.reject(error?.localizedDescription ?? "Health did not start the workout.") }
                builder.addMetadata(item.metadata) { _, error in
                    if let error { return call.reject(error.localizedDescription) }
                    builder.endCollection(withEnd: item.end) { _, error in
                        if let error { return call.reject(error.localizedDescription) }
                        builder.finishWorkout { workout, error in
                            if let error { return call.reject(error.localizedDescription) }
                            if workout != nil { saved += 1 }
                            next(index + 1)
                        }
                    }
                }
            }
        }
        next(0)
    }

    /// `weights`: [{id, version, at, grams}], the weigh-ins typed in LifePortal.
    @objc func writeWeights(_ call: CAPPluginCall) {
        guard let type = HKQuantityType.quantityType(forIdentifier: .bodyMass) else { call.resolve(["saved": 0]); return }
        let rows = call.getArray("weights", JSObject.self) ?? []
        let samples: [HKObject] = rows.compactMap { row -> HKObject? in
            guard let id = row["id"] as? String, let at = Self.date(row["at"] as? String), let grams = (row["grams"] as? NSNumber)?.doubleValue else { return nil }
            let version = (row["version"] as? NSNumber)?.intValue ?? 0
            return HKQuantitySample(type: type, quantity: HKQuantity(unit: .gram(), doubleValue: grams), start: at, end: at, metadata: Self.sync(id, version))
        }
        save(samples, call)
    }

    /// One day's meals, replacing what LifePortal wrote for that day before (so a deleted meal goes
    /// too): `start`/`end` of the day, `meals`: [{id, at, kcal, proteinG, carbG, fatG}].
    @objc func writeMeals(_ call: CAPPluginCall) {
        guard let start = Self.date(call.getString("start")), let end = Self.date(call.getString("end")) else {
            call.reject("`start` and `end` are required.")
            return
        }
        let rows = call.getArray("meals", JSObject.self) ?? []
        let ours = HKQuery.predicateForObjects(from: HKSource.default())
        let inDay = HKQuery.predicateForSamples(withStart: start, end: end, options: [.strictStartDate])
        let predicate = NSCompoundPredicate(andPredicateWithSubpredicates: [ours, inDay])
        let group = DispatchGroup()
        for id in Self.nutritionIdentifiers {
            guard let type = HKObjectType.quantityType(forIdentifier: id), store.authorizationStatus(for: type) == .sharingAuthorized else { continue }
            group.enter()
            store.deleteObjects(of: type, predicate: predicate) { _, _, _ in group.leave() }
        }
        group.notify(queue: .global()) {
            var samples: [HKObject] = []
            for row in rows {
                guard let id = row["id"] as? String, let at = Self.date(row["at"] as? String) else { continue }
                let parts: [(HKQuantityTypeIdentifier, String, HKUnit)] = [
                    (.dietaryEnergyConsumed, "kcal", .kilocalorie()),
                    (.dietaryProtein, "proteinG", .gram()),
                    (.dietaryCarbohydrates, "carbG", .gram()),
                    (.dietaryFatTotal, "fatG", .gram()),
                ]
                for (identifier, key, unit) in parts {
                    guard let type = HKObjectType.quantityType(forIdentifier: identifier), self.store.authorizationStatus(for: type) == .sharingAuthorized,
                          let value = (row[key] as? NSNumber)?.doubleValue, value > 0 else { continue }
                    samples.append(HKQuantitySample(type: type, quantity: HKQuantity(unit: unit, doubleValue: value), start: at, end: at, metadata: ["lifeportal": id]))
                }
            }
            self.save(samples, call)
        }
    }

    private func save(_ objects: [HKObject], _ call: CAPPluginCall) {
        guard !objects.isEmpty else { call.resolve(["saved": 0]); return }
        store.save(objects) { _, error in
            if let error = error {
                call.reject(error.localizedDescription)
                return
            }
            call.resolve(["saved": objects.count])
        }
    }

    // MARK: Background weigh-ins (LP-132 step 2)

    /// Stores where and with which key to send a scale's weigh-ins while the app is closed, then
    /// starts watching. The key can only send Health readings for this account.
    @objc func setBackgroundUpload(_ call: CAPPluginCall) {
        guard let url = call.getString("url"), let key = call.getString("key") else {
            call.reject("`url` and `key` are required.")
            return
        }
        LpHealthBackground.shared.save(url: url, key: key)
        LpHealthBackground.shared.start()
        call.resolve()
    }

    /// Sign-out or Disconnect: the key is deleted from the phone and nothing is sent any more.
    @objc func clearBackgroundUpload(_ call: CAPPluginCall) {
        LpHealthBackground.shared.clear()
        call.resolve()
    }

    fileprivate static func date(_ text: String?) -> Date? {
        guard let text = text else { return nil }
        let formatter = ISO8601DateFormatter()
        formatter.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        if let date = formatter.date(from: text) { return date }
        formatter.formatOptions = [.withInternetDateTime]
        return formatter.date(from: text)
    }

    fileprivate static func iso(_ date: Date) -> String {
        let formatter = ISO8601DateFormatter()
        formatter.formatOptions = [.withInternetDateTime]
        return formatter.string(from: date)
    }
}


/// LP-132 step 2: a scale's weigh-in reaches LifePortal while the app is closed. iOS wakes the app
/// for a new body-mass sample (`HKObserverQuery` with background delivery, started from
/// `AppDelegate` at every launch); this reads what is new since the last time
/// (`HKAnchoredObjectQuery`), keeps the latest reading per day, and posts it with the phone's
/// upload key (`POST /nutrition/health/device-upload`, never the person's session, which the web
/// app owns). Needs the "HealthKit Background Delivery" capability; without it nothing is woken and
/// the app sends weigh-ins when it opens, as before.
final class LpHealthBackground {
    static let shared = LpHealthBackground()

    private let store = HKHealthStore()
    private var started = false
    private static let service = "one.lifeportal.health-upload"
    private static let anchorKey = "lp.health.weightAnchor"

    func save(url: String, key: String) {
        Self.write("url", url)
        Self.write("key", key)
    }

    func clear() {
        Self.remove("url")
        Self.remove("key")
        UserDefaults.standard.removeObject(forKey: Self.anchorKey)
    }

    /// Called at every launch: watches body mass if this phone has an upload key.
    func start() {
        guard !started, HKHealthStore.isHealthDataAvailable(), Self.read("key") != nil,
              let type = HKQuantityType.quantityType(forIdentifier: .bodyMass) else { return }
        started = true
        let query = HKObserverQuery(sampleType: type, predicate: nil) { [weak self] _, completion, error in
            guard error == nil, let self = self else {
                completion()
                return
            }
            self.sendNew(type) { completion() }
        }
        store.execute(query)
        store.enableBackgroundDelivery(for: type, frequency: .immediate) { _, _ in }
    }

    private func sendNew(_ type: HKQuantityType, done: @escaping () -> Void) {
        guard let address = Self.read("url"), let url = URL(string: address), let key = Self.read("key") else {
            done()
            return
        }
        var anchor: HKQueryAnchor?
        if let data = UserDefaults.standard.data(forKey: Self.anchorKey) {
            anchor = try? NSKeyedUnarchiver.unarchivedObject(ofClass: HKQueryAnchor.self, from: data)
        }
        // The first time, only the last two weeks: older weights came with the app's own syncs.
        let since = anchor == nil ? HKQuery.predicateForSamples(withStart: Date().addingTimeInterval(-14 * 86_400), end: nil, options: []) : nil
        let query = HKAnchoredObjectQuery(type: type, predicate: since, anchor: anchor, limit: HKObjectQueryNoLimit) { _, added, _, newAnchor, error in
            guard error == nil else { done(); return }
            let readings = (added as? [HKQuantitySample] ?? []).filter { $0.sourceRevision.source.bundleIdentifier != Bundle.main.bundleIdentifier }
            var byDay: [String: (Date, Double)] = [:]
            let calendar = Calendar.current
            for sample in readings {
                let parts = calendar.dateComponents([.year, .month, .day], from: sample.startDate)
                guard let y = parts.year, let m = parts.month, let d = parts.day else { continue }
                let day = String(format: "%04d-%02d-%02d", y, m, d)
                let grams = sample.quantity.doubleValue(for: .gram())
                if let kept = byDay[day], kept.0 > sample.startDate { continue }
                byDay[day] = (sample.startDate, grams)
            }
            let weights: [[String: Any]] = byDay
                .map { (day: $0.key, grams: Int($0.value.1.rounded())) }
                .filter { $0.grams >= 20_000 && $0.grams <= 400_000 }
                .map { ["day": $0.day, "weightGrams": $0.grams] as [String: Any] }
            let keepAnchor = {
                if let newAnchor = newAnchor, let data = try? NSKeyedArchiver.archivedData(withRootObject: newAnchor, requiringSecureCoding: true) {
                    UserDefaults.standard.set(data, forKey: Self.anchorKey)
                }
            }
            let payload: [String: Any] = ["hours": [Any](), "weights": weights]
            guard !weights.isEmpty, let body = try? JSONSerialization.data(withJSONObject: payload) else {
                keepAnchor()
                done()
                return
            }
            var request = URLRequest(url: url)
            request.httpMethod = "POST"
            request.setValue("application/json", forHTTPHeaderField: "content-type")
            request.setValue(key, forHTTPHeaderField: "x-health-key")
            request.httpBody = body
            URLSession.shared.dataTask(with: request) { _, response, _ in
                // Only a delivered upload moves the anchor: anything else is sent again next time.
                if let status = (response as? HTTPURLResponse)?.statusCode, (200..<300).contains(status) { keepAnchor() }
                done()
            }.resume()
        }
        store.execute(query)
    }

    // A generic-password item in the Keychain, readable after the first unlock (a scale reading
    // can arrive while the phone is locked), never synced to iCloud.
    private static func write(_ account: String, _ value: String) {
        remove(account)
        let item: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: account,
            kSecValueData as String: Data(value.utf8),
            kSecAttrAccessible as String: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly,
        ]
        SecItemAdd(item as CFDictionary, nil)
    }

    private static func read(_ account: String) -> String? {
        let query: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: account,
            kSecReturnData as String: true,
            kSecMatchLimit as String: kSecMatchLimitOne,
        ]
        var result: AnyObject?
        guard SecItemCopyMatching(query as CFDictionary, &result) == errSecSuccess, let data = result as? Data else { return nil }
        return String(data: data, encoding: .utf8)
    }

    private static func remove(_ account: String) {
        let query: [String: Any] = [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: service, kSecAttrAccount as String: account]
        SecItemDelete(query as CFDictionary)
    }
}
