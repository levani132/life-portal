package one.lifeportal.app

import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.Context

/** LP-143: the next planned workout on the home screen, with this week's count and the week streak. */
class LpWorkoutWidget : AppWidgetProvider() {
    override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) = draw(context, manager, ids)

    companion object {
        fun draw(context: Context, manager: AppWidgetManager, ids: IntArray) {
            val training = LpWidgetData.read(context)?.training
            for (id in ids) {
                val views = android.widget.RemoteViews(context.packageName, R.layout.lp_widget_workout)
                views.setOnClickPendingIntent(R.id.lp_widget_root, LpWidgetData.openApp(context, "/training", 1432))
                if (training == null) {
                    views.setTextViewText(R.id.lp_label, "")
                    views.setTextViewText(R.id.lp_workout, "Open LifePortal to see your training")
                    views.setTextViewText(R.id.lp_plan, "")
                    views.setTextViewText(R.id.lp_week, "")
                    views.setTextViewText(R.id.lp_streak, "")
                } else {
                    views.setTextViewText(R.id.lp_streak, if (training.streakWeeks > 1) "🔥 ${training.streakWeeks} wk" else "")
                    views.setTextViewText(R.id.lp_label, if (training.inProgress) "In progress" else if (training.nextWorkout == null) "No plan yet" else "Next up")
                    views.setTextViewText(R.id.lp_workout, if (training.inProgress) "Your workout" else training.nextWorkout ?: "Start a workout")
                    views.setTextViewText(R.id.lp_plan, if (training.inProgress) "" else training.nextPlan ?: "")
                    views.setTextViewText(R.id.lp_week, "${training.workoutsThisWeek} this week")
                }
                manager.updateAppWidget(id, views)
            }
        }
    }
}
