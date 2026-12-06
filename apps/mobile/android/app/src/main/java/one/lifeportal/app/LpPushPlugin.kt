package one.lifeportal.app

import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.Context
import android.content.Intent
import android.os.Build
import androidx.core.app.NotificationManagerCompat
import com.getcapacitor.JSObject
import com.getcapacitor.PermissionState
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import com.getcapacitor.annotation.Permission
import com.getcapacitor.annotation.PermissionCallback
import com.google.firebase.FirebaseApp
import com.google.firebase.messaging.FirebaseMessaging

/**
 * LP-134: the Android app's notifications, through Firebase Cloud Messaging. The page asks for
 * the permission from a tap (`register`), sends the token to the API (`/notifications/devices/native`)
 * and hears `token` when Firebase replaces it and `tap` when a notification is opened (with the
 * path to open). The notifications themselves are drawn by `LpMessagingService`, from data-only
 * messages, so they look the same whether the app is open or not.
 *
 * Without `google-services.json` in the build there is no Firebase: `status` says
 * `configured: false` and the page keeps notifications off.
 */
@CapacitorPlugin(
    name = "LpPush",
    permissions = [Permission(strings = [Manifest.permission.POST_NOTIFICATIONS], alias = "notifications")],
)
class LpPushPlugin : Plugin() {

    override fun load() {
        instance = this
        ensureChannels(context)
        // Opened from a notification while the app was not running.
        handleOnNewIntent(activity?.intent ?: return)
    }

    override fun handleOnDestroy() {
        if (instance === this) instance = null
    }

    override fun handleOnNewIntent(intent: Intent) {
        val url = intent.getStringExtra(EXTRA_URL) ?: return
        intent.removeExtra(EXTRA_URL)
        // Kept until the page listens, when the tap is what started the app.
        notifyListeners("tap", JSObject().put("url", url), true)
    }

    private fun configured() = FirebaseApp.getApps(context).isNotEmpty()

    private fun permission(): String {
        if (Build.VERSION.SDK_INT >= 33) {
            return when (getPermissionState("notifications")) {
                PermissionState.GRANTED -> if (NotificationManagerCompat.from(context).areNotificationsEnabled()) "granted" else "denied"
                PermissionState.DENIED -> "denied"
                else -> "prompt"
            }
        }
        return if (NotificationManagerCompat.from(context).areNotificationsEnabled()) "granted" else "denied"
    }

    @PluginMethod
    fun status(call: PluginCall) {
        call.resolve(JSObject().put("configured", configured()).put("permission", permission()))
    }

    /** From a tap: asks for the permission if needed, then answers the token. */
    @PluginMethod
    fun register(call: PluginCall) {
        if (!configured()) return call.reject("Notifications are not set up in this build.", "NOT_CONFIGURED")
        if (Build.VERSION.SDK_INT >= 33 && getPermissionState("notifications") != PermissionState.GRANTED) {
            requestPermissionForAlias("notifications", call, "permissionAnswered")
            return
        }
        fetchToken(call)
    }

    @PermissionCallback
    private fun permissionAnswered(call: PluginCall) {
        if (permission() == "granted") fetchToken(call)
        else call.resolve(JSObject().put("permission", permission()))
    }

    /** On every start: the current token if notifications are allowed, never a prompt. */
    @PluginMethod
    fun token(call: PluginCall) {
        if (!configured() || permission() != "granted") return call.resolve(JSObject().put("permission", permission()))
        fetchToken(call)
    }

    private fun fetchToken(call: PluginCall) {
        FirebaseMessaging.getInstance().token.addOnCompleteListener { task ->
            val token = if (task.isSuccessful) task.result else null
            if (token == null) call.reject("Could not reach Firebase.", "UNAVAILABLE")
            else call.resolve(JSObject().put("permission", permission()).put("token", token))
        }
    }

    /** The page opened what a notification is about (a chat): that notification goes. */
    @PluginMethod
    fun clear(call: PluginCall) {
        call.getString("tag")?.let { LpMessagingService.clear(context, it) }
        call.resolve()
    }

    /** Sign-out: this phone's token stops working; the next sign-in gets a new one. */
    @PluginMethod
    fun unregister(call: PluginCall) {
        // Sign-out: this account's notifications (and the launcher's count from them) go too.
        NotificationManagerCompat.from(context).cancelAll()
        if (!configured()) return call.resolve()
        FirebaseMessaging.getInstance().deleteToken().addOnCompleteListener { call.resolve() }
    }

    fun tokenChanged(token: String) {
        notifyListeners("token", JSObject().put("token", token))
    }

    companion object {
        const val EXTRA_URL = "one.lifeportal.app.NOTIFICATION_URL"
        @Volatile var instance: LpPushPlugin? = null

        /** Each switchable in the phone's settings (`notificationChannel()` on the server). */
        fun ensureChannels(context: Context) {
            val manager = context.getSystemService(NotificationManager::class.java) ?: return
            listOf(
                Triple("messages", "Messages", NotificationManager.IMPORTANCE_HIGH),
                Triple("social", "People and posts", NotificationManager.IMPORTANCE_DEFAULT),
                Triple("training", "Badges and tournaments", NotificationManager.IMPORTANCE_DEFAULT),
                Triple("reminders", "Reminders", NotificationManager.IMPORTANCE_DEFAULT),
            ).forEach { (id, name, importance) ->
                if (manager.getNotificationChannel(id) == null) manager.createNotificationChannel(NotificationChannel(id, name, importance))
            }
        }
    }
}
