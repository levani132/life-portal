import AVFoundation
import AVKit
import Capacitor
import PhotosUI
import UIKit
import UniformTypeIdentifiers

/// LP-179: the progress-photo camera, native. The web camera grabbed a frame from a video stream
/// (about video quality, no focus or exposure for a still); this takes a real photo with the
/// phone's own processing, focuses where tapped, zooms with a pinch, and takes the shot from the
/// volume buttons and, on iPhone 16 and later, the Camera Control (iOS sends those to an app only
/// while its own capture session runs). The web still decides what shows: the angle's name and
/// hint, the last photo as a guide or the example outline, and the timer.
///
/// `capture(options)` resolves with `{result: "photo", dataUrl}` (a JPEG, at most 2400 px on its
/// long edge, never mirrored), `{result: "cancel"}` or `{result: "denied"}`. A photo chosen from
/// the library in the camera comes back the same way. Registered by
/// `MainViewController.capacitorDidLoad()`.
@objc(LpCameraPlugin)
public class LpCameraPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "LpCameraPlugin"
    public let jsName = "LpCamera"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "capture", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "pickPhotos", returnType: CAPPluginReturnPromise),
    ]

    private var picker: LpPhotoPicker?

    /// LP-180: the photo library straight away (PHPicker: no permission, no "Take Photo / Choose
    /// Files" menu), for the camera's glass library button. `{photos: [dataUrl]}`, JPEG, at most
    /// 2400 px on the long edge; none when the person cancels.
    @objc func pickPhotos(_ call: CAPPluginCall) {
        let limit = max(1, min(call.getInt("limit") ?? 1, 16))
        let videos = call.getBool("videos") ?? false
        DispatchQueue.main.async {
            var configuration = PHPickerConfiguration()
            configuration.filter = videos ? .any(of: [.images, .videos]) : .images
            configuration.selectionLimit = limit
            // The original file for a video, not a re-encoded copy.
            configuration.preferredAssetRepresentationMode = .current
            let controller = PHPickerViewController(configuration: configuration)
            let picker = LpPhotoPicker { items in
                call.resolve(["photos": items.compactMap { $0["dataUrl"] }, "items": items])
                self.picker = nil
            }
            self.picker = picker
            controller.delegate = picker
            self.bridge?.viewController?.present(controller, animated: true)
        }
    }

    @objc func capture(_ call: CAPPluginCall) {
        let options = LpCameraOptions(
            title: call.getString("title") ?? "",
            hint: call.getString("hint") ?? "",
            guideUrl: call.getString("guideUrl"),
            overlay: call.getString("overlay"),
            front: (call.getString("facing") ?? "user") == "user",
            timer: call.getInt("timer") ?? 3,
            guideOpacity: CGFloat(call.getFloat("guideOpacity") ?? 0.35)
        )
        AVCaptureDevice.requestAccess(for: .video) { granted in
            DispatchQueue.main.async {
                guard granted else {
                    call.resolve(["result": "denied"])
                    return
                }
                let controller = LpCameraViewController(options: options) { result in call.resolve(result) }
                controller.modalPresentationStyle = .fullScreen
                self.bridge?.viewController?.present(controller, animated: true)
            }
        }
    }
}

struct LpCameraOptions {
    let title: String
    let hint: String
    let guideUrl: String?
    let overlay: String?
    var front: Bool
    var timer: Int
    var guideOpacity: CGFloat
}

/// Longest edge of the photo handed back: plenty for a progress photo, small enough for the bridge.
private let maxEdge: CGFloat = 2400

final class LpCameraViewController: UIViewController, AVCapturePhotoCaptureDelegate, PHPickerViewControllerDelegate {
    private var options: LpCameraOptions
    private let completion: ([String: Any]) -> Void
    private var finished = false

    private let session = AVCaptureSession()
    private let sessionQueue = DispatchQueue(label: "one.lifeportal.camera")
    private let photoOutput = AVCapturePhotoOutput()
    private var input: AVCaptureDeviceInput?
    private lazy var preview = AVCaptureVideoPreviewLayer(session: session)

    private let previewView = UIView()
    private let guideView = UIImageView()
    private let outlineView = UIImageView()
    private let countLabel = UILabel()
    private let hintLabel = UILabel()
    private let shutter = UIButton(type: .custom)
    private let timerButton = UIButton(type: .system)
    private let slider = UISlider()
    private var counting: Timer?
    private var startZoom: CGFloat = 1

    init(options: LpCameraOptions, completion: @escaping ([String: Any]) -> Void) {
        self.options = options
        self.completion = completion
        super.init(nibName: nil, bundle: nil)
    }

    required init?(coder: NSCoder) { fatalError("init(coder:) is not used") }

    override var prefersStatusBarHidden: Bool { true }
    // LP-209: upright on a phone; an iPad keeps whatever way it is held (it may share the screen).
    override var supportedInterfaceOrientations: UIInterfaceOrientationMask { UIDevice.current.userInterfaceIdiom == .pad ? .all : .portrait }
    /// LP-209: how the picture is turned to match the screen; read on the main thread.
    private var rotation: CGFloat = 90

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .black
        layout()
        loadGuide()
        sessionQueue.async { self.configure(front: self.options.front) }
        // The volume buttons and the Camera Control take the photo while this camera runs.
        if #available(iOS 17.2, *) {
            let interaction = AVCaptureEventInteraction { [weak self] event in
                if event.phase == .ended { self?.shoot() }
            }
            view.addInteraction(interaction)
        }
    }

    override func viewDidLayoutSubviews() {
        super.viewDidLayoutSubviews()
        preview.frame = previewView.bounds
        let angle = LpCameraRotation.angle(in: view)
        LpCameraRotation.apply(angle, to: preview.connection)
        guard angle != rotation else { return }
        rotation = angle
        sessionQueue.async { LpCameraRotation.apply(angle, to: self.photoOutput.connection(with: .video)) }
    }

    override func viewWillDisappear(_ animated: Bool) {
        super.viewWillDisappear(animated)
        counting?.invalidate()
        sessionQueue.async { if self.session.isRunning { self.session.stopRunning() } }
    }

    // MARK: Camera

    private func configure(front: Bool) {
        session.beginConfiguration()
        session.sessionPreset = .photo
        if let current = input { session.removeInput(current) }
        let position: AVCaptureDevice.Position = front ? .front : .back
        let device = AVCaptureDevice.default(.builtInWideAngleCamera, for: .video, position: position)
        if let device, let added = try? AVCaptureDeviceInput(device: device), session.canAddInput(added) {
            session.addInput(added)
            input = added
        }
        if !session.outputs.contains(photoOutput), session.canAddOutput(photoOutput) {
            session.addOutput(photoOutput)
            photoOutput.maxPhotoQualityPrioritization = .quality
        }
        if let connection = photoOutput.connection(with: .video) {
            // The camera's own picture, as the person is seen by others: never mirrored.
            if connection.isVideoMirroringSupported {
                connection.automaticallyAdjustsVideoMirroring = false
                connection.isVideoMirrored = false
            }
            LpCameraRotation.apply(rotation, to: connection)
        }
        session.commitConfiguration()
        if !session.isRunning { session.startRunning() }
        DispatchQueue.main.async {
            // The last photo guides the same way the preview is shown: mirrored for the front camera.
            self.guideView.transform = front ? CGAffineTransform(scaleX: -1, y: 1) : .identity
        }
    }

    @objc private func flip() {
        options.front.toggle()
        let front = options.front
        sessionQueue.async { self.configure(front: front) }
    }

    @objc private func focus(_ gesture: UITapGestureRecognizer) {
        let point = preview.captureDevicePointConverted(fromLayerPoint: gesture.location(in: previewView))
        sessionQueue.async {
            guard let device = self.input?.device, (try? device.lockForConfiguration()) != nil else { return }
            if device.isFocusPointOfInterestSupported {
                device.focusPointOfInterest = point
                device.focusMode = .autoFocus
            }
            if device.isExposurePointOfInterestSupported {
                device.exposurePointOfInterest = point
                device.exposureMode = .autoExpose
            }
            device.unlockForConfiguration()
        }
    }

    @objc private func zoom(_ gesture: UIPinchGestureRecognizer) {
        guard let device = input?.device else { return }
        if gesture.state == .began { startZoom = device.videoZoomFactor }
        let factor = min(max(startZoom * gesture.scale, 1), min(device.activeFormat.videoMaxZoomFactor, 5))
        sessionQueue.async {
            guard (try? device.lockForConfiguration()) != nil else { return }
            device.videoZoomFactor = factor
            device.unlockForConfiguration()
        }
    }

    // MARK: Taking the photo

    @objc private func shoot() {
        guard counting == nil, !finished else { return }
        if options.timer <= 0 { return take() }
        var left = options.timer
        countLabel.text = "\(left)"
        countLabel.isHidden = false
        shutter.isEnabled = false
        counting = Timer.scheduledTimer(withTimeInterval: 1, repeats: true) { [weak self] timer in
            guard let self else { return timer.invalidate() }
            left -= 1
            if left <= 0 {
                timer.invalidate()
                self.counting = nil
                self.countLabel.isHidden = true
                self.take()
            } else {
                self.countLabel.text = "\(left)"
            }
        }
    }

    private func take() {
        UIImpactFeedbackGenerator(style: .medium).impactOccurred()
        shutter.isEnabled = false
        let settings = AVCapturePhotoSettings(format: [AVVideoCodecKey: AVVideoCodecType.jpeg])
        settings.photoQualityPrioritization = .quality
        sessionQueue.async { self.photoOutput.capturePhoto(with: settings, delegate: self) }
    }

    func photoOutput(_ output: AVCapturePhotoOutput, didFinishProcessingPhoto photo: AVCapturePhoto, error: Error?) {
        guard error == nil, let data = photo.fileDataRepresentation(), let image = UIImage(data: data) else {
            DispatchQueue.main.async { self.shutter.isEnabled = true }
            return
        }
        hand(image)
    }

    /// The photo as a JPEG data URL, upright, at most `maxEdge` on its long side.
    private func hand(_ image: UIImage) {
        let size = image.size
        let scale = min(1, maxEdge / max(size.width, size.height))
        let target = CGSize(width: (size.width * scale).rounded(), height: (size.height * scale).rounded())
        let format = UIGraphicsImageRendererFormat()
        format.scale = 1
        let drawn = UIGraphicsImageRenderer(size: target, format: format).image { _ in image.draw(in: CGRect(origin: .zero, size: target)) }
        guard let jpeg = drawn.jpegData(compressionQuality: 0.9) else { return }
        finish(["result": "photo", "dataUrl": "data:image/jpeg;base64,\(jpeg.base64EncodedString())"])
    }

    private func finish(_ result: [String: Any]) {
        DispatchQueue.main.async {
            guard !self.finished else { return }
            self.finished = true
            self.counting?.invalidate()
            self.dismiss(animated: true) { self.completion(result) }
        }
    }

    @objc private func close() { finish(["result": "cancel"]) }

    // MARK: Library

    @objc private func library() {
        var configuration = PHPickerConfiguration()
        configuration.filter = .images
        configuration.selectionLimit = 1
        let picker = PHPickerViewController(configuration: configuration)
        picker.delegate = self
        present(picker, animated: true)
    }

    func picker(_ picker: PHPickerViewController, didFinishPicking results: [PHPickerResult]) {
        picker.dismiss(animated: true)
        guard let provider = results.first?.itemProvider, provider.canLoadObject(ofClass: UIImage.self) else { return }
        provider.loadObject(ofClass: UIImage.self) { [weak self] object, _ in
            guard let image = object as? UIImage else { return }
            self?.hand(image)
        }
    }

    // MARK: Guide

    private func loadGuide() {
        if let overlay = options.overlay, let data = Data(base64Encoded: overlay.components(separatedBy: ",").last ?? "") {
            outlineView.image = UIImage(data: data)
        }
        guard let address = options.guideUrl, let url = URL(string: address), url.scheme == "https" else {
            slider.isHidden = true
            return
        }
        URLSession.shared.dataTask(with: url) { [weak self] data, _, _ in
            guard let data, let image = UIImage(data: data) else { return }
            DispatchQueue.main.async {
                self?.guideView.image = image
                // The last photo is the guide; the example outline is only for a first photo.
                self?.outlineView.isHidden = true
                self?.hintLabel.text = "Line yourself up with your last photo."
                self?.slider.isHidden = false
            }
        }.resume()
    }

    @objc private func guideStrength() { guideView.alpha = CGFloat(slider.value) }

    @objc private func cycleTimer() {
        options.timer = options.timer == 0 ? 3 : options.timer == 3 ? 10 : 0
        updateTimerButton()
    }

    private func updateTimerButton() {
        timerButton.setTitle(options.timer == 0 ? " Off" : " \(options.timer)s", for: .normal)
        timerButton.accessibilityLabel = options.timer == 0 ? "Timer off" : "Timer \(options.timer) seconds"
    }

    // MARK: Layout

    private func roundButton(_ symbol: String, _ label: String, _ action: Selector) -> UIButton {
        let button = UIButton(type: .system)
        button.setImage(UIImage(systemName: symbol, withConfiguration: UIImage.SymbolConfiguration(pointSize: 18, weight: .semibold)), for: .normal)
        button.tintColor = .white
        button.backgroundColor = UIColor.white.withAlphaComponent(0.18)
        button.layer.cornerRadius = 22
        button.accessibilityLabel = label
        button.addTarget(self, action: action, for: .touchUpInside)
        button.translatesAutoresizingMaskIntoConstraints = false
        NSLayoutConstraint.activate([button.widthAnchor.constraint(equalToConstant: 44), button.heightAnchor.constraint(equalToConstant: 44)])
        return button
    }

    private func layout() {
        previewView.translatesAutoresizingMaskIntoConstraints = false
        previewView.clipsToBounds = true
        preview.videoGravity = .resizeAspectFill
        previewView.layer.addSublayer(preview)
        previewView.addGestureRecognizer(UITapGestureRecognizer(target: self, action: #selector(focus(_:))))
        previewView.addGestureRecognizer(UIPinchGestureRecognizer(target: self, action: #selector(zoom(_:))))
        view.addSubview(previewView)

        for overlay in [guideView, outlineView] {
            overlay.translatesAutoresizingMaskIntoConstraints = false
            overlay.isUserInteractionEnabled = false
            previewView.addSubview(overlay)
            NSLayoutConstraint.activate([
                overlay.leadingAnchor.constraint(equalTo: previewView.leadingAnchor),
                overlay.trailingAnchor.constraint(equalTo: previewView.trailingAnchor),
                overlay.topAnchor.constraint(equalTo: previewView.topAnchor),
                overlay.bottomAnchor.constraint(equalTo: previewView.bottomAnchor),
            ])
        }
        guideView.contentMode = .scaleAspectFill
        guideView.clipsToBounds = true
        guideView.alpha = options.guideOpacity
        outlineView.contentMode = .scaleAspectFit
        outlineView.alpha = 0.85

        let closeButton = roundButton("xmark", "Close the camera", #selector(close))
        let flipButton = roundButton("arrow.triangle.2.circlepath.camera", "Flip the camera", #selector(flip))
        let title = UILabel()
        title.text = options.title
        title.textColor = .white
        title.font = .systemFont(ofSize: 15, weight: .semibold)
        title.textAlignment = .center
        let top = UIStackView(arrangedSubviews: [closeButton, title, flipButton])
        top.axis = .horizontal
        top.alignment = .center
        top.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(top)

        hintLabel.text = options.hint
        hintLabel.textColor = UIColor.white.withAlphaComponent(0.9)
        hintLabel.font = .systemFont(ofSize: 13)
        hintLabel.numberOfLines = 2
        hintLabel.textAlignment = .center
        hintLabel.layer.shadowColor = UIColor.black.cgColor
        hintLabel.layer.shadowOpacity = 0.6
        hintLabel.layer.shadowRadius = 3
        hintLabel.layer.shadowOffset = .zero
        hintLabel.translatesAutoresizingMaskIntoConstraints = false
        previewView.addSubview(hintLabel)

        countLabel.isHidden = true
        countLabel.textColor = .white
        countLabel.font = .systemFont(ofSize: 110, weight: .bold)
        countLabel.textAlignment = .center
        countLabel.translatesAutoresizingMaskIntoConstraints = false
        previewView.addSubview(countLabel)

        slider.minimumValue = 0
        slider.maximumValue = 0.7
        slider.value = Float(options.guideOpacity)
        slider.isHidden = true
        slider.minimumTrackTintColor = .white
        slider.accessibilityLabel = "How strongly the last photo shows"
        slider.addTarget(self, action: #selector(guideStrength), for: .valueChanged)
        slider.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(slider)

        let libraryButton = roundButton("photo.on.rectangle", "Choose from your photos", #selector(library))
        shutter.translatesAutoresizingMaskIntoConstraints = false
        shutter.backgroundColor = UIColor.white.withAlphaComponent(0.3)
        shutter.layer.cornerRadius = 34
        shutter.layer.borderWidth = 5
        shutter.layer.borderColor = UIColor.white.cgColor
        shutter.accessibilityLabel = "Take the photo"
        shutter.addTarget(self, action: #selector(shoot), for: .touchUpInside)
        timerButton.setImage(UIImage(systemName: "timer"), for: .normal)
        timerButton.tintColor = .white
        timerButton.titleLabel?.font = .systemFont(ofSize: 13, weight: .semibold)
        timerButton.backgroundColor = UIColor.white.withAlphaComponent(0.18)
        timerButton.layer.cornerRadius = 22
        timerButton.contentEdgeInsets = UIEdgeInsets(top: 0, left: 12, bottom: 0, right: 12)
        timerButton.addTarget(self, action: #selector(cycleTimer), for: .touchUpInside)
        timerButton.translatesAutoresizingMaskIntoConstraints = false
        updateTimerButton()
        let bottom = UIStackView(arrangedSubviews: [libraryButton, shutter, timerButton])
        bottom.axis = .horizontal
        bottom.alignment = .center
        bottom.distribution = .equalCentering
        bottom.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(bottom)

        let safe = view.safeAreaLayoutGuide
        NSLayoutConstraint.activate([
            top.topAnchor.constraint(equalTo: safe.topAnchor, constant: 8),
            top.leadingAnchor.constraint(equalTo: view.leadingAnchor, constant: 16),
            top.trailingAnchor.constraint(equalTo: view.trailingAnchor, constant: -16),
            previewView.topAnchor.constraint(equalTo: top.bottomAnchor, constant: 8),
            previewView.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            previewView.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            previewView.bottomAnchor.constraint(equalTo: slider.topAnchor, constant: -10),
            hintLabel.leadingAnchor.constraint(equalTo: previewView.leadingAnchor, constant: 16),
            hintLabel.trailingAnchor.constraint(equalTo: previewView.trailingAnchor, constant: -16),
            hintLabel.bottomAnchor.constraint(equalTo: previewView.bottomAnchor, constant: -12),
            countLabel.centerXAnchor.constraint(equalTo: previewView.centerXAnchor),
            countLabel.centerYAnchor.constraint(equalTo: previewView.centerYAnchor),
            slider.leadingAnchor.constraint(equalTo: view.leadingAnchor, constant: 24),
            slider.trailingAnchor.constraint(equalTo: view.trailingAnchor, constant: -24),
            slider.bottomAnchor.constraint(equalTo: bottom.topAnchor, constant: -12),
            bottom.leadingAnchor.constraint(equalTo: view.leadingAnchor, constant: 24),
            bottom.trailingAnchor.constraint(equalTo: view.trailingAnchor, constant: -24),
            bottom.bottomAnchor.constraint(equalTo: safe.bottomAnchor, constant: -12),
            shutter.widthAnchor.constraint(equalToConstant: 68),
            shutter.heightAnchor.constraint(equalToConstant: 68),
            timerButton.heightAnchor.constraint(equalToConstant: 44),
        ])
    }
}

/// LP-180: collects the chosen photos as JPEG data URLs and (LP-181) videos as files the page reads
/// through Capacitor's file address (too large to send over the bridge as text), in the order
/// picked. A video is copied out of the picker's temporary file, which is gone after the callback.
final class LpPhotoPicker: NSObject, PHPickerViewControllerDelegate {
    private let done: ([[String: String]]) -> Void

    init(done: @escaping ([[String: String]]) -> Void) {
        self.done = done
    }

    func picker(_ picker: PHPickerViewController, didFinishPicking results: [PHPickerResult]) {
        picker.dismiss(animated: true)
        if results.isEmpty { return done([]) }
        LpPhotoPicker.clearOldVideos()
        var items = [[String: String]?](repeating: nil, count: results.count)
        let lock = NSLock()
        let group = DispatchGroup()
        for (index, result) in results.enumerated() {
            let provider = result.itemProvider
            group.enter()
            let store: ([String: String]?) -> Void = { item in
                lock.lock()
                items[index] = item
                lock.unlock()
                group.leave()
            }
            if provider.hasItemConformingToTypeIdentifier(UTType.movie.identifier) {
                provider.loadFileRepresentation(forTypeIdentifier: UTType.movie.identifier) { url, _ in
                    guard let url else { return store(nil) }
                    let ext = url.pathExtension.isEmpty ? "mov" : url.pathExtension.lowercased()
                    let copy = FileManager.default.temporaryDirectory.appendingPathComponent("lp-picked-\(UUID().uuidString).\(ext)")
                    do {
                        try FileManager.default.copyItem(at: url, to: copy)
                        store(["kind": "video", "path": copy.absoluteString, "type": ext == "mp4" || ext == "m4v" ? "video/mp4" : "video/quicktime"])
                    } catch {
                        store(nil)
                    }
                }
            } else if provider.canLoadObject(ofClass: UIImage.self) {
                provider.loadObject(ofClass: UIImage.self) { object, _ in
                    let encoded = (object as? UIImage).flatMap(LpPhotoPicker.jpeg)
                    store(encoded.map { ["kind": "image", "dataUrl": $0] })
                }
            } else {
                store(nil)
            }
        }
        group.notify(queue: .main) { self.done(items.compactMap { $0 }) }
    }

    /// Videos handed to the page earlier: read by now, so not kept.
    private static func clearOldVideos() {
        let folder = FileManager.default.temporaryDirectory
        let names = (try? FileManager.default.contentsOfDirectory(atPath: folder.path)) ?? []
        for name in names where name.hasPrefix("lp-picked-") {
            try? FileManager.default.removeItem(at: folder.appendingPathComponent(name))
        }
    }

    static func jpeg(_ image: UIImage) -> String? {
        let size = image.size
        let scale = min(1, maxEdge / max(size.width, size.height))
        let target = CGSize(width: (size.width * scale).rounded(), height: (size.height * scale).rounded())
        let format = UIGraphicsImageRendererFormat()
        format.scale = 1
        let drawn = UIGraphicsImageRenderer(size: target, format: format).image { _ in image.draw(in: CGRect(origin: .zero, size: target)) }
        guard let data = drawn.jpegData(compressionQuality: 0.9) else { return nil }
        return "data:image/jpeg;base64,\(data.base64EncodedString())"
    }
}
