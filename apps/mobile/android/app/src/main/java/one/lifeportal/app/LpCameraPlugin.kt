package one.lifeportal.app

import android.content.Intent
import android.util.Base64
import androidx.activity.result.ActivityResult
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.ActivityCallback
import com.getcapacitor.annotation.CapacitorPlugin
import java.io.File

/**
 * LP-179: opens `LpCameraActivity` (the native progress-photo camera) and answers with
 * `{result: "photo", dataUrl}`, `{result: "cancel"}` or `{result: "denied"}`, like the iOS plugin.
 */
@CapacitorPlugin(name = "LpCamera")
class LpCameraPlugin : Plugin() {
    @PluginMethod
    fun capture(call: PluginCall) {
        val intent = Intent(context, LpCameraActivity::class.java)
            .putExtra(LpCameraActivity.EXTRA_TITLE, call.getString("title") ?: "")
            .putExtra(LpCameraActivity.EXTRA_HINT, call.getString("hint") ?: "")
            .putExtra(LpCameraActivity.EXTRA_FRONT, (call.getString("facing") ?: "user") == "user")
            .putExtra(LpCameraActivity.EXTRA_TIMER, call.getInt("timer") ?: 3)
            .putExtra(LpCameraActivity.EXTRA_OPACITY, call.getFloat("guideOpacity") ?: 0.35f)
        call.getString("guideUrl")?.let { intent.putExtra(LpCameraActivity.EXTRA_GUIDE, it) }
        call.getString("overlay")?.let { intent.putExtra(LpCameraActivity.EXTRA_OVERLAY, it) }
        startActivityForResult(call, intent, "cameraResult")
    }

    @ActivityCallback
    private fun cameraResult(call: PluginCall?, result: ActivityResult) {
        if (call == null) return
        val data = result.data
        val kind = data?.getStringExtra(LpCameraActivity.RESULT_KIND) ?: "cancel"
        val path = data?.getStringExtra(LpCameraActivity.RESULT_PATH)
        if (kind != "photo" || path == null) {
            call.resolve(JSObject().put("result", kind))
            return
        }
        val file = File(path)
        val encoded = Base64.encodeToString(file.readBytes(), Base64.NO_WRAP)
        file.delete()
        call.resolve(JSObject().put("result", "photo").put("dataUrl", "data:image/jpeg;base64,$encoded"))
    }
}
