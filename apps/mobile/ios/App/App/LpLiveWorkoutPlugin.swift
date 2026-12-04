import ActivityKit
import Capacitor
import UIKit
import UserNotifications

/// LP-135: the open workout as a Live Activity (lock screen and Dynamic Island), drawn by the
/// LiveWorkout extension from what the web app sends (`lib/live-workout.ts`). iOS ticks the clocks
/// itself. +30 s and Set done (iOS 17) are answered here, because iOS keeps the page asleep while
/// the phone is locked: Set done logs the next planned set with the workout's key
/// (`LiveWorkoutBridge.logSet`) and then tells the page (`setLogged`). When a rest ends, a local
/// notification rings, also with the phone locked.
///
/// Registered by `MainViewController.capacitorDidLoad()`.
@objc(LpLiveWorkoutPlugin)
public class LpLiveWorkoutPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "LpLiveWorkoutPlugin"
    public let jsName = "LpLiveWorkout"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "update", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "end", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "status", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "requestPermission", returnType: CAPPluginReturnPromise),
    ]

    private var askedForAlerts = false

    override public func load() {
        Task { @MainActor [weak self] in
            LiveWorkoutBridge.handle = { action, sessionId in self?.emit(action, sessionId) }
            let waiting = LiveWorkoutBridge.pending
            LiveWorkoutBridge.pending = []
            for (action, sessionId) in waiting { self?.emit(action, sessionId) }
        }
    }

    private func emit(_ action: String, _ sessionId: String) {
        // A few seconds for the page to act while the phone stays locked.
        let task = UIApplication.shared.beginBackgroundTask(withName: "liveWorkoutAction")
        notifyListeners("liveWorkoutAction", data: ["action": action, "sessionId": sessionId], retainUntilConsumed: true)
        DispatchQueue.main.asyncAfter(deadline: .now() + 5) { UIApplication.shared.endBackgroundTask(task) }
    }

    private static func date(_ text: String?) -> Date? {
        guard let text, !text.isEmpty else { return nil }
        let precise = ISO8601DateFormatter()
        precise.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        return precise.date(from: text) ?? ISO8601DateFormatter().date(from: text)
    }

    @objc func update(_ call: CAPPluginCall) {
        guard let sessionId = call.getString("sessionId") else {
            call.reject("sessionId is required")
            return
        }
        let restEndsAt = Self.date(call.getString("restEndsAt"))
        let exercise = call.getString("exercise")
        let title = call.getString("title") ?? "Workout"
        let lockObject = call.getObject("lockScreen")
        let steps = (lockObject?["steps"] as? [JSObject] ?? []).map { step -> [String: Any] in
            var plain: [String: Any] = [:]
            for (name, value) in step { plain[name] = value }
            if let body = step["body"] as? JSObject {
                var inner: [String: Any] = [:]
                for (name, value) in body { inner[name] = value }
                plain["body"] = inner
            }
            if let after = step["after"] as? JSObject {
                var inner: [String: Any] = [:]
                for (name, value) in after { inner[name] = value }
                plain["after"] = inner
            }
            return plain
        }
        let firstRequest = (steps.first?["body"] as? [String: Any])?["requestId"] as? String
        let unit = lockObject?["unit"] as? String ?? "kg"
        let lock: LiveWorkoutLockScreen? = {
            guard let lockObject, let text = lockObject["url"] as? String, let url = URL(string: text),
                  let key = lockObject["key"] as? String else { return nil }
            return LiveWorkoutLockScreen(sessionId: sessionId, url: url, key: key, steps: steps, unit: unit)
        }()
        let startedAt = Self.date(call.getString("startedAt")) ?? Date()
        let paused = call.getBool("paused") ?? false
        let elapsedSeconds = call.getInt("elapsedSeconds")
        let setLabel = call.getString("setLabel")
        let restStartedAt = Self.date(call.getString("restStartedAt"))
        let canLogSet = call.getBool("canLogSet") ?? false
        askForAlertsOnce(resting: restEndsAt != nil)
        let state: Any? = {
            guard #available(iOS 16.2, *) else { return nil }
            return LiveWorkoutAttributes.ContentState(
                title: title,
                startedAt: startedAt,
                exercise: exercise,
                setLabel: setLabel,
                restEndsAt: restEndsAt,
                canLogSet: canLogSet,
                paused: paused,
                elapsedSeconds: elapsedSeconds,
                setDetail: call.getString("setDetail"),
                restStartedAt: restStartedAt
            )
        }()
        Task { @MainActor in
            // A page that has not caught up with a set this phone logged would undo it on screen:
            // keep what the lock screen shows until the page has the set.
            if let firstRequest, LiveWorkoutBridge.logged.contains(firstRequest) {
                call.resolve(["shown": true])
                return
            }
            // LP-143: weights and reps chosen on the widget stay on that exercise's planned sets.
            if LiveWorkoutBridge.lockScreen?.sessionId != sessionId { LiveWorkoutBridge.overrides = [:] }
            var adjusted = lock
            if let planned = lock { adjusted?.steps = LiveWorkoutBridge.applyOverrides(planned.steps, unit: planned.unit) }
            LiveWorkoutBridge.lockScreen = adjusted
            let setDetail = adjusted.flatMap { LiveWorkoutBridge.nextDetail($0) } ?? call.getString("setDetail")
            LiveWorkoutAlerts.schedule(at: restEndsAt, next: exercise ?? title)
            if #available(iOS 16.2, *), var state = state as? LiveWorkoutAttributes.ContentState {
                state.setDetail = setDetail
                await LiveWorkoutActivities.show(sessionId: sessionId, state: state)
            }
            let (weightAdjustable, repsAdjustable) = LiveWorkoutBridge.adjustable(adjusted)
            LpWidgetStore.writeWorkout(LpWidgetWorkout(
                sessionId: sessionId, title: title, startedAt: startedAt, paused: paused, elapsedSeconds: elapsedSeconds,
                exercise: exercise, setLabel: setLabel, setDetail: setDetail, restEndsAt: restEndsAt, restStartedAt: restStartedAt,
                canLogSet: canLogSet, weightAdjustable: weightAdjustable, repsAdjustable: repsAdjustable
            ))
            LiveWorkoutBridge.updates += 1
            call.resolve(["shown": state != nil])
        }
    }

    @objc func end(_ call: CAPPluginCall) {
        LiveWorkoutAlerts.cancel()
        Task { @MainActor in
            LiveWorkoutBridge.lockScreen = nil
            LiveWorkoutBridge.logged = []
            LiveWorkoutBridge.overrides = [:]
            LpWidgetStore.writeWorkout(nil)
            if #available(iOS 16.2, *) { await LiveWorkoutActivities.endAll() }
            call.resolve()
        }
    }

    /// For Settings → This app: whether the lock screen can show the workout and ring.
    @objc func status(_ call: CAPPluginCall) {
        UNUserNotificationCenter.current().getNotificationSettings { settings in
            var activities = false
            if #available(iOS 16.2, *) { activities = ActivityAuthorizationInfo().areActivitiesEnabled }
            call.resolve([
                "notifications": Self.name(settings.authorizationStatus),
                "lockScreen": activities,
            ])
        }
    }

    @objc func requestPermission(_ call: CAPPluginCall) {
        UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound]) { _, _ in
            UNUserNotificationCenter.current().getNotificationSettings { settings in
                call.resolve(["notifications": Self.name(settings.authorizationStatus)])
            }
        }
    }

    private static func name(_ status: UNAuthorizationStatus) -> String {
        switch status {
        case .authorized, .provisional, .ephemeral: return "granted"
        case .denied: return "denied"
        default: return "prompt"
        }
    }

    /// "Rest over" needs notifications: asked once, the first time a rest runs.
    private func askForAlertsOnce(resting: Bool) {
        guard resting, !askedForAlerts else { return }
        askedForAlerts = true
        UNUserNotificationCenter.current().getNotificationSettings { settings in
            guard settings.authorizationStatus == .notDetermined else { return }
            UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound]) { _, _ in }
        }
    }
}
