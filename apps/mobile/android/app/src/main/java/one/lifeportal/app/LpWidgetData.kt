package one.lifeportal.app

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.RectF
import android.net.Uri
import org.json.JSONObject
import java.text.NumberFormat
import java.text.SimpleDateFormat
import java.util.Locale

/**
 * LP-143: what the home-screen widgets show. The web app reads it from the API
 * (`GET /widgets/today`) and hands it over through [LpWidgetsPlugin]; it is kept in the app's own
 * preferences and the widgets never call the API. Signing out clears it.
 */
object LpWidgetData {
    private const val PREFS = "lp_widgets"
    private const val KEY = "snapshot"

    data class Food(
        val eatenKcal: Int,
        val targetKcal: Int?,
        val proteinEatenG: Int,
        val proteinTargetG: Int?,
        val streakDays: Int,
        val loggedToday: Boolean,
    )

    data class Training(
        val workoutsThisWeek: Int,
        val streakWeeks: Int,
        val inProgress: Boolean,
        val nextWorkout: String?,
        val nextPlan: String?,
    )

    data class Snapshot(val day: String, val dayStartHour: Int, val food: Food?, val training: Training?)

    private fun JSONObject.intOrNull(key: String): Int? = if (has(key) && !isNull(key)) optInt(key) else null

    fun parse(json: String): Snapshot? = try {
        val root = JSONObject(json)
        val food = root.optJSONObject("food")?.let {
            Food(it.optInt("eatenKcal"), it.intOrNull("targetKcal"), it.optInt("proteinEatenG"), it.intOrNull("proteinTargetG"), it.optInt("loggingStreakDays"), it.optBoolean("loggedToday"))
        }
        val training = root.optJSONObject("training")?.let {
            val next = it.optJSONObject("next")
            Training(it.optInt("workoutsThisWeek"), it.optInt("streakWeeks"), it.optBoolean("inProgress"), next?.optString("workoutName"), next?.optString("planName"))
        }
        Snapshot(root.getString("day"), root.optInt("dayStartHour", 4), food, training)
    } catch (_: Exception) {
        null
    }

    /** Stores the snapshot and redraws the widgets; false when it did not read as one. */
    fun write(context: Context, json: String): Boolean {
        parse(json) ?: return false
        val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        if (prefs.getString(KEY, null) != json) {
            prefs.edit().putString(KEY, json).apply()
            redrawAll(context)
        }
        return true
    }

    fun clear(context: Context) {
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().remove(KEY).apply()
        redrawAll(context)
    }

    fun read(context: Context): Snapshot? =
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KEY, null)?.let(::parse)

    /** The diary day at [millis]: before `dayStartHour` it is still the day before, as in the app. */
    fun diaryDay(millis: Long, dayStartHour: Int): String =
        SimpleDateFormat("yyyy-MM-dd", Locale.US).format(millis - dayStartHour * 3_600_000L)

    /** Today's food as the widget should show it: an empty new day once the diary day has moved on. */
    fun foodNow(snapshot: Snapshot, now: Long = System.currentTimeMillis()): Food? {
        val food = snapshot.food ?: return null
        if (diaryDay(now, snapshot.dayStartHour) == snapshot.day) return food
        val yesterday = diaryDay(now - 86_400_000L, snapshot.dayStartHour)
        val streak = if (snapshot.day == yesterday && food.loggedToday) food.streakDays else 0
        return food.copy(eatenKcal = 0, proteinEatenG = 0, streakDays = streak, loggedToday = false)
    }

    fun redrawAll(context: Context) {
        val manager = AppWidgetManager.getInstance(context)
        LpTodayWidget.draw(context, manager, manager.getAppWidgetIds(ComponentName(context, LpTodayWidget::class.java)))
        LpWorkoutWidget.draw(context, manager, manager.getAppWidgetIds(ComponentName(context, LpWorkoutWidget::class.java)))
    }

    /** Opens the app on [path], like a lifeportal.one link (`appUrlOpen`). */
    fun openApp(context: Context, path: String, requestCode: Int): PendingIntent {
        val intent = Intent(Intent.ACTION_VIEW, Uri.parse("https://lifeportal.one$path"), context, MainActivity::class.java)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
        return PendingIntent.getActivity(context, requestCode, intent, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
    }

    fun number(value: Int): String = NumberFormat.getIntegerInstance().format(value)

    /** The calorie ring, drawn as a picture because a widget cannot draw arcs itself. */
    fun ring(progress: Float, track: Int, color: Int, size: Int = 240, stroke: Float = 22f): Bitmap {
        val bitmap = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888)
        val canvas = Canvas(bitmap)
        val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            style = Paint.Style.STROKE
            strokeWidth = stroke
            strokeCap = Paint.Cap.ROUND
        }
        val box = RectF(stroke / 2, stroke / 2, size - stroke / 2, size - stroke / 2)
        paint.color = track
        canvas.drawArc(box, 0f, 360f, false, paint)
        if (progress > 0f) {
            paint.color = color
            canvas.drawArc(box, -90f, 360f * progress.coerceIn(0f, 1f), false, paint)
        }
        return bitmap
    }

}
