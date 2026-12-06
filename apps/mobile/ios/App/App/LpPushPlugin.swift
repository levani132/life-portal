import Capacitor
import CryptoKit
import UIKit
import UserNotifications

/// LP-186: the iPhone app's notifications, straight from our server through Apple's push service
/// (APNs). The same interface as Android's `LpPush` (`lib/native-push.ts`): the page asks from a
/// tap (`register`), sends the token to the API (`/notifications/devices/native`, platform `apns`),
/// and hears `token` when Apple gives a new one and `tap` when a notification is opened.
///
/// iOS draws the notifications itself from the push's `aps` part, so they show whether or not the
/// app runs. A message's notification has a Reply action ("message" category), sent from here with
/// the stored sign-in (`LpOutboxSender.accessToken()`), like the widgets' quick log.
///
/// Registered by `MainViewController.capacitorDidLoad()`; `LpPushCenter` is started by the app
/// delegate, which hands it the token Apple answers.
@objc(LpPushPlugin)
public class LpPushPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "LpPushPlugin"
    public let jsName = "LpPush"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "status", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "register", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "token", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "unregister", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "clear", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "badge", returnType: CAPPluginReturnPromise),
    ]

    override public func load() {
        LpPushCenter.shared.plugin = self
        // Opened from a notification while the page was not listening yet.
        if let url = LpPushCenter.shared.takePendingTap() { tapped(url) }
    }

    func tapped(_ url: String) {
        // Kept until the page listens, when the tap is what started the app.
        notifyListeners("tap", data: ["url": url], retainUntilConsumed: true)
    }

    func newToken(_ token: String) {
        notifyListeners("token", data: ["token": token, "sandbox": LpPushCenter.sandbox])
    }

    @objc func status(_ call: CAPPluginCall) {
        LpPushCenter.permission { permission in
            call.resolve(["configured": true, "permission": permission])
        }
    }

    /// From a tap: asks for the permission if needed, then answers the token.
    @objc func register(_ call: CAPPluginCall) {
        UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound, .badge]) { _, _ in
            LpPushCenter.permission { permission in
                guard permission == "granted" else { return call.resolve(["permission": permission]) }
                LpPushCenter.shared.fetchToken { token in
                    call.resolve(Self.answer(permission, token))
                }
            }
        }
    }

    /// On every start: the current token if notifications are allowed; never asks.
    @objc func token(_ call: CAPPluginCall) {
        LpPushCenter.permission { permission in
            guard permission == "granted" else { return call.resolve(["permission": permission]) }
            LpPushCenter.shared.fetchToken { token in
                call.resolve(Self.answer(permission, token))
            }
        }
    }

    /// Sign-out: no more notifications for this account, and none of its old ones or its icon
    /// number left on the phone for whoever signs in next.
    @objc func unregister(_ call: CAPPluginCall) {
        let center = UNUserNotificationCenter.current()
        center.removeAllDeliveredNotifications()
        DispatchQueue.main.async {
            UIApplication.shared.unregisterForRemoteNotifications()
            LpPushCenter.shared.forget()
            if #available(iOS 16.0, *) {
                center.setBadgeCount(0) { _ in DispatchQueue.main.async { call.resolve() } }
            } else {
                UIApplication.shared.applicationIconBadgeNumber = 0
                call.resolve()
            }
        }
    }

    /// What the notification was about is open on screen: its notification goes.
    @objc func clear(_ call: CAPPluginCall) {
        guard let tag = call.getString("tag") else { return call.resolve() }
        UNUserNotificationCenter.current().removeDeliveredNotifications(withIdentifiers: [LpPushCenter.collapseId(tag)])
        call.resolve()
    }

    /// The icon's number, as the page counts it (unread Activity and messages).
    @objc func badge(_ call: CAPPluginCall) {
        let count = max(0, call.getInt("count") ?? 0)
        if #available(iOS 16.0, *) {
            UNUserNotificationCenter.current().setBadgeCount(count) { _ in call.resolve() }
        } else {
            DispatchQueue.main.async {
                UIApplication.shared.applicationIconBadgeNumber = count
                call.resolve()
            }
        }
    }

    private static func answer(_ permission: String, _ token: String?) -> [String: Any] {
        var out: [String: Any] = ["permission": permission, "sandbox": LpPushCenter.sandbox]
        if let token { out["token"] = token }
        return out
    }
}

/// The app-wide half: Apple's token, the notification centre's delegate (taps, Reply, what shows
/// while the app is open) and the Reply category.
final class LpPushCenter: NSObject, UNUserNotificationCenterDelegate {
    static let shared = LpPushCenter()

    /// A build from Xcode gets its token from Apple's development push service; TestFlight and the
    /// App Store from production. The server sends to the one this says.
    #if DEBUG
    static let sandbox = true
    #else
    static let sandbox = false
    #endif

    weak var plugin: LpPushPlugin?
    private var pendingTap: String?
    private var waiting: [UUID: (String?) -> Void] = [:]
    private let tokenKey = "lp.push.apnsToken"

    /// At launch, before anything can be tapped. Capacitor must not take the delegate back
    /// (`ios.handleApplicationNotifications: false` in capacitor.config.ts).
    func start() {
        let center = UNUserNotificationCenter.current()
        center.delegate = self
        let reply = UNTextInputNotificationAction(identifier: "reply", title: "Reply", options: [], textInputButtonTitle: "Send", textInputPlaceholder: "Message")
        center.setNotificationCategories([UNNotificationCategory(identifier: "message", actions: [reply], intentIdentifiers: [], options: [])])
    }

    static func permission(_ done: @escaping (String) -> Void) {
        UNUserNotificationCenter.current().getNotificationSettings { settings in
            switch settings.authorizationStatus {
            case .authorized, .provisional, .ephemeral: done("granted")
            case .denied: done("denied")
            default: done("prompt")
            }
        }
    }

    /// Asks Apple for this phone's token; the app delegate answers through `registered`/`failed`.
    func fetchToken(_ done: @escaping (String?) -> Void) {
        DispatchQueue.main.async {
            let id = UUID()
            self.waiting[id] = done
            UIApplication.shared.registerForRemoteNotifications()
            // Without a connection Apple may never answer: this caller gives up after a while.
            DispatchQueue.main.asyncAfter(deadline: .now() + 20) {
                self.waiting.removeValue(forKey: id)?(nil)
            }
        }
    }

    func registered(_ data: Data) {
        let token = data.map { String(format: "%02x", $0) }.joined()
        let defaults = UserDefaults.standard
        let previous = defaults.string(forKey: tokenKey)
        defaults.set(token, forKey: tokenKey)
        answer(token)
        if let previous, previous != token { plugin?.newToken(token) }
    }

    func failed() {
        answer(nil)
    }

    func forget() {
        UserDefaults.standard.removeObject(forKey: tokenKey)
    }

    private func answer(_ token: String?) {
        DispatchQueue.main.async {
            let callbacks = self.waiting.values
            self.waiting = [:]
            callbacks.forEach { $0(token) }
        }
    }

    func takePendingTap() -> String? {
        defer { pendingTap = nil }
        return pendingTap
    }

    /// The identifier the server gives a notification (`apnsCollapseId` in push-sender.ts): the tag
    /// when it fits 64 bytes, else the first 32 characters of its SHA-256 in base64url.
    static func collapseId(_ tag: String) -> String {
        if tag.utf8.count <= 64 { return tag }
        let digest = Data(SHA256.hash(data: Data(tag.utf8))).base64EncodedString()
            .replacingOccurrences(of: "+", with: "-").replacingOccurrences(of: "/", with: "_").replacingOccurrences(of: "=", with: "")
        return String(digest.prefix(32))
    }

    // MARK: UNUserNotificationCenterDelegate

    /// While the app is open: our server's notifications show as a banner (the server already
    /// skips a chat that is on screen); the app's own reminders keep showing only in the background.
    func userNotificationCenter(_ center: UNUserNotificationCenter, willPresent notification: UNNotification, withCompletionHandler completionHandler: @escaping (UNNotificationPresentationOptions) -> Void) {
        if notification.request.trigger is UNPushNotificationTrigger {
            completionHandler([.banner, .list, .sound])
        } else {
            completionHandler([])
        }
    }

    func userNotificationCenter(_ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse, withCompletionHandler completionHandler: @escaping () -> Void) {
        let info = response.notification.request.content.userInfo
        if response.actionIdentifier == "reply", let input = response as? UNTextInputNotificationResponse,
           let conversation = info["replyTo"] as? String {
            Task {
                await Self.reply(input.userText, to: conversation)
                // UIKit asserts that this runs on the main thread (LP-214: answering from the
                // Task's background thread crashed the app right after the reply was sent).
                DispatchQueue.main.async { completionHandler() }
            }
            return
        }
        if response.actionIdentifier == UNNotificationDefaultActionIdentifier, let url = info["url"] as? String,
           url.hasPrefix("/"), !url.hasPrefix("//") {
            DispatchQueue.main.async {
                if let plugin = self.plugin { plugin.tapped(url) } else { self.pendingTap = url }
            }
        }
        completionHandler()
    }

    /// Reply from the notification: sent as the signed-in person, once (an idempotency key).
    private static func reply(_ text: String, to conversation: String) async {
        let body = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !body.isEmpty, conversation.range(of: "^[0-9a-f]{24}$", options: .regularExpression) != nil,
              case let .token(token, apiBase) = await LpOutboxSender.accessToken(),
              let url = URL(string: "\(apiBase)/messages/conversations/\(conversation)/messages") else { return }
        let requestId = UUID().uuidString.lowercased()
        var request = URLRequest(url: url, timeoutInterval: 20)
        request.httpMethod = "POST"
        request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.setValue("reply-\(requestId)", forHTTPHeaderField: "Idempotency-Key")
        request.httpBody = try? JSONSerialization.data(withJSONObject: ["requestId": requestId, "text": String(body.prefix(2000))])
        _ = try? await URLSession.shared.data(for: request)
    }
}
