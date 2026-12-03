package one.lifeportal.app

import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin

/**
 * The volume buttons (and a camera key, on phones that have one) as the camera's shutter, while
 * one of the app's cameras is open (`lib/hardware-shutter.ts`). `MainActivity.dispatchKeyEvent`
 * hands the keys here while it is on, so the volume does not change; off, they work as always.
 */
@CapacitorPlugin(name = "LpShutter")
class LpShutterPlugin : Plugin() {
    override fun load() {
        instance = this
    }

    @PluginMethod
    fun start(call: PluginCall) {
        active = true
        call.resolve()
    }

    @PluginMethod
    fun stop(call: PluginCall) {
        active = false
        call.resolve()
    }

    companion object {
        @JvmStatic var active = false
        private var instance: LpShutterPlugin? = null

        @JvmStatic
        fun fire() {
            instance?.notifyListeners("shutter", JSObject())
        }
    }
}
