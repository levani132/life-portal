package one.lifeportal.app

import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.Context
import android.os.Bundle
import android.view.View
import android.widget.RemoteViews
import androidx.core.content.ContextCompat
import kotlin.math.abs

/** LP-143: today's food on the home screen: calories left as a ring, protein and the logging streak. */
class LpTodayWidget : AppWidgetProvider() {
    override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) = draw(context, manager, ids)

    override fun onAppWidgetOptionsChanged(context: Context, manager: AppWidgetManager, id: Int, options: Bundle) =
        draw(context, manager, intArrayOf(id))

    companion object {
        fun draw(context: Context, manager: AppWidgetManager, ids: IntArray) {
            val snapshot = LpWidgetData.read(context)
            for (id in ids) {
                val views = RemoteViews(context.packageName, R.layout.lp_widget_today)
                views.setOnClickPendingIntent(R.id.lp_widget_root, LpWidgetData.openApp(context, "/nutrition", 1430))
                val food = snapshot?.let { LpWidgetData.foodNow(it) }
                if (snapshot == null || food == null) {
                    views.setViewVisibility(R.id.lp_ring_column, View.GONE)
                    views.setViewVisibility(R.id.lp_detail_column, View.GONE)
                    views.setViewVisibility(R.id.lp_empty, View.VISIBLE)
                    manager.updateAppWidget(id, views)
                    continue
                }
                views.setViewVisibility(R.id.lp_empty, View.GONE)
                views.setViewVisibility(R.id.lp_ring_column, View.VISIBLE)
                val left = food.targetKcal?.let { it - food.eatenKcal }
                views.setTextViewText(R.id.lp_kcal, LpWidgetData.number(left?.let { abs(it) } ?: food.eatenKcal))
                views.setTextViewText(R.id.lp_kcal_label, if (left == null) "kcal" else if (left >= 0) "kcal left" else "kcal over")
                views.setTextViewText(R.id.lp_streak, if (food.streakDays > 1) "🔥 ${food.streakDays}" else "")
                val progress = food.targetKcal?.takeIf { it > 0 }?.let { food.eatenKcal.toFloat() / it } ?: 0f
                val ringColor = ContextCompat.getColor(context, if ((left ?: 0) < 0) R.color.lp_widget_red else R.color.lp_widget_green)
                views.setImageViewBitmap(R.id.lp_ring, LpWidgetData.ring(progress, ContextCompat.getColor(context, R.color.lp_widget_track), ringColor))
                val protein = food.proteinTargetG?.let { "Protein ${food.proteinEatenG} / $it g" } ?: "Protein ${food.proteinEatenG} g"

                val wide = manager.getAppWidgetOptions(id).getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH) >= 220
                views.setViewVisibility(R.id.lp_detail_column, if (wide) View.VISIBLE else View.GONE)
                views.setViewVisibility(R.id.lp_protein_small, if (wide) View.GONE else View.VISIBLE)
                views.setTextViewText(R.id.lp_protein_small, protein)
                if (wide) {
                    views.setTextViewText(R.id.lp_eaten, "${LpWidgetData.number(food.eatenKcal)}${food.targetKcal?.let { " of ${LpWidgetData.number(it)}" } ?: ""} kcal eaten")
                    views.setTextViewText(R.id.lp_protein, protein)
                    val proteinShare = food.proteinTargetG?.takeIf { it > 0 }?.let { (food.proteinEatenG * 100 / it).coerceIn(0, 100) }
                    views.setViewVisibility(R.id.lp_protein_bar, if (proteinShare == null) View.GONE else View.VISIBLE)
                    views.setProgressBar(R.id.lp_protein_bar, 100, proteinShare ?: 0, false)
                    val training = snapshot.training
                    views.setViewVisibility(R.id.lp_next, if (training == null) View.GONE else View.VISIBLE)
                    if (training != null) {
                        views.setTextViewText(
                            R.id.lp_next,
                            when {
                                training.inProgress -> "Workout in progress"
                                training.nextWorkout != null -> "Next: ${training.nextWorkout}"
                                else -> "${training.workoutsThisWeek} workouts this week"
                            },
                        )
                        views.setOnClickPendingIntent(R.id.lp_next, LpWidgetData.openApp(context, "/training", 1431))
                    }
                }
                manager.updateAppWidget(id, views)
            }
        }
    }
}
