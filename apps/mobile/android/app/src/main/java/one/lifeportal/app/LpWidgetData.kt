package one.lifeportal.app

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONArray
import org.json.JSONObject
import java.io.IOException
import java.text.NumberFormat
import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Locale
import java.util.UUID
import java.util.concurrent.TimeUnit

/**
 * LP-143: what the home-screen widgets show. The web app reads it from the API
 * (`GET /widgets/today`) and hands it over through [LpWidgetsPlugin]; it is kept in the app's own
 * preferences and the widgets never call the API. Signing out clears it.
 */
object LpWidgetData {
    private const val PREFS = "lp_widgets"
    private const val KEY = "snapshot"
    private const val PENDING = "pendingLogs"

    data class QuickFood(val foodId: String, val name: String, val amount: Int, val unit: String, val energyKcal: Int, val proteinMg: Int, val carbMg: Int, val fatMg: Int)

    data class Food(
        val eatenKcal: Int,
        val targetKcal: Int?,
        val proteinEatenG: Int,
        val proteinTargetG: Int?,
        val carbEatenG: Int,
        val carbTargetG: Int?,
        val fatEatenG: Int,
        val fatTargetG: Int?,
        val streakDays: Int,
        val loggedToday: Boolean,
        val quickLog: Map<String, List<QuickFood>>,
    )

    data class Training(
        val workoutsThisWeek: Int,
        val streakWeeks: Int,
        val inProgress: Boolean,
        val nextWorkout: String?,
        val nextPlan: String?,
        val planId: String?,
        val planWorkoutId: String?,
        /** Home's Training card: its subtitle and (label, value, tone) figures. */
        val subtitle: String?,
        val stats: List<Triple<String, String, String?>>,
    )

    /** The theme's colours on screen in the app, as Android colours. */
    data class Palette(val kcal: Int, val protein: Int, val carb: Int, val fat: Int, val food: Int, val training: Int, val danger: Int)

    data class Snapshot(val day: String, val dayStartHour: Int, val food: Food?, val training: Training?, val palette: Palette)

    private fun JSONObject.intOrNull(key: String): Int? = if (has(key) && !isNull(key)) optInt(key) else null

    private fun rgb(text: String?, fallback: Int): Int {
        val parts = text?.trim()?.split(" ")?.mapNotNull { it.toIntOrNull() } ?: return fallback
        return if (parts.size == 3) Color.rgb(parts[0], parts[1], parts[2]) else fallback
    }

    private fun quick(item: JSONObject) = QuickFood(
        item.optString("foodId"), item.optString("name"), item.optInt("amount"), item.optString("unit", "g"),
        item.optInt("energyKcal"), item.optInt("proteinMg"), item.optInt("carbMg"), item.optInt("fatMg"),
    )

    fun parse(json: String): Snapshot? = try {
        val root = JSONObject(json)
        val food = root.optJSONObject("food")?.let {
            val quickLog = mutableMapOf<String, List<QuickFood>>()
            it.optJSONObject("quickLog")?.let { slots ->
                for (slot in slots.keys()) {
                    val list = slots.optJSONArray(slot) ?: continue
                    quickLog[slot] = (0 until list.length()).mapNotNull { index -> list.optJSONObject(index)?.let(::quick) }
                }
            }
            Food(
                it.optInt("eatenKcal"), it.intOrNull("targetKcal"), it.optInt("proteinEatenG"), it.intOrNull("proteinTargetG"),
                it.optInt("carbEatenG"), it.intOrNull("carbTargetG"), it.optInt("fatEatenG"), it.intOrNull("fatTargetG"),
                it.optInt("loggingStreakDays"), it.optBoolean("loggedToday"), quickLog,
            )
        }
        val training = root.optJSONObject("training")?.let {
            val next = it.optJSONObject("next")
            val card = it.optJSONObject("card")
            val stats = card?.optJSONArray("stats")?.let { list ->
                (0 until list.length()).mapNotNull { index ->
                    list.optJSONObject(index)?.let { stat -> Triple(stat.optString("label"), stat.optString("value"), stat.optString("tone").ifEmpty { null }) }
                }
            }.orEmpty()
            Training(
                it.optInt("workoutsThisWeek"), it.optInt("streakWeeks"), it.optBoolean("inProgress"),
                next?.optString("workoutName"), next?.optString("planName"), next?.optString("planId")?.ifEmpty { null }, next?.optString("planWorkoutId")?.ifEmpty { null },
                card?.optString("subtitle")?.ifEmpty { null }, stats,
            )
        }
        val colours = root.optJSONObject("colours")
        val palette = Palette(
            rgb(colours?.optString("kcal"), Color.rgb(52, 211, 153)),
            rgb(colours?.optString("protein"), Color.rgb(167, 139, 250)),
            rgb(colours?.optString("carb"), Color.rgb(56, 189, 248)),
            rgb(colours?.optString("fat"), Color.rgb(251, 191, 36)),
            rgb(colours?.optString("food"), Color.rgb(4, 120, 87)),
            rgb(colours?.optString("training"), Color.rgb(124, 58, 237)),
            rgb(colours?.optString("danger"), Color.rgb(244, 63, 94)),
        )
        Snapshot(root.getString("day"), root.optInt("dayStartHour", 4), food, training, palette)
    } catch (_: Exception) {
        null
    }

    private fun prefs(context: Context) = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

    /** Stores the snapshot and redraws the widgets; false when it did not read as one. */
    fun write(context: Context, json: String): Boolean {
        parse(json) ?: return false
        if (prefs(context).getString(KEY, null) != json) {
            prefs(context).edit().putString(KEY, json).apply()
            redrawAll(context)
        }
        return true
    }

    fun clear(context: Context) {
        prefs(context).edit().remove(KEY).remove(PENDING).apply()
        redrawAll(context)
    }

    fun read(context: Context): Snapshot? = prefs(context).getString(KEY, null)?.let(::parse)

    private fun format(millis: Long): String = SimpleDateFormat("yyyy-MM-dd", Locale.US).format(millis)

    /** The diary day at [millis]: before `dayStartHour` it is still the day before, as in the app. */
    fun diaryDay(millis: Long, dayStartHour: Int): String = format(millis - dayStartHour * 3_600_000L)

    /** Today's food as the widget should show it: an empty new day once the diary day has moved on. */
    fun foodNow(snapshot: Snapshot, now: Long = System.currentTimeMillis()): Food? {
        val food = snapshot.food ?: return null
        if (diaryDay(now, snapshot.dayStartHour) == snapshot.day) return food
        val yesterday = diaryDay(now - 86_400_000L, snapshot.dayStartHour)
        val streak = if (snapshot.day == yesterday && food.loggedToday) food.streakDays else 0
        return food.copy(eatenKcal = 0, proteinEatenG = 0, carbEatenG = 0, fatEatenG = 0, streakDays = streak, loggedToday = false)
    }

    /** The meal now, as the app picks it (`defaultSlot`): the quick-log buttons log into it. */
    fun slotNow(): String {
        val now = Calendar.getInstance()
        val minutes = now.get(Calendar.HOUR_OF_DAY) * 60 + now.get(Calendar.MINUTE)
        return when {
            minutes < 10 * 60 + 30 -> "breakfast"
            minutes < 15 * 60 + 30 -> "lunch"
            minutes < 17 * 60 -> "snack"
            minutes < 21 * 60 + 30 -> "dinner"
            else -> "snack"
        }
    }

    fun redrawAll(context: Context) {
        val manager = AppWidgetManager.getInstance(context)
        LpTodayWidget.draw(context, manager, manager.getAppWidgetIds(ComponentName(context, LpTodayWidget::class.java)))
        LpWorkoutWidget.redraw(context)
    }

    /** Opens the app on [path], like a lifeportal.one link (`appUrlOpen`). */
    fun openApp(context: Context, path: String, requestCode: Int): PendingIntent {
        val intent = Intent(Intent.ACTION_VIEW, Uri.parse("https://lifeportal.one$path"), context, MainActivity::class.java)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
        return PendingIntent.getActivity(context, requestCode, intent, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
    }

    fun number(value: Int): String = NumberFormat.getIntegerInstance().format(value)

    /** A light tick when a widget button is pressed, like a button in the app. */
    fun tick(context: Context) {
        val vibrator = if (Build.VERSION.SDK_INT >= 31) {
            context.getSystemService(VibratorManager::class.java)?.defaultVibrator
        } else {
            @Suppress("DEPRECATION")
            context.getSystemService(Vibrator::class.java)
        }
        if (vibrator?.hasVibrator() != true) return
        runCatching {
            if (Build.VERSION.SDK_INT >= 29) vibrator.vibrate(VibrationEffect.createPredefined(VibrationEffect.EFFECT_TICK))
            else vibrator.vibrate(VibrationEffect.createOneShot(15, 80))
        }
    }

    // ------------------------------------------------------------------ quick log

    private val client by lazy { OkHttpClient.Builder().connectTimeout(10, TimeUnit.SECONDS).readTimeout(15, TimeUnit.SECONDS).build() }

    /**
     * One tap on a food: shown in the widget at once, then sent with the phone's background key
     * (the outbox's, which may only write Food, Training and Social). The meal carries its own id
     * and idempotency key, so one that could not be sent is kept and sent again later (when the app
     * opens, or on the next tap) without ever being logged twice. Off the main thread.
     */
    fun quickLog(context: Context, food: QuickFood, slot: String) {
        val now = System.currentTimeMillis()
        val snapshot = read(context)
        addLogged(context, food, now)
        val body = JSONObject()
            .put("id", objectId())
            .put("day", diaryDay(now, snapshot?.dayStartHour ?: 4))
            .put("slot", slot)
            .put("foodId", food.foodId)
            .put("amount", food.amount)
        val pending = pending(context).put(JSONObject().put("key", UUID.randomUUID().toString()).put("body", body))
        prefs(context).edit().putString(PENDING, pending.toString()).apply()
        retry(context)
    }

    private fun pending(context: Context): JSONArray =
        prefs(context).getString(PENDING, null)?.let { runCatching { JSONArray(it) }.getOrNull() } ?: JSONArray()

    /** Sends what waits, oldest first; stops at the first that cannot go now. Off the main thread. */
    fun retry(context: Context): Boolean {
        var items = pending(context)
        if (items.length() == 0) return false
        val outbox = LpOutboxPlugin.prefs(context)
        val tokenUrl = outbox.getString("tokenUrl", null) ?: return false
        val apiBase = outbox.getString("apiBase", null) ?: return false
        val key = outbox.getString("key", null) ?: return false
        val json = "application/json".toMediaType()
        val token = try {
            client.newCall(Request.Builder().url(tokenUrl).header("x-sync-key", key).post("{}".toRequestBody(json)).build()).execute().use { response ->
                if (!response.isSuccessful) return false
                JSONObject(response.body?.string() ?: "{}").optString("accessToken")
            }
        } catch (_: IOException) {
            return false
        }
        if (token.isEmpty()) return false
        var sent = false
        while (items.length() > 0) {
            val item = items.getJSONObject(0)
            val request = Request.Builder()
                .url("$apiBase/nutrition/entries")
                .header("Authorization", "Bearer $token")
                .header("Idempotency-Key", item.optString("key"))
                .post(item.getJSONObject("body").toString().toRequestBody(json))
                .build()
            val code = try {
                client.newCall(request).execute().use { it.code }
            } catch (_: IOException) {
                break
            }
            if (code >= 500 || code == 408 || code == 429 || code == 401) break
            // Sent, or refused for good (the food was deleted): either way it leaves the queue.
            val rest = JSONArray()
            for (i in 1 until items.length()) rest.put(items.get(i))
            items = rest
            prefs(context).edit().putString(PENDING, items.toString()).apply()
            sent = true
        }
        return sent
    }

    /** A food logged from the widget shows in its numbers at once; the app's next refresh replaces them. */
    private fun addLogged(context: Context, food: QuickFood, now: Long) {
        val text = prefs(context).getString(KEY, null) ?: return
        val root = runCatching { JSONObject(text) }.getOrNull() ?: return
        val today = root.optJSONObject("food") ?: return
        val dayStartHour = root.optInt("dayStartHour", 4)
        val day = diaryDay(now, dayStartHour)
        if (day != root.optString("day")) {
            val yesterday = diaryDay(now - 86_400_000L, dayStartHour)
            val streak = if (root.optString("day") == yesterday && today.optBoolean("loggedToday")) today.optInt("loggingStreakDays") else 0
            for (field in listOf("eatenKcal", "proteinEatenG", "carbEatenG", "fatEatenG")) today.put(field, 0)
            today.put("loggingStreakDays", streak).put("loggedToday", false)
            root.put("day", day)
        }
        today.put("eatenKcal", today.optInt("eatenKcal") + food.energyKcal)
        today.put("proteinEatenG", today.optInt("proteinEatenG") + Math.round(food.proteinMg / 1000.0).toInt())
        today.put("carbEatenG", today.optInt("carbEatenG") + Math.round(food.carbMg / 1000.0).toInt())
        today.put("fatEatenG", today.optInt("fatEatenG") + Math.round(food.fatMg / 1000.0).toInt())
        if (!today.optBoolean("loggedToday")) {
            today.put("loggedToday", true).put("loggingStreakDays", today.optInt("loggingStreakDays") + 1)
        }
        prefs(context).edit().putString(KEY, root.toString()).apply()
        redrawAll(context)
    }

    /** A 24-hex id like the ones the app gives meals made on the device (spec 029). */
    private fun objectId(): String {
        val seconds = "%08x".format(System.currentTimeMillis() / 1000)
        val random = java.security.SecureRandom()
        return seconds + (0 until 8).joinToString("") { "%02x".format(random.nextInt(256)) }
    }
}
