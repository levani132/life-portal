import Capacitor
import Foundation
import WidgetKit

/// LP-143: hands the widgets their numbers (`lib/native-widgets.ts`) and clears them on sign-out.
/// Also tells the page when a food was logged from a widget, so it refreshes what it shows.
/// Registered by `MainViewController.capacitorDidLoad()`.
@objc(LpWidgetsPlugin)
public class LpWidgetsPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "LpWidgetsPlugin"
    public let jsName = "LpWidgets"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "update", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "clear", returnType: CAPPluginReturnPromise),
    ]

    override public func load() {
        Task { @MainActor [weak self] in
            LpQuickLog.changed = { self?.notifyListeners("widgetLogged", data: [:], retainUntilConsumed: true) }
            LpWidgetOpen.handle = { path in self?.notifyListeners("widgetOpen", data: ["path": path], retainUntilConsumed: true) }
            // A Start or + that launched the app before this page was there.
            for path in LpWidgetOpen.waiting { self?.notifyListeners("widgetOpen", data: ["path": path], retainUntilConsumed: true) }
            LpWidgetOpen.waiting = []
        }
    }

    @objc func update(_ call: CAPPluginCall) {
        guard let text = call.getString("snapshot"), let data = text.data(using: .utf8),
              let snapshot = try? JSONDecoder().decode(LpWidgetSnapshot.self, from: data) else {
            call.reject("A snapshot is required")
            return
        }
        if LpWidgetStore.write(snapshot) { WidgetCenter.shared.reloadAllTimelines() }
        // The app is open and online: anything logged from a widget that could not be sent goes now.
        Task { await LpQuickLog.retry() }
        call.resolve()
    }

    @objc func clear(_ call: CAPPluginCall) {
        LpWidgetStore.clear()
        LpQuickLog.forget()
        WidgetCenter.shared.reloadAllTimelines()
        call.resolve()
    }
}

/// LP-143: Start and + open the app at a screen; held until the page is there to go to it.
@MainActor
enum LpWidgetOpen {
    static var handle: ((String) -> Void)?
    static var waiting: [String] = []

    static func open(_ path: String) {
        // Only the app's own screens.
        guard path.hasPrefix("/"), !path.hasPrefix("//") else { return }
        if let handle { handle(path) } else { waiting.append(path) }
    }
}

/// LP-143: a food logged with one tap on the widget. Shown in the widget at once, then sent with
/// the phone's background key (`LpOutboxSender.accessToken`, which may only write Food, Training
/// and Social). The meal carries its own id and idempotency key, so one that could not be sent is
/// kept and sent again (when the app opens, or on the next tap) without ever being logged twice.
enum LpQuickLog {
    private static let pendingKey = "lp.widgets.pendingLogs"
    @MainActor static var changed: (() -> Void)?

    @MainActor
    static func log(_ food: LpWidgetSnapshot.QuickFood, slot: String) async {
        let now = Date()
        let dayStartHour = LpWidgetStore.read()?.dayStartHour ?? 4
        LpWidgetStore.addLogged(food, at: now)
        WidgetCenter.shared.reloadAllTimelines()
        let body: [String: Any] = [
            "id": objectId(),
            "day": LpWidgetStore.diaryDay(now, dayStartHour: dayStartHour),
            "slot": slot,
            "foodId": food.foodId,
            "amount": food.amount,
        ]
        var pending = load()
        pending.append(["key": UUID().uuidString, "body": body])
        save(pending)
        await retry()
    }

    /// Sends what waits, oldest first; stops at the first that cannot go now.
    @MainActor
    static func retry() async {
        var pending = load()
        guard !pending.isEmpty else { return }
        guard case let .token(token, apiBase) = await LpOutboxSender.accessToken(), let url = URL(string: apiBase + "/nutrition/entries") else { return }
        var sent = false
        while let item = pending.first, let key = item["key"] as? String, let body = item["body"] as? [String: Any] {
            var request = URLRequest(url: url, timeoutInterval: 15)
            request.httpMethod = "POST"
            request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
            request.setValue(key, forHTTPHeaderField: "Idempotency-Key")
            request.httpBody = try? JSONSerialization.data(withJSONObject: body)
            guard let (_, response) = try? await URLSession.shared.data(for: request),
                  let status = (response as? HTTPURLResponse)?.statusCode else { break }
            if status >= 500 || status == 408 || status == 429 || status == 401 { break }
            // Sent, or refused for good (the food was deleted): either way it leaves the queue.
            pending.removeFirst()
            save(pending)
            sent = true
        }
        if sent { changed?() }
    }

    static func forget() {
        UserDefaults.standard.removeObject(forKey: pendingKey)
    }

    private static func load() -> [[String: Any]] {
        guard let data = UserDefaults.standard.data(forKey: pendingKey) else { return [] }
        return (try? JSONSerialization.jsonObject(with: data)) as? [[String: Any]] ?? []
    }

    private static func save(_ items: [[String: Any]]) {
        if items.isEmpty {
            forget()
        } else if let data = try? JSONSerialization.data(withJSONObject: items) {
            UserDefaults.standard.set(data, forKey: pendingKey)
        }
    }

    /// A 24-hex id like the ones the app gives meals made on the device (spec 029).
    private static func objectId() -> String {
        let seconds = String(format: "%08x", UInt32(Date().timeIntervalSince1970))
        let rest = (0..<8).map { _ in String(format: "%02x", UInt8.random(in: 0...255)) }.joined()
        return seconds + rest
    }
}
