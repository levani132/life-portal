package one.lifeportal.app

import android.graphics.BitmapFactory
import android.util.Base64
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import com.google.mlkit.vision.barcode.BarcodeScannerOptions
import com.google.mlkit.vision.barcode.BarcodeScanning
import com.google.mlkit.vision.barcode.common.Barcode
import com.google.mlkit.vision.common.InputImage

/**
 * LP-150: retail barcodes read by Google's ML Kit (the model ships inside the app, so it works
 * without Play services and offline) instead of the web's zxing reader. The food camera keeps its
 * own camera on screen and hands over the middle band of a frame as a JPEG; nothing leaves the
 * phone.
 */
@CapacitorPlugin(name = "LpBarcode")
class LpBarcodePlugin : Plugin() {
    private val scanner by lazy {
        BarcodeScanning.getClient(
            BarcodeScannerOptions.Builder()
                .setBarcodeFormats(Barcode.FORMAT_EAN_13, Barcode.FORMAT_EAN_8, Barcode.FORMAT_UPC_A, Barcode.FORMAT_UPC_E)
                .build(),
        )
    }

    @PluginMethod
    fun read(call: PluginCall) {
        val encoded = call.getString("image") ?: return call.reject("`image` is required.")
        val bytes = try {
            Base64.decode(encoded.substringAfter(","), Base64.DEFAULT)
        } catch (_: IllegalArgumentException) {
            return call.resolve(JSObject().put("codes", JSArray()))
        }
        val bitmap = BitmapFactory.decodeByteArray(bytes, 0, bytes.size)
            ?: return call.resolve(JSObject().put("codes", JSArray()))
        scanner.process(InputImage.fromBitmap(bitmap, 0))
            .addOnSuccessListener { found ->
                val codes = JSArray()
                found.mapNotNull { it.rawValue }.forEach { codes.put(it) }
                call.resolve(JSObject().put("codes", codes))
            }
            .addOnFailureListener { call.resolve(JSObject().put("codes", JSArray())) }
    }
}
