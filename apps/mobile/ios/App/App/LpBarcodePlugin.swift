import Capacitor
import UIKit
import Vision

/// LP-150: retail barcodes read by Apple's Vision instead of the web's zxing reader: faster, and it
/// copes with low light and a moving hand. The food camera keeps its own camera on screen and hands
/// over the middle band of a frame (a JPEG, a few times a second); nothing leaves the phone.
///
/// UPC-A codes come from Vision as 13-digit EAN-13 with a leading zero; they are returned as the
/// 12 digits the web reader gives, so a food saved from one reader is found by the other.
///
/// Registered by `MainViewController.capacitorDidLoad()`.
@objc(LpBarcodePlugin)
public class LpBarcodePlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "LpBarcodePlugin"
    public let jsName = "LpBarcode"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "read", returnType: CAPPluginReturnPromise),
    ]

    private let queue = DispatchQueue(label: "one.lifeportal.barcode", qos: .userInitiated)

    @objc func read(_ call: CAPPluginCall) {
        guard let encoded = call.getString("image") else {
            call.reject("`image` is required.")
            return
        }
        queue.async {
            let base64 = encoded.components(separatedBy: ",").last ?? encoded
            guard let data = Data(base64Encoded: base64), let image = UIImage(data: data)?.cgImage else {
                call.resolve(["codes": []])
                return
            }
            let request = VNDetectBarcodesRequest()
            request.symbologies = [.ean13, .ean8, .upce]
            let handler = VNImageRequestHandler(cgImage: image, options: [:])
            do {
                try handler.perform([request])
            } catch {
                call.resolve(["codes": []])
                return
            }
            let codes: [String] = (request.results ?? []).compactMap { observation in
                guard var text = observation.payloadStringValue else { return nil }
                if observation.symbology == .ean13, text.count == 13, text.hasPrefix("0") {
                    text.removeFirst()
                }
                return text
            }
            call.resolve(["codes": codes])
        }
    }
}
