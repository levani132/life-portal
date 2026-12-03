import Capacitor
import HealthKit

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
    ]

    private let store = HKHealthStore()

    private var readTypes: Set<HKObjectType> {
        var types = Set<HKObjectType>()
        if let steps = HKObjectType.quantityType(forIdentifier: .stepCount) { types.insert(steps) }
        if let energy = HKObjectType.quantityType(forIdentifier: .activeEnergyBurned) { types.insert(energy) }
        if let mass = HKObjectType.quantityType(forIdentifier: .bodyMass) { types.insert(mass) }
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
            let rows: [[String: Any]] = (samples as? [HKQuantitySample] ?? []).map { sample in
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

    private static func date(_ text: String?) -> Date? {
        guard let text = text else { return nil }
        let formatter = ISO8601DateFormatter()
        formatter.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        if let date = formatter.date(from: text) { return date }
        formatter.formatOptions = [.withInternetDateTime]
        return formatter.date(from: text)
    }

    private static func iso(_ date: Date) -> String {
        let formatter = ISO8601DateFormatter()
        formatter.formatOptions = [.withInternetDateTime]
        return formatter.string(from: date)
    }
}
