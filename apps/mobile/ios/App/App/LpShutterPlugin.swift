import AVFoundation
import AVKit
import Capacitor
import MediaPlayer
import UIKit

/// The volume buttons (and, where iOS lets the app have it, the iPhone 16 Camera Control) as the
/// camera's shutter, while one of the app's cameras is open (`lib/hardware-shutter.ts`).
///
/// iOS gives apps no volume-button events. As camera apps do, this watches the output volume and
/// puts it back after each press, through a hidden `MPVolumeView` (which also keeps the system's
/// volume overlay away). At the very top or bottom a press would not change the volume, so while a
/// camera is open the volume sits at the middle; it is put back as it was when the camera closes.
/// `AVCaptureEventInteraction` (iOS 17.2) is added as well: iOS sends capture events (the Camera
/// Control among them) only to an app running its own capture session, which the web view's camera
/// is not, so it is best effort.
///
/// Registered by `MainViewController.capacitorDidLoad()`.
@objc(LpShutterPlugin)
public class LpShutterPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "LpShutterPlugin"
    public let jsName = "LpShutter"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "start", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "stop", returnType: CAPPluginReturnPromise),
    ]

    private var observation: NSKeyValueObservation?
    private var volumeView: MPVolumeView?
    private var baseline: Float = 0.5
    private var original: Float?
    private var settling = false
    private var settleTimer: Timer?
    private var interaction: UIInteraction?
    private var previousCategory: AVAudioSession.Category?

    /// Audio session calls can block for a moment (Xcode flags them on the main thread as a hang
    /// risk), so they run on their own queue; the views are added on the main thread after.
    private let audioQueue = DispatchQueue(label: "one.lifeportal.shutter.audio")

    @objc func start(_ call: CAPPluginCall) {
        print("[LpShutter] start called")
        audioQueue.async {
            let session = AVAudioSession.sharedInstance()
            // The post camera keeps the microphone open (muted) so a hold records at once: WebKit
            // then owns the session, in a recording category and already active. Reconfiguring or
            // activating it from here can wait on WebKit indefinitely (no "start" ever printed), and
            // it is not needed: an active session reports the volume as it is.
            let recording = session.category == .playAndRecord || session.category == .record
            if recording {
                let now = session.outputVolume
                print("[LpShutter] start: \(session.category.rawValue), left as it is, volume \(now)")
                DispatchQueue.main.async {
                    self.begin(volume: now, swapped: nil)
                    call.resolve()
                }
                return
            }
            // The volume is reported only while the app's audio session is active. The default
            // category would stop the person's music, so that one is swapped for a mixing one (and
            // put back); any other (the web view's, while it records) is left alone.
            var swapped: AVAudioSession.Category?
            if session.category == .soloAmbient {
                swapped = session.category
                try? session.setCategory(.ambient, options: [.mixWithOthers])
            }
            try? session.setActive(true, options: [])
            let now = session.outputVolume
            print("[LpShutter] start: category \(session.category.rawValue), volume \(now)")
            DispatchQueue.main.async {
                self.begin(volume: now, swapped: swapped)
                call.resolve()
            }
        }
    }

    @objc func stop(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            self.end()
            call.resolve()
        }
    }

    private func begin(volume now: Float, swapped: AVAudioSession.Category?) {
        guard observation == nil, let view = bridge?.viewController?.view else { return }
        if previousCategory == nil { previousCategory = swapped }
        let volume = MPVolumeView(frame: CGRect(x: -2000, y: -2000, width: 10, height: 10))
        volume.alpha = 0.01
        volume.isUserInteractionEnabled = false
        view.addSubview(volume)
        volumeView = volume
        original = now
        if now <= 0.06 || now >= 0.94 {
            baseline = 0.5
            put(0.5)
        } else {
            baseline = now
        }
        observation = AVAudioSession.sharedInstance().observe(\.outputVolume, options: [.new]) { [weak self] _, change in
            let value = change.newValue ?? 0
            DispatchQueue.main.async { self?.changed(value) }
        }
        if #available(iOS 17.2, *) {
            let capture = AVCaptureEventInteraction { [weak self] event in
                if event.phase == .ended { self?.fire() }
            }
            view.addInteraction(capture)
            interaction = capture
        }
    }

    private func changed(_ value: Float) {
        print("[LpShutter] volume now \(value) (baseline \(baseline), settling \(settling))")
        // Our own putting-back reports a change too: not a press.
        if settling {
            if abs(value - baseline) < 0.01 { settling = false }
            return
        }
        if abs(value - baseline) < 0.001 { return }
        print("[LpShutter] press: volume \(value)")
        fire()
        settling = true
        settleTimer?.invalidate()
        settleTimer = Timer.scheduledTimer(withTimeInterval: 0.6, repeats: false) { [weak self] _ in self?.settling = false }
        put(baseline)
    }

    private func put(_ value: Float) {
        guard let slider = volumeView?.subviews.compactMap({ $0 as? UISlider }).first else { return }
        // The slider is ready a moment after the view is added.
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.05) { slider.value = value }
    }

    private func fire() {
        notifyListeners("shutter", data: [:])
    }

    private func end() {
        print("[LpShutter] stop")
        observation?.invalidate()
        observation = nil
        settleTimer?.invalidate()
        settling = false
        if let original { put(original) }
        original = nil
        if let previousCategory {
            audioQueue.asyncAfter(deadline: .now() + 0.35) {
                try? AVAudioSession.sharedInstance().setCategory(previousCategory)
            }
        }
        previousCategory = nil
        if let interaction, let view = bridge?.viewController?.view { view.removeInteraction(interaction) }
        interaction = nil
        let volume = volumeView
        volumeView = nil
        // After the volume has been put back through it.
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.3) { volume?.removeFromSuperview() }
    }
}
