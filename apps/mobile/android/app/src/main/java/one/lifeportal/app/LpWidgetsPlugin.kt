package one.lifeportal.app

import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin

/** LP-143: hands the home-screen widgets their numbers (`lib/native-widgets.ts`), and clears them on sign-out. */
@CapacitorPlugin(name = "LpWidgets")
class LpWidgetsPlugin : Plugin() {
    @PluginMethod
    fun update(call: PluginCall) {
        val snapshot = call.getString("snapshot")
        if (snapshot == null || !LpWidgetData.write(context, snapshot)) {
            call.reject("A snapshot is required")
            return
        }
        call.resolve()
    }

    @PluginMethod
    fun clear(call: PluginCall) {
        LpWidgetData.clear(context)
        call.resolve()
    }
}
