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

    public init(sessionId: String, url: URL, key: String, steps: [[String: Any]]) {
        self.sessionId = sessionId
        self.url = url
        self.key = key
        self.steps = steps
    }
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
    /// Set by the plugin on each update; nil when the page has no key (offline, say).
    public static var lockScreen: LiveWorkoutLockScreen?
    /// Sets this phone logged itself: a page that has not caught up yet must not offer them again.
    public static var logged: Set<String> = []

    public static func run(action: String, sessionId: String) async {
        // The lock screen answers +30 s at once, even if the page is asleep; the page then adds
        // the same 30 s to its own rest when it gets the press.
        if #available(iOS 16.2, *), action == "addRest" {
            await LiveWorkoutActivities.addRest(sessionId: sessionId, seconds: 30)
        }
        // iOS keeps the page asleep while the phone is locked, so Set done is logged from here.
        if action == "setDone", await logSet(sessionId: sessionId) {
            send("setLogged", sessionId)
            return
        }
        send(action, sessionId)
        guard handle != nil else { return }
        let before = updates
        // Up to 4 s for the page to act and send what to show next.
        for _ in 0..<20 where updates == before {
            try? await Task.sleep(nanoseconds: 200_000_000)
        }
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
        if #available(iOS 16.2, *) {
            await LiveWorkoutActivities.afterSet(
                sessionId: sessionId,
                exercise: exercise,
                setLabel: after["setLabel"] as? String,
                setDetail: after["setDetail"] as? String,
                restEndsAt: restEnd,
                canLogSet: !lock.steps.isEmpty
            )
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
