package one.lifeportal.app

import android.Manifest
import android.app.AlarmManager
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import com.getcapacitor.JSObject
import com.getcapacitor.PermissionState
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import com.getcapacitor.annotation.Permission
import com.getcapacitor.annotation.PermissionCallback
import java.time.Instant

/**
 * LP-136: the open workout as an ongoing notification (Android's Live Activity), drawn from what
 * the web app sends (`lib/live-workout.ts`): the exercise and set, and a clock the system ticks by
 * itself, counting up from the start or down to the end of the rest. Buttons Set done, +30 s and
 * Open come back to the web app as `liveWorkoutAction`. On Android 16 it asks to be a Live Update
 * (promoted ongoing). When the rest ends an alarm rings a "Rest over" notification, also with the
 * screen off.
 */
@CapacitorPlugin(
    name = "LpLiveWorkout",
    permissions = [Permission(strings = [Manifest.permission.POST_NOTIFICATIONS], alias = "notifications")],
)
class LpLiveWorkoutPlugin : Plugin() {
    private var pending: JSObject? = null

    override fun load() {
        instance = this
        channels(context)
    }

    @PluginMethod
    fun update(call: PluginCall) {
        val state = call.data
        if (Build.VERSION.SDK_INT >= 33 && getPermissionState("notifications") != PermissionState.GRANTED) {
            // Asked once, the first time a workout is open; the workout carries on either way.
            pending = state
            requestPermissionForAlias("notifications", call, "notificationsAnswered")
            return
        }
        show(context, state)
        call.resolve()
    }

    @PermissionCallback
    private fun notificationsAnswered(call: PluginCall) {
        pending?.let { show(context, it) }
        pending = null
        call.resolve()
    }

    @PluginMethod
    fun end(call: PluginCall) {
        val manager = NotificationManagerCompat.from(context)
        manager.cancel(ONGOING)
        cancelRestAlarm(context)
        val summary = call.getString("summary")
        if (summary != null && canNotify(context)) {
            val done = NotificationCompat.Builder(context, CHANNEL_WORKOUT)
                .setSmallIcon(R.mipmap.ic_launcher_monochrome)
                .setContentTitle(summary)
                .setContentIntent(openIntent(context, null))
                .setAutoCancel(true)
                .setTimeoutAfter(5 * 60_000L)
                .build()
            manager.notify(ONGOING, done)
        }
        call.resolve()
    }

    fun emit(action: String, sessionId: String?) {
        val data = JSObject().put("action", action)
        if (sessionId != null) data.put("sessionId", sessionId)
        notifyListeners("liveWorkoutAction", data, true)
    }

    companion object {
        var instance: LpLiveWorkoutPlugin? = null
        const val ONGOING = 4101
        const val REST_OVER = 4102
        const val CHANNEL_WORKOUT = "workout"
        const val CHANNEL_REST = "rest"
        const val ACTION = "one.lifeportal.app.LIVE_WORKOUT"
        const val EXTRA_ACTION = "liveWorkoutAction"
        const val EXTRA_SESSION = "sessionId"

        fun channels(context: Context) {
            if (Build.VERSION.SDK_INT < 26) return
            val manager = context.getSystemService(NotificationManager::class.java)
            manager.createNotificationChannel(
                NotificationChannel(CHANNEL_WORKOUT, "Workout in progress", NotificationManager.IMPORTANCE_LOW).apply {
                    description = "The open workout, its exercise and rest timer"
                    setShowBadge(false)
                },
            )
            manager.createNotificationChannel(
                NotificationChannel(CHANNEL_REST, "Rest over", NotificationManager.IMPORTANCE_HIGH).apply {
                    description = "When a rest between sets ends"
                    enableVibration(true)
                    vibrationPattern = longArrayOf(0, 250, 120, 250)
                },
            )
        }

        fun canNotify(context: Context): Boolean =
            Build.VERSION.SDK_INT < 33 || ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED

        private fun time(text: String?): Long? = try {
            if (text.isNullOrEmpty()) null else Instant.parse(text).toEpochMilli()
        } catch (_: Exception) {
            null
        }

        fun show(context: Context, state: JSObject) {
            channels(context)
            if (!canNotify(context)) return
            val sessionId = state.getString("sessionId")
            val title = state.getString("title") ?: "Workout"
            val exercise = state.getString("exercise")
            val setLabel = state.getString("setLabel")
            val restEnd = time(state.getString("restEndsAt"))
            val started = time(state.getString("startedAt")) ?: System.currentTimeMillis()
            val resting = restEnd != null && restEnd > System.currentTimeMillis()
            val builder = NotificationCompat.Builder(context, CHANNEL_WORKOUT)
                .setSmallIcon(R.mipmap.ic_launcher_monochrome)
                .setContentTitle(if (resting) "Rest · next: ${exercise ?: title}" else (exercise ?: "$title · every exercise done"))
                .setContentText(listOfNotNull(setLabel, title).joinToString(" · "))
                .setOngoing(true)
                .setOnlyAlertOnce(true)
                .setSilent(true)
                .setCategory("workout")
                .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
                .setContentIntent(openIntent(context, sessionId))
                // The system ticks the clock itself: down to the rest's end, or up from the start.
                .setUsesChronometer(true)
                .setShowWhen(true)
                .setWhen(if (resting) restEnd!! else started)
                .setChronometerCountDown(resting)
            if (state.optBoolean("canLogSet", false)) builder.addAction(0, "Set done", actionIntent(context, "setDone", sessionId, 1))
            if (resting) builder.addAction(0, "+30 s", actionIntent(context, "addRest", sessionId, 2))
            builder.addAction(0, "Open", openIntent(context, sessionId))
            val notification = builder.build()
            if (Build.VERSION.SDK_INT >= 36) {
                // Android 16: ask to be shown as a Live Update (a chip in the status bar).
                notification.extras.putBoolean("android.requestPromotedOngoing", true)
            }
            NotificationManagerCompat.from(context).notify(ONGOING, notification)
            if (resting) scheduleRestAlarm(context, restEnd!!, exercise ?: title) else cancelRestAlarm(context)
        }

        private fun actionIntent(context: Context, action: String, sessionId: String?, code: Int): PendingIntent {
            val intent = Intent(context, LpLiveWorkoutReceiver::class.java).setAction(ACTION).putExtra(EXTRA_ACTION, action)
            if (sessionId != null) intent.putExtra(EXTRA_SESSION, sessionId)
            return PendingIntent.getBroadcast(context, code, intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        }

        fun openIntent(context: Context, sessionId: String?): PendingIntent {
            val intent = Intent(context, MainActivity::class.java)
                .setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP)
                .putExtra(EXTRA_ACTION, "open")
            if (sessionId != null) intent.putExtra(EXTRA_SESSION, sessionId)
            return PendingIntent.getActivity(context, 3, intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        }

        private fun restAlarmIntent(context: Context, next: String?): PendingIntent {
            val intent = Intent(context, LpLiveWorkoutReceiver::class.java).setAction(ACTION).putExtra(EXTRA_ACTION, "restOver")
            if (next != null) intent.putExtra("next", next)
            return PendingIntent.getBroadcast(context, 4, intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        }

        private fun scheduleRestAlarm(context: Context, at: Long, next: String) {
            val alarms = context.getSystemService(AlarmManager::class.java) ?: return
            val intent = restAlarmIntent(context, next)
            // On time where the phone allows exact alarms; otherwise Android may delay it a little.
            if (Build.VERSION.SDK_INT < 31 || alarms.canScheduleExactAlarms()) {
                alarms.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, intent)
            } else {
                alarms.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, intent)
            }
        }

        fun cancelRestAlarm(context: Context) {
            context.getSystemService(AlarmManager::class.java)?.cancel(restAlarmIntent(context, null))
        }

        fun restOver(context: Context, next: String?) {
            channels(context)
            if (!canNotify(context)) return
            val notification = NotificationCompat.Builder(context, CHANNEL_REST)
                .setSmallIcon(R.mipmap.ic_launcher_monochrome)
                .setContentTitle("Rest over")
                .setContentText(next?.let { "Next: $it" } ?: "Time for the next set")
                .setPriority(NotificationCompat.PRIORITY_HIGH)
                .setCategory(NotificationCompat.CATEGORY_ALARM)
                .setContentIntent(openIntent(context, null))
                .setAutoCancel(true)
                .setTimeoutAfter(2 * 60_000L)
                .build()
            NotificationManagerCompat.from(context).notify(REST_OVER, notification)
        }
    }
}

/** The notification's buttons and the rest alarm. A button with the app gone opens the app. */
class LpLiveWorkoutReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val action = intent.getStringExtra(LpLiveWorkoutPlugin.EXTRA_ACTION) ?: return
        if (action == "restOver") {
            LpLiveWorkoutPlugin.restOver(context, intent.getStringExtra("next"))
            return
        }
        val plugin = LpLiveWorkoutPlugin.instance
        if (plugin != null) {
            plugin.emit(action, intent.getStringExtra(LpLiveWorkoutPlugin.EXTRA_SESSION))
        } else {
            context.startActivity(
                Intent(context, MainActivity::class.java)
                    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                    .putExtra(LpLiveWorkoutPlugin.EXTRA_ACTION, action),
            )
        }
    }
}
