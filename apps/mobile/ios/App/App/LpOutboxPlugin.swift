import BackgroundTasks
import Capacitor
import Foundation
import UserNotifications

/// LP-138: what waits to be sent, sent by the phone while the app is closed. The web app keeps a
/// copy of its outbox here (`lib/native-outbox.ts`: only the writes the phone may send, in order)
/// and a key tied to its sign-in, kept in the Keychain. When something waits, a background task
/// (BGTaskScheduler) is asked for with a connection; iOS decides when it runs. It trades the key
/// for a short token that may only send Training, Food and Social writes and sends each write with
/// its own `Idempotency-Key`, so the app sending it again later is answered from the server's
/// replay. A refused write stops the run, and a notification says something needs the person.
///
/// Registered by `MainViewController.capacitorDidLoad()`; the task by `AppDelegate`.
@objc(LpOutboxPlugin)
public class LpOutboxPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "LpOutboxPlugin"
    public let jsName = "LpOutbox"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "setKey", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "mirror", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "clear", returnType: CAPPluginReturnPromise),
    ]

    @objc func setKey(_ call: CAPPluginCall) {
        guard let tokenUrl = call.getString("tokenUrl"), let apiBase = call.getString("apiBase"),
              let key = call.getString("key"), let userId = call.getString("userId") else {
            call.reject("tokenUrl, apiBase, key and userId are required")
            return
        }
        LpOutboxSender.store(tokenUrl: tokenUrl, apiBase: apiBase, key: key, userId: userId)
        call.resolve()
    }

    @objc func mirror(_ call: CAPPluginCall) {
        guard let userId = call.getString("userId"), userId == LpOutboxSender.userId else {
            // Another account's key (or none yet): nothing of this one is sent in the background.
            call.resolve()
            return
        }
        let items = (call.getArray("items") as? [JSObject] ?? []).map { LpOutboxSender.plain($0) }
        LpOutboxSender.save(items)
        if !items.isEmpty { LpOutboxSender.schedule() } else { LpOutboxSender.cancel() }
        call.resolve()
    }

    @objc func clear(_ call: CAPPluginCall) {
        LpOutboxSender.forget()
        call.resolve()
    }
}

enum LpOutboxSender {
    static let task = "one.lifeportal.app.outbox"
    static let refresh = "one.lifeportal.app.outbox.refresh"
    private static let defaults = UserDefaults.standard

    static var userId: String? { defaults.string(forKey: "lp.outbox.userId") }

    static func store(tokenUrl: String, apiBase: String, key: String, userId: String) {
        defaults.set(tokenUrl, forKey: "lp.outbox.tokenUrl")
        defaults.set(apiBase, forKey: "lp.outbox.apiBase")
        defaults.set(userId, forKey: "lp.outbox.userId")
        keychainWrite(key)
    }

    static func forget() {
        for name in ["tokenUrl", "apiBase", "userId"] { defaults.removeObject(forKey: "lp.outbox.\(name)") }
        keychainRemove()
        try? FileManager.default.removeItem(at: file)
        cancel()
    }

    /// A Capacitor object to plain Foundation values, for JSONSerialization.
    static func plain(_ value: JSValue) -> Any {
        if let object = value as? JSObject {
            var out: [String: Any] = [:]
            for (name, inner) in object { out[name] = plain(inner) }
            return out
        }
        if let array = value as? JSArray { return array.map { plain($0) } }
        return value
    }

    static func plain(_ object: JSObject) -> [String: Any] {
        plain(object as JSValue) as? [String: Any] ?? [:]
    }

    private static var file: URL {
        let folder = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
        try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        return folder.appendingPathComponent("lp-outbox.json")
    }

    static func save(_ items: [[String: Any]]) {
        guard let data = try? JSONSerialization.data(withJSONObject: items) else { return }
        try? data.write(to: file, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
    }

    static func load() -> [[String: Any]] {
        guard let data = try? Data(contentsOf: file) else { return [] }
        return (try? JSONSerialization.jsonObject(with: data)) as? [[String: Any]] ?? []
    }

    /// At launch, before it ends (`AppDelegate`).
    static func register() {
        BGTaskScheduler.shared.register(forTaskWithIdentifier: task, using: nil) { task in run(task) }
        BGTaskScheduler.shared.register(forTaskWithIdentifier: refresh, using: nil) { task in run(task) }
    }

    /// Both kinds: iOS runs a processing task with a connection (often while charging) and a
    /// refresh task now and then; whichever comes first sends.
    static func schedule() {
        let processing = BGProcessingTaskRequest(identifier: task)
        processing.requiresNetworkConnectivity = true
        try? BGTaskScheduler.shared.submit(processing)
        let refreshing = BGAppRefreshTaskRequest(identifier: refresh)
        refreshing.earliestBeginDate = Date(timeIntervalSinceNow: 15 * 60)
        try? BGTaskScheduler.shared.submit(refreshing)
    }

    static func cancel() {
        BGTaskScheduler.shared.cancel(taskRequestWithIdentifier: task)
        BGTaskScheduler.shared.cancel(taskRequestWithIdentifier: refresh)
    }

    private static func run(_ task: BGTask) {
        let work = Task {
            let done = await send()
            if !done { schedule() }
            task.setTaskCompleted(success: done)
        }
        task.expirationHandler = {
            work.cancel()
            schedule()
        }
    }

    enum TokenAnswer {
        case token(String, apiBase: String)
        /// No key on this phone, or the key was refused (signed out): nothing can be sent.
        case none
        /// No answer (offline) or a server error: try later.
        case later
    }

    /// Trades the key for a short token that may only send Training, Food and Social writes.
    /// Also used by the widgets' buttons (LP-143).
    static func accessToken() async -> TokenAnswer {
        guard let tokenText = defaults.string(forKey: "lp.outbox.tokenUrl"), let tokenUrl = URL(string: tokenText),
              let apiBase = defaults.string(forKey: "lp.outbox.apiBase"), let key = keychainRead() else { return .none }
        var tokenRequest = URLRequest(url: tokenUrl, timeoutInterval: 20)
        tokenRequest.httpMethod = "POST"
        tokenRequest.setValue("application/json", forHTTPHeaderField: "Content-Type")
        tokenRequest.setValue(key, forHTTPHeaderField: "x-sync-key")
        tokenRequest.httpBody = Data("{}".utf8)
        guard let (tokenData, tokenResponse) = try? await URLSession.shared.data(for: tokenRequest),
              let tokenStatus = (tokenResponse as? HTTPURLResponse)?.statusCode else { return .later }
        if tokenStatus == 401 {
            // Signed out: nothing more from here until the app gives a new key.
            keychainRemove()
            return .none
        }
        guard tokenStatus == 200,
              let token = (try? JSONSerialization.jsonObject(with: tokenData) as? [String: Any])?["accessToken"] as? String else { return .later }
        return .token(token, apiBase: apiBase)
    }

    /// True when nothing is left for later (all sent, or something needs the person).
    static func send() async -> Bool {
        var items = load()
        if items.isEmpty { return true }
        let token: String
        let apiBase: String
        switch await accessToken() {
        case .none: return true
        case .later: return false
        case let .token(value, base):
            token = value
            apiBase = base
        }

        while let item = items.first, !Task.isCancelled {
            guard let path = item["path"] as? String, let url = URL(string: apiBase + path), let id = item["id"] as? String else {
                items.removeFirst()
                continue
            }
            var request = URLRequest(url: url, timeoutInterval: 30)
            request.httpMethod = item["method"] as? String ?? "POST"
            request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
            request.setValue(id, forHTTPHeaderField: "Idempotency-Key")
            let created = (item["createdAt"] as? NSNumber)?.doubleValue ?? Date().timeIntervalSince1970 * 1000
            request.setValue(String(max(0, Int((Date().timeIntervalSince1970 * 1000 - created) / 1000))), forHTTPHeaderField: "X-Queued-Age")
            if let body = item["body"], let data = try? JSONSerialization.data(withJSONObject: body, options: [.fragmentsAllowed]) {
                request.setValue("application/json", forHTTPHeaderField: "Content-Type")
                request.httpBody = data
            }
            guard let (data, response) = try? await URLSession.shared.data(for: request),
                  let status = (response as? HTTPURLResponse)?.statusCode else { return false }
            if (200..<300).contains(status) {
                items.removeFirst()
                save(items)
                continue
            }
            let text = String(data: data, encoding: .utf8) ?? ""
            if status >= 500 || status == 408 || status == 429 || (status == 409 && text.contains("IDEMPOTENCY_IN_PROGRESS")) { return false }
            if status == 401 { return true }
            // Refused: the app's sync sheet has it, and nothing after it may overtake it.
            needsYou()
            return true
        }
        return items.isEmpty
    }

    private static func needsYou() {
        let content = UNMutableNotificationContent()
        content.title = "A change needs you"
        content.body = "Something you saved offline could not be sent. Open LifePortal to choose what to keep."
        UNUserNotificationCenter.current().add(UNNotificationRequest(identifier: "lp.outbox.refused", content: content, trigger: nil))
    }

    // The key: a generic-password item, readable after the first unlock (a background task can
    // run while the phone is locked), never synced to other devices.
    private static let account = "lp.outbox.key"

    private static func keychainWrite(_ value: String) {
        keychainRemove()
        let item: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrAccount as String: account,
            kSecValueData as String: Data(value.utf8),
            kSecAttrAccessible as String: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly,
        ]
        SecItemAdd(item as CFDictionary, nil)
    }

    private static func keychainRead() -> String? {
        let query: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrAccount as String: account,
            kSecReturnData as String: true,
            kSecMatchLimit as String: kSecMatchLimitOne,
        ]
        var result: AnyObject?
        guard SecItemCopyMatching(query as CFDictionary, &result) == errSecSuccess, let data = result as? Data else { return nil }
        return String(data: data, encoding: .utf8)
    }

    private static func keychainRemove() {
        let query: [String: Any] = [kSecClass as String: kSecClassGenericPassword, kSecAttrAccount as String: account]
        SecItemDelete(query as CFDictionary)
    }
}
