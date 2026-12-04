import Capacitor
import Foundation
import WidgetKit

/// LP-143: hands the widgets their numbers (`lib/native-widgets.ts`) and clears them on sign-out.
/// Registered by `MainViewController.capacitorDidLoad()`.
@objc(LpWidgetsPlugin)
public class LpWidgetsPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "LpWidgetsPlugin"
    public let jsName = "LpWidgets"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "update", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "clear", returnType: CAPPluginReturnPromise),
    ]

    @objc func update(_ call: CAPPluginCall) {
        guard let text = call.getString("snapshot"), let data = text.data(using: .utf8),
              let snapshot = try? JSONDecoder().decode(LpWidgetSnapshot.self, from: data) else {
            call.reject("A snapshot is required")
            return
        }
        if LpWidgetStore.write(snapshot) { WidgetCenter.shared.reloadAllTimelines() }
        call.resolve()
    }

    @objc func clear(_ call: CAPPluginCall) {
        LpWidgetStore.clear()
        WidgetCenter.shared.reloadAllTimelines()
        call.resolve()
    }
}
