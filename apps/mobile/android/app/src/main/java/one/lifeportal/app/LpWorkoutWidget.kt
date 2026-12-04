package one.lifeportal.app

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.os.Bundle
import android.os.SystemClock
import android.view.View
import android.widget.RemoteViews
import androidx.core.content.ContextCompat
import java.time.Instant

/**
 * LP-143: Training on the home screen. With no workout open: the next workout in the plan, the
 * week, and ▶ to start it (in the app, which builds its sets). While one is open: the workout
 * itself, drawn from what the workout notification shows: the set, − / + on its weight and reps
 * (two columns wide or more), Set done, and the rest counting down with ±15 s.
 */
class LpWorkoutWidget : AppWidgetProvider() {
    override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) = draw(context, manager, ids)

    override fun onAppWidgetOptionsChanged(context: Context, manager: AppWidgetManager, id: Int, options: Bundle) =
        draw(context, manager, intArrayOf(id))

    companion object {
        fun redraw(context: Context) {
            val manager = AppWidgetManager.getInstance(context)
            draw(context, manager, manager.getAppWidgetIds(ComponentName(context, LpWorkoutWidget::class.java)))
        }

        fun draw(context: Context, manager: AppWidgetManager, ids: IntArray) {
            if (ids.isEmpty()) return
            LpLiveWorkoutPlugin.restore(context)
            val live = LpLiveWorkoutPlugin.lastState
            val training = LpWidgetData.read(context)?.training
            for (id in ids) {
                val wide = manager.getAppWidgetOptions(id).getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH) >= 220
                val views = if (live != null) liveViews(context, live, wide) else idleViews(context, training)
                manager.updateAppWidget(id, views)
            }
        }

        private fun action(context: Context, action: String, sessionId: String, code: Int): PendingIntent {
            val intent = Intent(context, LpLiveWorkoutReceiver::class.java)
                .setAction(LpLiveWorkoutPlugin.ACTION)
                .putExtra(LpLiveWorkoutPlugin.EXTRA_ACTION, action)
                .putExtra(LpLiveWorkoutPlugin.EXTRA_SESSION, sessionId)
            return PendingIntent.getBroadcast(context, code, intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        }

        private fun time(text: String?): Long? = runCatching { if (text.isNullOrEmpty()) null else Instant.parse(text).toEpochMilli() }.getOrNull()

        private fun liveViews(context: Context, state: org.json.JSONObject, wide: Boolean): RemoteViews {
            val views = RemoteViews(context.packageName, R.layout.lp_widget_workout_live)
            val sessionId = state.optString("sessionId")
            views.setOnClickPendingIntent(R.id.lp_widget_root, LpWidgetData.openApp(context, "/training", 1450))
            views.setTextViewText(R.id.lp_title, state.optString("title", "Workout"))
            val paused = state.optBoolean("paused", false)
            val started = time(state.optString("startedAt")) ?: System.currentTimeMillis()
            val now = System.currentTimeMillis()
            // The system ticks the clocks: up from the start, or down to the rest's end.
            if (paused) {
                views.setChronometer(R.id.lp_elapsed, SystemClock.elapsedRealtime() - state.optInt("elapsedSeconds", 0) * 1000L, null, false)
            } else {
                views.setChronometer(R.id.lp_elapsed, SystemClock.elapsedRealtime() - (now - started), null, true)
            }
            val exercise = state.optString("exercise").ifEmpty { null }
            views.setTextViewText(R.id.lp_exercise, exercise ?: "Every exercise done")
            views.setTextViewText(R.id.lp_set, listOf(state.optString("setLabel"), state.optString("setDetail")).filter { it.isNotEmpty() }.joinToString(" · "))
            val (canWeight, canReps) = LpWorkoutAdjust.adjustable(state)
            views.setViewVisibility(R.id.lp_adjust, if (wide && !paused && (canWeight || canReps)) View.VISIBLE else View.GONE)
            for (view in listOf(R.id.lp_weight_down, R.id.lp_weight_label, R.id.lp_weight_up)) views.setViewVisibility(view, if (canWeight) View.VISIBLE else View.GONE)
            for (view in listOf(R.id.lp_reps_down, R.id.lp_reps_label, R.id.lp_reps_up)) views.setViewVisibility(view, if (canReps) View.VISIBLE else View.GONE)
            views.setOnClickPendingIntent(R.id.lp_weight_down, action(context, "weightDown", sessionId, 1451))
            views.setOnClickPendingIntent(R.id.lp_weight_up, action(context, "weightUp", sessionId, 1452))
            views.setOnClickPendingIntent(R.id.lp_reps_down, action(context, "repsDown", sessionId, 1453))
            views.setOnClickPendingIntent(R.id.lp_reps_up, action(context, "repsUp", sessionId, 1454))
            val restEnd = time(state.optString("restEndsAt"))
            val resting = !paused && restEnd != null && restEnd > now
            views.setViewVisibility(R.id.lp_rest_row, if (resting) View.VISIBLE else View.GONE)
            views.setViewVisibility(R.id.lp_done, View.GONE)
            views.setViewVisibility(R.id.lp_note, View.GONE)
            when {
                resting -> {
                    views.setChronometer(R.id.lp_rest, SystemClock.elapsedRealtime() + (restEnd!! - now), null, true)
                    views.setChronometerCountDown(R.id.lp_rest, true)
                    views.setOnClickPendingIntent(R.id.lp_rest_less, action(context, "restLess", sessionId, 1455))
                    views.setOnClickPendingIntent(R.id.lp_rest_more, action(context, "restMore", sessionId, 1456))
                    // ±15 s only where there is room for them beside the clock and ✓.
                    views.setViewVisibility(R.id.lp_rest_less, if (wide) View.VISIBLE else View.GONE)
                    views.setViewVisibility(R.id.lp_rest_more, if (wide) View.VISIBLE else View.GONE)
                    // The next set can be done before the rest is over.
                    val canLog = state.optBoolean("canLogSet", false)
                    views.setViewVisibility(R.id.lp_rest_done, if (canLog) View.VISIBLE else View.GONE)
                    if (canLog) views.setOnClickPendingIntent(R.id.lp_rest_done, action(context, "setDone", sessionId, 1458))
                }
                paused -> {
                    views.setViewVisibility(R.id.lp_note, View.VISIBLE)
                    views.setTextViewText(R.id.lp_note, "Paused")
                }
                state.optBoolean("canLogSet", false) -> {
                    views.setViewVisibility(R.id.lp_done, View.VISIBLE)
                    views.setOnClickPendingIntent(R.id.lp_done, action(context, "setDone", sessionId, 1457))
                }
                else -> {
                    views.setViewVisibility(R.id.lp_note, View.VISIBLE)
                    views.setTextViewText(R.id.lp_note, if (exercise == null) "All sets done" else "Open to log")
                }
            }
            return views
        }

        private fun idleViews(context: Context, training: LpWidgetData.Training?): RemoteViews {
            val views = RemoteViews(context.packageName, R.layout.lp_widget_workout)
            views.setOnClickPendingIntent(R.id.lp_widget_root, LpWidgetData.openApp(context, "/training", 1432))
            if (training == null) {
                views.setTextViewText(R.id.lp_label, "Open LifePortal to see your training")
                for (id in listOf(R.id.lp_stat1, R.id.lp_stat1_label, R.id.lp_stat2, R.id.lp_stat2_label, R.id.lp_third)) views.setTextViewText(id, "")
                views.setViewVisibility(R.id.lp_start, View.GONE)
                return views
            }
            // Home's Training card: this week, two figures, then the record or the last workout.
            val stats = training.stats.ifEmpty {
                listOf(Triple("Workouts", "${training.workoutsThisWeek}", null), Triple("Week streak", "${training.streakWeeks}", null))
            }
            views.setTextViewText(R.id.lp_label, training.subtitle ?: "this week")
            views.setTextViewText(R.id.lp_stat1, stats.getOrNull(0)?.second ?: "")
            views.setTextViewText(R.id.lp_stat1_label, stats.getOrNull(0)?.first ?: "")
            views.setTextViewText(R.id.lp_stat2, stats.getOrNull(1)?.second ?: "")
            views.setTextViewText(R.id.lp_stat2_label, stats.getOrNull(1)?.first ?: "")
            val third = stats.getOrNull(2)
            views.setTextViewText(
                R.id.lp_third,
                when {
                    third != null -> "${third.second}  ${third.first}"
                    training.nextWorkout != null -> "Next up · ${training.nextWorkout}"
                    else -> ""
                },
            )
            if (third?.third == "good") views.setTextColor(R.id.lp_third, ContextCompat.getColor(context, R.color.lp_widget_green))
            val start = if (training.planId != null && training.planWorkoutId != null) "/training?start=${training.planId}.${training.planWorkoutId}" else "/training"
            views.setViewVisibility(R.id.lp_start, View.VISIBLE)
            views.setOnClickPendingIntent(R.id.lp_start, LpWidgetData.openApp(context, start, 1434))
            return views
        }
    }
}
