package one.lifeportal.app

import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin

/**
 * LP-152: the phone's text size for the web app (`lib/text-scale.ts`), which scales the whole
 * layout with it. The web view is told not to scale text by itself, so nothing is scaled twice and
 * the cap the screens were checked at holds.
 */
@CapacitorPlugin(name = "LpDisplay")
class LpDisplayPlugin : Plugin() {
    override fun load() {
        bridge.webView.post { bridge.webView.settings.textZoom = 100 }
    }

    @PluginMethod
    fun textScale(call: PluginCall) {
        call.resolve(JSObject().put("scale", context.resources.configuration.fontScale.toDouble()))
    }
}
