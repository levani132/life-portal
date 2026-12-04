package one.lifeportal.app

import android.content.Context
import com.getcapacitor.JSObject
import org.json.JSONObject
import java.time.Instant

/**
 * LP-143: the home-screen widget's buttons on an open workout, done by the phone itself: − / + on
 * the next set's weight and reps (kept for the rest of that exercise's sets, until the workout
 * ends), and ±15 s on a running rest. They change what the workout notification and the widget
 * show at once; Set done then logs the changed numbers with the workout's key.
 */
object LpWorkoutAdjust {
    private fun prefs(context: Context) = context.getSharedPreferences("lp_live_workout", Context.MODE_PRIVATE)

    private fun overrides(context: Context): JSONObject =
        prefs(context).getString("overrides", null)?.let { runCatching { JSONObject(it) }.getOrNull() } ?: JSONObject()

    fun clear(context: Context) {
        prefs(context).edit().remove("overrides").apply()
    }

    /** The step of a weight: 2.5 kg, or 5 lb. */
    private fun weightStep(unit: String) = if (unit == "lb") 2268 else 2500

    fun adjustable(state: JSONObject?): Pair<Boolean, Boolean> {
        val measure = state?.optJSONObject("lockScreen")?.optJSONArray("steps")?.optJSONObject(0)?.optString("measure")
        return Pair(measure == "weight_reps", measure == "weight_reps" || measure == "bodyweight_reps")
    }

    /** What the page sent, with the widget's weights and reps on that exercise's planned sets. */
    fun apply(context: Context, state: JSObject): JSObject {
        val all = overrides(context)
        val lock = state.optJSONObject("lockScreen") ?: return state
        // Another workout: what was chosen for the last one does not carry over.
        val last = LpLiveWorkoutPlugin.lastState?.optString("sessionId")
        if (last != null && last != state.optString("sessionId")) {
            clear(context)
            return state
        }
        if (all.length() == 0) return state
        val unit = lock.optString("unit", "kg")
        val steps = lock.optJSONArray("steps") ?: return state
        for (i in 0 until steps.length()) {
            val step = steps.optJSONObject(i) ?: continue
            val change = all.optJSONObject(step.optString("workoutExerciseId")) ?: continue
            val body = step.optJSONObject("body") ?: continue
            if (step.optString("measure") == "weight_reps" && change.has("weightGrams")) body.put("weightGrams", change.getInt("weightGrams"))
            if (change.has("reps") && (body.has("reps") || step.optString("measure") == "weight_reps")) body.put("reps", change.getInt("reps"))
        }
        for (i in 0 until steps.length() - 1) {
            val next = steps.optJSONObject(i + 1) ?: continue
            if (!all.has(next.optString("workoutExerciseId"))) continue
            val detail = describe(next, unit) ?: continue
            steps.optJSONObject(i)?.optJSONObject("after")?.put("setDetail", detail)
        }
        val first = steps.optJSONObject(0)
        if (first != null && all.has(first.optString("workoutExerciseId"))) describe(first, unit)?.let { state.put("setDetail", it) }
        return state
    }

    /** − / + on the next set: that exercise's remaining sets follow. */
    fun adjust(context: Context, action: String, sessionId: String?) {
        val state = LpLiveWorkoutPlugin.lastState ?: return
        if (sessionId != null && state.optString("sessionId") != sessionId) return
        val first = state.optJSONObject("lockScreen")?.optJSONArray("steps")?.optJSONObject(0) ?: return
        val body = first.optJSONObject("body") ?: return
        val unit = state.optJSONObject("lockScreen")?.optString("unit", "kg") ?: "kg"
        val (canWeight, canReps) = adjustable(state)
        val change = JSONObject()
        if (body.has("weightGrams")) change.put("weightGrams", body.optInt("weightGrams"))
        if (body.has("reps")) change.put("reps", body.optInt("reps"))
        when {
            action == "weightUp" && canWeight -> change.put("weightGrams", change.optInt("weightGrams", 0) + weightStep(unit))
            action == "weightDown" && canWeight -> change.put("weightGrams", (change.optInt("weightGrams", 0) - weightStep(unit)).coerceAtLeast(0))
            action == "repsUp" && canReps -> change.put("reps", (change.optInt("reps", 0) + 1).coerceAtMost(999))
            action == "repsDown" && canReps -> change.put("reps", (change.optInt("reps", 1) - 1).coerceAtLeast(1))
            else -> return
        }
        val all = overrides(context).put(first.optString("workoutExerciseId"), change)
        prefs(context).edit().putString("overrides", all.toString()).apply()
        LpLiveWorkoutPlugin.show(context, apply(context, JSObject(state.toString())))
    }

    /** ±15 s on a running rest. */
    fun changeRest(context: Context, seconds: Long, sessionId: String?) {
        val state = LpLiveWorkoutPlugin.lastState ?: return
        if (sessionId != null && state.optString("sessionId") != sessionId) return
        val end = runCatching { Instant.parse(state.optString("restEndsAt")) }.getOrNull() ?: return
        if (end.toEpochMilli() <= System.currentTimeMillis()) return
        val moved = end.plusSeconds(seconds)
        val next = JSObject(state.toString())
        next.put("restEndsAt", (if (moved.isAfter(Instant.now())) moved else Instant.now()).toString())
        LpLiveWorkoutPlugin.show(context, next)
    }

    /** "62.5 kg × 8", "+10 kg × 6", "12 reps": as the app writes a set. */
    fun describe(step: JSONObject, unit: String): String? {
        val body = step.optJSONObject("body") ?: return null
        val weight = body.optInt("weightGrams", 0)
        val reps = body.optInt("reps", 0)
        return when (step.optString("measure")) {
            "weight_reps" -> "${formatWeight(weight, unit)} × $reps"
            "bodyweight_reps" -> if (weight > 0) "+${formatWeight(weight, unit)} × $reps" else "$reps reps"
            else -> null
        }
    }

    fun formatWeight(grams: Int, unit: String): String {
        val value = if (unit == "lb") grams / 453.59237 else grams / 1000.0
        val rounded = Math.round(value * 100) / 100.0
        val text = if (rounded == Math.floor(rounded)) rounded.toLong().toString() else rounded.toBigDecimal().stripTrailingZeros().toPlainString()
        return "$text ${if (unit == "lb") "lb" else "kg"}"
    }
}
