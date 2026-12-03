import Capacitor
import UIKit
import UserNotifications

/// LP-135: the open workout as a Live Activity (lock screen and Dynamic Island), drawn by the
/// LiveWorkout extension from what the web app sends (`lib/live-workout.ts`). iOS ticks the clocks
/// itself; Set done and +30 s (iOS 17) come back as `liveWorkoutAction`. When a rest ends, a local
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
    ]

    private static let restAlert = "lp.liveWorkout.restOver"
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
        scheduleRestAlert(at: restEndsAt, next: exercise ?? title)
        guard #available(iOS 16.2, *) else {
            call.resolve(["shown": false])
            return
        }
        let state = LiveWorkoutAttributes.ContentState(
            title: title,
            startedAt: Self.date(call.getString("startedAt")) ?? Date(),
            exercise: exercise,
            setLabel: call.getString("setLabel"),
            restEndsAt: restEndsAt,
            canLogSet: call.getBool("canLogSet") ?? false
        )
        Task { @MainActor in
            await LiveWorkoutActivities.show(sessionId: sessionId, state: state)
            LiveWorkoutBridge.updates += 1
            call.resolve(["shown": true])
        }
    }

    @objc func end(_ call: CAPPluginCall) {
        let summary = call.getString("summary")
        UNUserNotificationCenter.current().removePendingNotificationRequests(withIdentifiers: [Self.restAlert])
        guard #available(iOS 16.2, *) else {
            call.resolve()
            return
        }
        Task { @MainActor in
            await LiveWorkoutActivities.endAll(summary: summary)
            call.resolve()
        }
    }

    /// "Rest over" when the rest ends. Asked for once, the first time a rest runs.
    private func scheduleRestAlert(at end: Date?, next: String) {
        let center = UNUserNotificationCenter.current()
        center.removePendingNotificationRequests(withIdentifiers: [Self.restAlert])
        guard let end, end.timeIntervalSinceNow > 1 else { return }
        let schedule = {
            let content = UNMutableNotificationContent()
            content.title = "Rest over"
            content.body = "Next: \(next)"
            content.sound = .default
            let trigger = UNTimeIntervalNotificationTrigger(timeInterval: max(1, end.timeIntervalSinceNow), repeats: false)
            center.add(UNNotificationRequest(identifier: Self.restAlert, content: content, trigger: trigger))
        }
        center.getNotificationSettings { [weak self] settings in
            switch settings.authorizationStatus {
            case .authorized, .provisional, .ephemeral:
                schedule()
            case .notDetermined:
                guard let self, !self.askedForAlerts else { return }
                self.askedForAlerts = true
                center.requestAuthorization(options: [.alert, .sound]) { granted, _ in
                    if granted { schedule() }
                }
            default:
                break
            }
        }
    }
}
