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
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.net.Uri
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
import java.net.HttpURLConnection
import java.net.URL
import java.time.Instant
import org.json.JSONObject

/**
 * LP-136: the open workout as an ongoing notification (Android's Live Activity), drawn from what
 * the web app sends (`lib/live-workout.ts`): the exercise and set, and a clock the system ticks by
 * itself, counting up from the start or down to the end of the rest. Buttons Set done, +30 s and
 * Open come back to the web app as `liveWorkoutAction`. Set done is logged from here with the
 * workout's key when the page sent one (`lockScreen`), so it works whatever the page is doing, then
 * the page is told `setLogged`; without a key it goes to the page as `setDone`. On Android 16 it asks to be a Live Update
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
        // LP-143: weights and reps chosen on the widget stay on that exercise's planned sets.
        val state = LpWorkoutAdjust.apply(context, call.data)
        // A page that has not caught up with a set logged from here would undo it on screen.
        val first = state.optJSONObject("lockScreen")?.optJSONArray("steps")?.optJSONObject(0)?.optJSONObject("body")?.optString("requestId")
        if (first != null && first in logged) {
            call.resolve()
            return
        }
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
        // Finished or discarded: gone at once.
        NotificationManagerCompat.from(context).cancel(ONGOING)
        cancelRestAlarm(context)
        stopRestTimer()
        remember(context, null)
        logged.clear()
        LpWorkoutAdjust.clear(context)
        LpWorkoutWidget.redraw(context)
        call.resolve()
    }

    /** For Settings → This app: whether the workout can show and ring. */
    @PluginMethod
    fun status(call: PluginCall) {
        val enabled = NotificationManagerCompat.from(context).areNotificationsEnabled()
        val answer = JSObject()
            .put("notifications", if (enabled) "granted" else if (Build.VERSION.SDK_INT >= 33 && getPermissionState("notifications") == PermissionState.PROMPT) "prompt" else "denied")
            .put("lockScreen", enabled)
            .put("exactAlarms", exactAlarmsAllowed(context))
        call.resolve(answer)
    }

    /** Android 12+: the system page where "Alarms & reminders" is allowed, so rests end on time. */
    @PluginMethod
    fun openExactAlarmSettings(call: PluginCall) {
        if (Build.VERSION.SDK_INT >= 31) {
            val intent = Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM, Uri.parse("package:${context.packageName}"))
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            runCatching { context.startActivity(intent) }
        }
        call.resolve()
    }

    @PluginMethod
    fun requestPermission(call: PluginCall) {
        if (Build.VERSION.SDK_INT >= 33 && getPermissionState("notifications") != PermissionState.GRANTED) {
            requestPermissionForAlias("notifications", call, "permissionAnswered")
            return
        }
        status(call)
    }

    @PermissionCallback
    private fun permissionAnswered(call: PluginCall) {
        status(call)
    }

    fun emit(action: String, sessionId: String?) {
        val data = JSObject().put("action", action)
        if (sessionId != null) data.put("sessionId", sessionId)
        notifyListeners("liveWorkoutAction", data, true)
    }

    companion object {
        var instance: LpLiveWorkoutPlugin? = null
        /**
         * What the page last sent, so a set logged from here can be drawn without it. Kept in the
         * app's own preferences (LP-143), so the widget's buttons work after Android closed the app:
         * call [restore] first where the process may be new.
         */
        @Volatile var lastState: JSObject? = null
        @Volatile private var restored = false

        private fun statePrefs(context: Context) = context.getSharedPreferences("lp_live_workout", Context.MODE_PRIVATE)

        fun restore(context: Context) {
            if (restored) return
            restored = true
            if (lastState == null) {
                lastState = statePrefs(context).getString("state", null)?.let { runCatching { JSObject(it) }.getOrNull() }
            }
        }

        fun remember(context: Context, state: JSObject?) {
            restored = true
            lastState = state
            statePrefs(context).edit().apply { if (state == null) remove("state") else putString("state", state.toString()) }.apply()
        }
        /** Sets logged from here (their requestId), until the page has them. */
        val logged: MutableSet<String> = java.util.Collections.synchronizedSet(mutableSetOf())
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

        private var icon: android.graphics.Bitmap? = null

        /** The launcher icon as a bitmap, for the notification's large icon (made once). */
        fun appIcon(context: Context): android.graphics.Bitmap? {
            icon?.let { return it }
            return try {
                val drawable = context.packageManager.getApplicationIcon(context.packageName)
                val size = (64 * context.resources.displayMetrics.density).toInt()
                val bitmap = android.graphics.Bitmap.createBitmap(size, size, android.graphics.Bitmap.Config.ARGB_8888)
                val canvas = android.graphics.Canvas(bitmap)
                drawable.setBounds(0, 0, size, size)
                drawable.draw(canvas)
                bitmap.also { icon = it }
            } catch (_: Exception) {
                null
            }
        }

        fun canNotify(context: Context): Boolean =
            Build.VERSION.SDK_INT < 33 || ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED

        private fun time(text: String?): Long? = try {
            if (text.isNullOrEmpty()) null else Instant.parse(text).toEpochMilli()
        } catch (_: Exception) {
            null
        }

        fun show(context: Context, state: JSObject) {
            remember(context, state)
            LpWorkoutWidget.redraw(context)
            channels(context)
            if (!canNotify(context)) return
            val sessionId = state.getString("sessionId")
            val title = state.getString("title") ?: "Workout"
            val exercise = state.getString("exercise")
            val setLabel = state.getString("setLabel")
            val setDetail = state.getString("setDetail")
            val restEnd = time(state.getString("restEndsAt"))
            val started = time(state.getString("startedAt")) ?: System.currentTimeMillis()
            val paused = state.optBoolean("paused", false)
            val resting = !paused && restEnd != null && restEnd > System.currentTimeMillis()
            val builder = NotificationCompat.Builder(context, CHANNEL_WORKOUT)
                .setSmallIcon(R.drawable.ic_stat_lifeportal)
                // The app's own colours and icon: green while working, blue while resting, amber paused.
                .setColor(if (paused) 0xFFFBBF24.toInt() else if (resting) 0xFF3BBBF8.toInt() else 0xFF37D69B.toInt())
                .setLargeIcon(appIcon(context))
                .setContentTitle(
                    when {
                        paused -> "Paused · ${exercise ?: title}"
                        resting -> "Rest · next: ${exercise ?: title}"
                        else -> exercise ?: "$title · every exercise done"
                    },
                )
                .setContentText(
                    if (paused) {
                        val seconds = state.optInt("elapsedSeconds", 0)
                        "%d:%02d:%02d".format(seconds / 3600, (seconds % 3600) / 60, seconds % 60) + " · $title"
                    } else {
                        listOfNotNull(setLabel, setDetail, title).joinToString(" · ")
                    },
                )
                .setOngoing(true)
                .setOnlyAlertOnce(true)
                .setSilent(true)
                .setCategory("workout")
                .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
                .setContentIntent(openIntent(context, sessionId))
                // The system ticks the clock itself: down to the rest's end, or up from the start.
                // Paused, it stands still: no clock, the time so far in the text instead.
                .setUsesChronometer(!paused)
                .setShowWhen(!paused)
                .setWhen(if (resting) restEnd!! else started)
                .setChronometerCountDown(resting)
            if (state.optBoolean("canLogSet", false) && !paused) builder.addAction(0, setDetail?.let { "Done · $it" } ?: "Set done", actionIntent(context, "setDone", sessionId, 1))
            if (resting) builder.addAction(0, "+30 s", actionIntent(context, "addRest", sessionId, 2))
            builder.addAction(0, "Open", openIntent(context, sessionId))
            val notification = builder.build()
            if (Build.VERSION.SDK_INT >= 36) {
                // Android 16: ask to be shown as a Live Update (a chip in the status bar).
                notification.extras.putBoolean("android.requestPromotedOngoing", true)
            }
            NotificationManagerCompat.from(context).notify(ONGOING, notification)
            if (resting) {
                scheduleRestAlarm(context, restEnd!!, exercise ?: title)
                startRestTimer(context, restEnd, exercise ?: title)
            } else {
                cancelRestAlarm(context)
                stopRestTimer()
            }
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

        /**
         * Set done with the workout's key: true when it is taken care of (logged and drawn, or the
         * workout is gone), false when the page should log it (no key, offline, refused).
         */
        fun logSetHere(context: Context, sessionId: String?): Boolean {
            val state = lastState ?: return false
            if (sessionId != null && state.optString("sessionId") != sessionId) return false
            val lock = state.optJSONObject("lockScreen") ?: return false
            val steps = lock.optJSONArray("steps") ?: return false
            val step = steps.optJSONObject(0) ?: return false
            val body = JSONObject(step.optJSONObject("body")?.toString() ?: return false)
            val requestId = body.optString("requestId")
            body.put("workoutExerciseId", step.optString("workoutExerciseId"))
            body.put("loggedAt", Instant.now().toString())
            val status = try {
                val connection = URL(lock.optString("url")).openConnection() as HttpURLConnection
                connection.requestMethod = "POST"
                connection.connectTimeout = 4_000
                connection.readTimeout = 5_000
                connection.doOutput = true
                connection.setRequestProperty("Content-Type", "application/json")
                connection.setRequestProperty("x-live-workout-key", lock.optString("key"))
                connection.setRequestProperty("Idempotency-Key", requestId)
                connection.outputStream.use { it.write(body.toString().toByteArray()) }
                connection.responseCode.also { connection.disconnect() }
            } catch (_: Exception) {
                return false
            }
            if (status == 404) {
                // Finished or discarded elsewhere.
                NotificationManagerCompat.from(context).cancel(ONGOING)
                cancelRestAlarm(context)
                remember(context, null)
                LpWorkoutAdjust.clear(context)
                LpWorkoutWidget.redraw(context)
                return true
            }
            if (status !in 200..299) return false
            logged.add(requestId)
            val after = step.optJSONObject("after") ?: JSONObject()
            val next = JSObject(state.toString())
            listOf("exercise", "setLabel", "setDetail", "restEndsAt").forEach { next.remove(it) }
            if (after.has("setDetail")) next.put("setDetail", after.optString("setDetail"))
            if (after.has("exercise")) next.put("exercise", after.optString("exercise"))
            if (after.has("setLabel")) next.put("setLabel", after.optString("setLabel"))
            val rest = after.optInt("restSeconds", 0)
            if (rest > 0) next.put("restEndsAt", Instant.now().plusSeconds(rest.toLong()).toString())
            val remaining = org.json.JSONArray()
            for (i in 1 until steps.length()) remaining.put(steps.get(i))
            next.getJSONObject("lockScreen").put("steps", remaining)
            next.put("canLogSet", remaining.length() > 0)
            show(context, next)
            return true
        }

        private val main = Handler(Looper.getMainLooper())
        private var restTimer: Runnable? = null

        /**
         * The rest is over: say so, and put the workout's clock back, because Android's countdown
         * does not stop at zero. Runs from the app's own timer when the app is alive (on time), or
         * from the alarm (which Android may delay unless exact alarms are allowed); the first wins.
         */
        fun restEnded(context: Context, next: String?) {
            restTimer?.let { main.removeCallbacks(it) }
            restTimer = null
            cancelRestAlarm(context)
            restOver(context, next)
            val state = lastState ?: return
            val end = state.optString("restEndsAt")
            val over = end.isEmpty() || runCatching { Instant.parse(end).toEpochMilli() <= System.currentTimeMillis() + 1_000 }.getOrDefault(true)
            if (!over) return
            val back = JSObject(state.toString())
            back.remove("restEndsAt")
            show(context, back)
        }

        private fun startRestTimer(context: Context, at: Long, next: String) {
            restTimer?.let { main.removeCallbacks(it) }
            val app = context.applicationContext
            val tick = Runnable { restEnded(app, next) }
            restTimer = tick
            main.postDelayed(tick, (at - System.currentTimeMillis()).coerceAtLeast(0))
        }

        private fun stopRestTimer() {
            restTimer?.let { main.removeCallbacks(it) }
            restTimer = null
        }

        fun exactAlarmsAllowed(context: Context): Boolean =
            Build.VERSION.SDK_INT < 31 || context.getSystemService(AlarmManager::class.java)?.canScheduleExactAlarms() == true

        fun restOver(context: Context, next: String?) {
            channels(context)
            if (!canNotify(context)) return
            val notification = NotificationCompat.Builder(context, CHANNEL_REST)
                .setSmallIcon(R.drawable.ic_stat_lifeportal)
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
        LpLiveWorkoutPlugin.restore(context)
        if (action != "restOver") LpWidgetData.tick(context)
        // LP-143: the home-screen widget's − / + on the next set: the phone's own.
        if (action in setOf("weightUp", "weightDown", "repsUp", "repsDown")) {
            LpWorkoutAdjust.adjust(context, action, intent.getStringExtra(LpLiveWorkoutPlugin.EXTRA_SESSION))
            return
        }
        // ±15 s on a running rest: shown at once, and the page (if running) changes its own rest too.
        if (action == "restMore" || action == "restLess") {
            LpWorkoutAdjust.changeRest(context, if (action == "restMore") 15 else -15, intent.getStringExtra(LpLiveWorkoutPlugin.EXTRA_SESSION))
            LpLiveWorkoutPlugin.instance?.emit(action, intent.getStringExtra(LpLiveWorkoutPlugin.EXTRA_SESSION))
            return
        }
        if (action == "restOver") {
            LpLiveWorkoutPlugin.restEnded(context, intent.getStringExtra("next"))
            return
        }
        val sessionId = intent.getStringExtra(LpLiveWorkoutPlugin.EXTRA_SESSION)
        if (action == "setDone" && LpLiveWorkoutPlugin.lastState?.optJSONObject("lockScreen") != null) {
            // The network is not allowed on this thread: log it on another, then tell the page.
            val pending = goAsync()
            Thread {
                try {
                    val done = LpLiveWorkoutPlugin.logSetHere(context, sessionId)
                    forward(context, if (done) "setLogged" else "setDone", sessionId)
                } finally {
                    pending.finish()
                }
            }.start()
            return
        }
        forward(context, action, sessionId)
    }

    private fun forward(context: Context, action: String, sessionId: String?) {
        val plugin = LpLiveWorkoutPlugin.instance
        if (plugin != null) {
            plugin.emit(action, sessionId)
        } else if (action != "setLogged") {
            context.startActivity(
                Intent(context, MainActivity::class.java)
                    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                    .putExtra(LpLiveWorkoutPlugin.EXTRA_ACTION, action),
            )
        }
    }
}
