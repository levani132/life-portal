package one.lifeportal.app

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin

/**
 * LP-143: hands the home-screen widgets their numbers (`lib/native-widgets.ts`), clears them on
 * sign-out, and tells the page when a food was logged from a widget so it refreshes.
 */
@CapacitorPlugin(name = "LpWidgets")
class LpWidgetsPlugin : Plugin() {
    override fun load() {
        instance = this
    }

    @PluginMethod
    fun update(call: PluginCall) {
        val snapshot = call.getString("snapshot")
        if (snapshot == null || !LpWidgetData.write(context, snapshot)) {
            call.reject("A snapshot is required")
            return
        }
        // The app is open: anything logged from a widget that could not be sent goes now.
        val app = context.applicationContext
        Thread { if (LpWidgetData.retry(app)) logged() }.start()
        call.resolve()
    }

    @PluginMethod
    fun clear(call: PluginCall) {
        LpWidgetData.clear(context)
        call.resolve()
    }

    companion object {
        @Volatile var instance: LpWidgetsPlugin? = null

        fun logged() {
            instance?.notifyListeners("widgetLogged", JSObject(), true)
        }
    }
}

/** LP-143: a quick-log button on the Food widget. */
class LpWidgetReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action != ACTION_QUICK_LOG) return
        LpWidgetData.tick(context)
        val food = LpWidgetData.QuickFood(
            intent.getStringExtra("foodId") ?: return,
            intent.getStringExtra("name") ?: "Food",
            intent.getIntExtra("amount", 0).takeIf { it > 0 } ?: return,
            intent.getStringExtra("unit") ?: "g",
            intent.getIntExtra("energyKcal", 0),
            intent.getIntExtra("proteinMg", 0),
            intent.getIntExtra("carbMg", 0),
            intent.getIntExtra("fatMg", 0),
        )
        val slot = intent.getStringExtra("slot") ?: LpWidgetData.slotNow()
        // The network is not allowed on this thread.
        val pending = goAsync()
        Thread {
            try {
                LpWidgetData.quickLog(context.applicationContext, food, slot)
                LpWidgetsPlugin.logged()
            } finally {
                pending.finish()
            }
        }.start()
    }

    companion object {
        const val ACTION_QUICK_LOG = "one.lifeportal.app.WIDGET_QUICK_LOG"
    }
}
