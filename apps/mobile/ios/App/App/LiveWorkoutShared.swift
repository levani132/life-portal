import ActivityKit
import AppIntents
import Foundation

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

        public func resting(at now: Date = Date()) -> Bool {
            guard let end = restEndsAt else { return false }
            return end > now
        }
    }

    public var sessionId: String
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

    public static func run(action: String, sessionId: String) async {
        // The lock screen answers +30 s at once, even if the page is asleep; the page then adds
        // the same 30 s to its own rest when it gets the press.
        if #available(iOS 16.2, *), action == "addRest" {
            await LiveWorkoutActivities.addRest(sessionId: sessionId, seconds: 30)
        }
        guard let handle else {
            pending.append((action, sessionId))
            return
        }
        let before = updates
        handle(action, sessionId)
        // Up to 4 s for the page to log the set and send what to show next.
        for _ in 0..<20 where updates == before {
            try? await Task.sleep(nanoseconds: 200_000_000)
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

    /// The workout ended: a last word for a few minutes, then gone.
    public static func endAll(summary: String?) async {
        for activity in Activity<LiveWorkoutAttributes>.activities {
            var state = activity.content.state
            if let summary {
                state.exercise = nil
                state.setLabel = summary
                state.restEndsAt = nil
                state.canLogSet = false
            }
            await activity.end(ActivityContent(state: state, staleDate: nil), dismissalPolicy: summary == nil ? .immediate : .after(Date().addingTimeInterval(5 * 60)))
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
