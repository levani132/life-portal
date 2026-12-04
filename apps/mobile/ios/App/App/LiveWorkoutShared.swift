import ActivityKit
import AppIntents
import Foundation
import UserNotifications

/// LP-135: shared by the app and the LiveWorkout widget extension (member of both targets).
/// What the lock screen and Dynamic Island show is decided by the web app (`lib/live-workout.ts`)
/// and sent through `LpLiveWorkoutPlugin`; the extension only draws it.
@available(iOS 16.1, *)
public struct LiveWorkoutAttributes: ActivityAttributes {
    public struct ContentState: Codable, Hashable {
        public var title: String
        public var startedAt: Date
        public var exercise: String?
        public var setLabel: String?
        public var restEndsAt: Date?
        public var canLogSet: Bool
        /// Paused: the clock stands still at `elapsedSeconds` (optional, so older states still decode).
        public var paused: Bool?
        public var elapsedSeconds: Int?
        /// What the next set will log, as the person reads it: "60 kg × 10".
        public var setDetail: String?
        /// When the running rest began, for its progress bar.
        public var restStartedAt: Date?

        public func resting(at now: Date = Date()) -> Bool {
            guard let end = restEndsAt else { return false }
            return end > now
        }
    }

    public var sessionId: String
}

/// What the page last sent for logging sets from the lock screen (`lockScreen` in
/// `lib/live-workout.ts`): where, the workout's key, and the next sets worked out ahead.
public struct LiveWorkoutLockScreen {
    public var sessionId: String
    public var url: URL
    public var key: String
    public var steps: [[String: Any]]
    /// LP-143: "kg" or "lb", for a weight the widget's − / + changed.
    public var unit: String

    public init(sessionId: String, url: URL, key: String, steps: [[String: Any]], unit: String = "kg") {
        self.sessionId = sessionId
        self.url = url
        self.key = key
        self.steps = steps
        self.unit = unit
    }

    /// Kept in the App Group, so the widget's buttons work after iOS has closed the app and in
    /// whichever process iOS runs them (LP-143). The key only logs sets of this one workout.
    var stored: [String: Any] { ["sessionId": sessionId, "url": url.absoluteString, "key": key, "steps": steps, "unit": unit] }

    init?(stored: [String: Any]) {
        guard let sessionId = stored["sessionId"] as? String, let text = stored["url"] as? String, let url = URL(string: text),
              let key = stored["key"] as? String, let steps = stored["steps"] as? [[String: Any]] else { return nil }
        self.init(sessionId: sessionId, url: url, key: key, steps: steps, unit: stored["unit"] as? String ?? "kg")
    }
}

/// LP-143: the weight and reps chosen with the widget's − / + for one exercise of the workout.
public struct LiveWorkoutOverride: Codable, Equatable {
    public var weightGrams: Int?
    public var reps: Int?
}

/// The running Live Activities, and the button presses that reach the app before its page does.
@MainActor
public enum LiveWorkoutBridge {
    /// Set by the plugin: hands an action to the web app.
    public static var handle: ((String, String) -> Void)?
    /// Presses that arrived while no page was loaded; the plugin sends them when it loads.
    public static var pending: [(String, String)] = []
    /// Counts the page's updates, so a press can wait for the answer.
    public static var updates = 0
    /// Set by the plugin on each update; nil when the page has no key (offline, say). Kept across
    /// launches (LP-143), so a widget's button works after iOS has closed the app.
    public static var lockScreen: LiveWorkoutLockScreen? {
        // Read every time: the app and the widget's process both write it.
        get {
            guard let data = shared.data(forKey: lockKey),
                  let object = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any] else { return nil }
            return LiveWorkoutLockScreen(stored: object)
        }
        set {
            if let newValue, let data = try? JSONSerialization.data(withJSONObject: newValue.stored) {
                shared.set(data, forKey: lockKey)
            } else {
                shared.removeObject(forKey: lockKey)
            }
        }
    }
    private static let lockKey = "lp.liveWorkout.lock"
    /// The App Group's defaults, shared by the app and the LiveWorkout extension.
    private static var shared: UserDefaults { UserDefaults(suiteName: LpWidgetStore.group) ?? .standard }

    /// LP-143: weights and reps chosen with the widget, by workout exercise, for its remaining sets.
    public static var overrides: [String: LiveWorkoutOverride] {
        get {
            guard let data = shared.data(forKey: overridesKey) else { return [:] }
            return (try? JSONDecoder().decode([String: LiveWorkoutOverride].self, from: data)) ?? [:]
        }
        set {
            if newValue.isEmpty {
                shared.removeObject(forKey: overridesKey)
            } else if let data = try? JSONEncoder().encode(newValue) {
                shared.set(data, forKey: overridesKey)
            }
        }
    }
    private static let overridesKey = "lp.liveWorkout.overrides"
    /// Sets this phone logged itself: a page that has not caught up yet must not offer them again.
    public static var logged: Set<String> = []

    public static func run(action: String, sessionId: String) async {
        // The lock screen answers +30 s (and the widget ±15 s) at once, even if the page is asleep;
        // the page then changes its own rest the same way when it gets the press.
        if action == "addRest" || action == "restMore" || action == "restLess" {
            await changeRest(sessionId: sessionId, by: action == "addRest" ? 30 : action == "restMore" ? 15 : -15)
        }
        // LP-143: − / + on the next set's weight or reps: the phone's own, the page never sees it.
        if ["weightUp", "weightDown", "repsUp", "repsDown"].contains(action) {
            await adjust(action, sessionId: sessionId)
            return
        }
        // iOS keeps the page asleep while the phone is locked, so Set done is logged from here.
        if action == "setDone" {
            // LP-143: the widget moves on at once (rest and the next set); the set is sent after.
            let before = LpWidgetStore.readWorkout()
            showNextSet(sessionId: sessionId)
            if await logSet(sessionId: sessionId) {
                send("setLogged", sessionId)
                return
            }
            // Not sent from here (offline, no key): back as it was, and the page logs it.
            if before?.sessionId == sessionId { LpWidgetStore.writeWorkout(before) }
        }
        send(action, sessionId)
        // The rest's ±15 s / +30 s are already shown: nothing to wait for (iOS redraws the widget
        // only once this returns).
        if action == "addRest" || action == "restMore" || action == "restLess" { return }
        guard handle != nil else { return }
        let before = updates
        // Up to 4 s for the page to act and send what to show next.
        for _ in 0..<20 where updates == before {
            try? await Task.sleep(nanoseconds: 200_000_000)
        }
    }

    // MARK: LP-143, the home-screen widget's buttons

    /// What the widget shows once the next planned set is done: its rest, then the set after it.
    static func showNextSet(sessionId: String) {
        guard let lock = lockScreen, lock.sessionId == sessionId, let step = lock.steps.first,
              var shown = LpWidgetStore.readWorkout(), shown.sessionId == sessionId else { return }
        let after = step["after"] as? [String: Any] ?? [:]
        let rest = (after["restSeconds"] as? NSNumber)?.doubleValue ?? 0
        var next = lock
        next.steps.removeFirst()
        shown.exercise = after["exercise"] as? String
        shown.setLabel = after["setLabel"] as? String
        shown.setDetail = nextDetail(next) ?? after["setDetail"] as? String
        shown.restEndsAt = rest > 0 ? Date().addingTimeInterval(rest) : nil
        shown.restStartedAt = rest > 0 ? Date() : nil
        shown.canLogSet = !next.steps.isEmpty
        fill(&shown, next)
        LpWidgetStore.writeWorkout(shown)
    }

    /// Lengthens or shortens a running rest by `seconds`: the Live Activity, the widget and the alarm.
    static func changeRest(sessionId: String, by seconds: TimeInterval) async {
        // The widget first: it is what was tapped.
        if var shown = LpWidgetStore.readWorkout(), shown.sessionId == sessionId, let end = shown.restEndsAt, end > Date() {
            let moved = end.addingTimeInterval(seconds)
            shown.restEndsAt = moved > Date() ? moved : Date()
            LpWidgetStore.writeWorkout(shown)
            LiveWorkoutAlerts.schedule(at: shown.restEndsAt, next: shown.exercise ?? shown.title)
        }
        if #available(iOS 16.2, *) {
            await LiveWorkoutActivities.addRest(sessionId: sessionId, seconds: seconds)
        }
    }

    /// The step of the next set's weight: 2.5 kg, or 5 lb.
    private static func weightStep(_ unit: String) -> Int { unit == "lb" ? 2268 : 2500 }

    /// The next set's numbers on the widget, and which of them its steppers can change.
    static func fill(_ shown: inout LpWidgetWorkout, _ lock: LiveWorkoutLockScreen?) {
        (shown.weightAdjustable, shown.repsAdjustable) = adjustable(lock)
        let body = lock?.steps.first?["body"] as? [String: Any]
        let weight = (body?["weightGrams"] as? NSNumber)?.intValue
        let reps = (body?["reps"] as? NSNumber)?.intValue
        shown.weightText = shown.weightAdjustable ? formatWeight(weight ?? 0, unit: lock?.unit ?? "kg") : nil
        shown.repsText = shown.repsAdjustable ? reps.map(String.init) : nil
    }

    /// Which of the next set's numbers the widget can change.
    static func adjustable(_ lock: LiveWorkoutLockScreen?) -> (Bool, Bool) {
        guard let first = lock?.steps.first else { return (false, false) }
        let measure = first["measure"] as? String
        return (measure == "weight_reps", measure == "weight_reps" || measure == "bodyweight_reps")
    }

    /// − / + on the next set: that exercise's remaining sets follow, until the page plans again.
    static func adjust(_ action: String, sessionId: String) async {
        guard var lock = lockScreen, lock.sessionId == sessionId, let first = lock.steps.first,
              let exerciseId = first["workoutExerciseId"] as? String, let body = first["body"] as? [String: Any] else { return }
        let (canWeight, canReps) = adjustable(lock)
        var change = LiveWorkoutOverride(weightGrams: (body["weightGrams"] as? NSNumber)?.intValue, reps: (body["reps"] as? NSNumber)?.intValue)
        switch action {
        case "weightUp" where canWeight: change.weightGrams = (change.weightGrams ?? 0) + weightStep(lock.unit)
        case "weightDown" where canWeight: change.weightGrams = max(0, (change.weightGrams ?? 0) - weightStep(lock.unit))
        case "repsUp" where canReps: change.reps = min(999, (change.reps ?? 0) + 1)
        case "repsDown" where canReps: change.reps = max(1, (change.reps ?? 1) - 1)
        default: return
        }
        var all = overrides
        all[exerciseId] = change
        overrides = all
        lock.steps = applyOverrides(lock.steps, unit: lock.unit)
        lockScreen = lock
        let detail = nextDetail(lock)
        if #available(iOS 16.2, *), let activity = LiveWorkoutActivities.find(sessionId) {
            var state = activity.content.state
            state.setDetail = detail
            await activity.update(ActivityContent(state: state, staleDate: nil))
        }
        if var shown = LpWidgetStore.readWorkout(), shown.sessionId == sessionId {
            shown.setDetail = detail
            fill(&shown, lock)
            LpWidgetStore.writeWorkout(shown)
        }
    }

    /// The chosen weights and reps, applied to the planned sets the page sent, and what the
    /// lock screen says after each set worked out again from them.
    static func applyOverrides(_ steps: [[String: Any]], unit: String) -> [[String: Any]] {
        let all = overrides
        guard !all.isEmpty else { return steps }
        var out = steps.map { step -> [String: Any] in
            guard let exerciseId = step["workoutExerciseId"] as? String, let change = all[exerciseId], var body = step["body"] as? [String: Any] else { return step }
            var copy = step
            if step["measure"] as? String == "weight_reps", let weight = change.weightGrams { body["weightGrams"] = weight }
            if let reps = change.reps, body["reps"] != nil || step["measure"] as? String == "weight_reps" { body["reps"] = reps }
            copy["body"] = body
            return copy
        }
        for index in out.indices.dropLast() {
            guard let exerciseId = out[index + 1]["workoutExerciseId"] as? String, all[exerciseId] != nil,
                  let detail = describe(out[index + 1], unit: unit), var after = out[index]["after"] as? [String: Any] else { continue }
            after["setDetail"] = detail
            out[index]["after"] = after
        }
        return out
    }

    /// What the next set says, when the widget changed it; nil leaves the words the page sent.
    static func nextDetail(_ lock: LiveWorkoutLockScreen) -> String? {
        guard let first = lock.steps.first, let exerciseId = first["workoutExerciseId"] as? String, overrides[exerciseId] != nil else { return nil }
        return describe(first, unit: lock.unit)
    }

    /// "62.5 kg × 8", "+10 kg × 6", "12 reps": as the app writes a set (`describeSet`).
    static func describe(_ step: [String: Any], unit: String) -> String? {
        guard let body = step["body"] as? [String: Any] else { return nil }
        let weight = (body["weightGrams"] as? NSNumber)?.intValue ?? 0
        let reps = (body["reps"] as? NSNumber)?.intValue ?? 0
        switch step["measure"] as? String {
        case "weight_reps": return "\(formatWeight(weight, unit: unit)) × \(reps)"
        case "bodyweight_reps": return weight > 0 ? "+\(formatWeight(weight, unit: unit)) × \(reps)" : "\(reps) reps"
        default: return nil
        }
    }

    static func formatWeight(_ grams: Int, unit: String) -> String {
        let value = unit == "lb" ? Double(grams) / 453.59237 : Double(grams) / 1000
        let rounded = (value * 100).rounded() / 100
        let text = rounded == rounded.rounded() ? String(Int(rounded)) : String(format: "%g", rounded)
        return "\(text) \(unit == "lb" ? "lb" : "kg")"
    }

    private static func send(_ action: String, _ sessionId: String) {
        if let handle {
            handle(action, sessionId)
        } else {
            pending.append((action, sessionId))
        }
    }

    /// Logs the next planned set with the workout's key. False when it could not (no key, offline,
    /// refused): the press then goes to the page, which logs it through its offline outbox.
    static func logSet(sessionId: String) async -> Bool {
        guard var lock = lockScreen, lock.sessionId == sessionId, let step = lock.steps.first,
              let exerciseId = step["workoutExerciseId"] as? String,
              var body = step["body"] as? [String: Any],
              let requestId = body["requestId"] as? String else { return false }
        body["workoutExerciseId"] = exerciseId
        body["loggedAt"] = ISO8601DateFormatter().string(from: Date())
        var request = URLRequest(url: lock.url, timeoutInterval: 8)
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.setValue(lock.key, forHTTPHeaderField: "x-live-workout-key")
        request.setValue(requestId, forHTTPHeaderField: "Idempotency-Key")
        guard let data = try? JSONSerialization.data(withJSONObject: body) else { return false }
        request.httpBody = data
        guard let (_, response) = try? await URLSession.shared.data(for: request),
              let status = (response as? HTTPURLResponse)?.statusCode else { return false }
        if status == 404 {
            // The workout was finished or discarded elsewhere.
            lockScreen = nil
            if #available(iOS 16.2, *) { await LiveWorkoutActivities.endAll() }
            LiveWorkoutAlerts.cancel()
            return true
        }
        guard (200..<300).contains(status) else { return false }
        logged.insert(requestId)
        lock.steps.removeFirst()
        lockScreen = lock
        let after = step["after"] as? [String: Any] ?? [:]
        let rest = (after["restSeconds"] as? NSNumber)?.doubleValue ?? 0
        let restEnd = rest > 0 ? Date().addingTimeInterval(rest) : nil
        let exercise = after["exercise"] as? String
        let setDetail = nextDetail(lock) ?? after["setDetail"] as? String
        if #available(iOS 16.2, *) {
            await LiveWorkoutActivities.afterSet(
                sessionId: sessionId,
                exercise: exercise,
                setLabel: after["setLabel"] as? String,
                setDetail: setDetail,
                restEndsAt: restEnd,
                canLogSet: !lock.steps.isEmpty
            )
        }
        if var shown = LpWidgetStore.readWorkout(), shown.sessionId == sessionId {
            shown.exercise = exercise
            shown.setLabel = after["setLabel"] as? String
            shown.setDetail = setDetail
            shown.restEndsAt = restEnd
            shown.restStartedAt = restEnd == nil ? nil : Date()
            shown.canLogSet = !lock.steps.isEmpty
            fill(&shown, lock)
            LpWidgetStore.writeWorkout(shown)
        }
        LiveWorkoutAlerts.schedule(at: restEnd, next: exercise ?? "Your workout")
        return true
    }
}

/// "Rest over" when a rest ends, also with the phone locked.
public enum LiveWorkoutAlerts {
    static let id = "lp.liveWorkout.restOver"

    public static func cancel() {
        UNUserNotificationCenter.current().removePendingNotificationRequests(withIdentifiers: [id])
    }

    /// Only when allowed; asking is the plugin's (`askIfNeeded`), from the app.
    public static func schedule(at end: Date?, next: String) {
        cancel()
        guard let end, end.timeIntervalSinceNow > 1 else { return }
        let center = UNUserNotificationCenter.current()
        center.getNotificationSettings { settings in
            let allowed: [UNAuthorizationStatus] = [.authorized, .provisional, .ephemeral]
            guard allowed.contains(settings.authorizationStatus) else { return }
            let content = UNMutableNotificationContent()
            content.title = "Rest over"
            content.body = "Next: \(next)"
            content.sound = .default
            let trigger = UNTimeIntervalNotificationTrigger(timeInterval: max(1, end.timeIntervalSinceNow), repeats: false)
            center.add(UNNotificationRequest(identifier: id, content: content, trigger: trigger))
        }
    }
}

@available(iOS 16.2, *)
public enum LiveWorkoutActivities {
    static func find(_ sessionId: String) -> Activity<LiveWorkoutAttributes>? {
        Activity<LiveWorkoutAttributes>.activities.first { $0.attributes.sessionId == sessionId }
    }

    /// Shows or refreshes the workout's activity, and ends any other workout's.
    public static func show(sessionId: String, state: LiveWorkoutAttributes.ContentState) async {
        for activity in Activity<LiveWorkoutAttributes>.activities where activity.attributes.sessionId != sessionId {
            await activity.end(nil, dismissalPolicy: .immediate)
        }
        let content = ActivityContent(state: state, staleDate: nil)
        if let activity = find(sessionId) {
            await activity.update(content)
            return
        }
        guard ActivityAuthorizationInfo().areActivitiesEnabled else { return }
        _ = try? Activity.request(attributes: LiveWorkoutAttributes(sessionId: sessionId), content: content, pushType: nil)
    }

    static func addRest(sessionId: String, seconds: TimeInterval) async {
        guard let activity = find(sessionId) else { return }
        var state = activity.content.state
        guard let end = state.restEndsAt, end > Date() else { return }
        state.restEndsAt = end.addingTimeInterval(seconds)
        await activity.update(ActivityContent(state: state, staleDate: nil))
    }

    /// A set logged from the lock screen: show what comes next straight away.
    static func afterSet(sessionId: String, exercise: String?, setLabel: String?, setDetail: String?, restEndsAt: Date?, canLogSet: Bool) async {
        guard let activity = find(sessionId) else { return }
        var state = activity.content.state
        state.exercise = exercise
        state.setLabel = setLabel
        state.setDetail = setDetail
        state.restEndsAt = restEndsAt
        state.restStartedAt = restEndsAt == nil ? nil : Date()
        state.canLogSet = canLogSet
        await activity.update(ActivityContent(state: state, staleDate: nil))
    }

    /// The workout closed (finished or discarded): off the lock screen at once.
    public static func endAll() async {
        for activity in Activity<LiveWorkoutAttributes>.activities {
            await activity.end(nil, dismissalPolicy: .immediate)
        }
    }
}

/// The Live Activity's buttons (iOS 17): run in the app's process, which hands them to the page.
@available(iOS 17.0, *)
public struct LiveWorkoutActionIntent: LiveActivityIntent {
    public static var title: LocalizedStringResource = "Workout action"
    public static var isDiscoverable: Bool = false

    @Parameter(title: "Action") public var action: String
    @Parameter(title: "Workout") public var sessionId: String

    public init() {}

    public init(action: String, sessionId: String) {
        self.action = action
        self.sessionId = sessionId
    }

    public func perform() async throws -> some IntentResult {
        await LiveWorkoutBridge.run(action: action, sessionId: sessionId)
        return .result()
    }
}
