package one.lifeportal.app

import android.content.Context
import android.content.pm.PackageManager
import androidx.activity.result.ActivityResult
import androidx.health.connect.client.HealthConnectClient
import androidx.health.connect.client.PermissionController
import androidx.health.connect.client.changes.DeletionChange
import androidx.health.connect.client.changes.UpsertionChange
import androidx.health.connect.client.permission.HealthPermission
import androidx.health.connect.client.records.ActiveCaloriesBurnedRecord
import androidx.health.connect.client.records.DistanceRecord
import androidx.health.connect.client.records.ExerciseSessionRecord
import androidx.health.connect.client.records.NutritionRecord
import androidx.health.connect.client.records.Record
import androidx.health.connect.client.records.StepsRecord
import androidx.health.connect.client.records.WeightRecord
import androidx.health.connect.client.records.metadata.DataOrigin
import androidx.health.connect.client.records.metadata.Metadata
import androidx.health.connect.client.request.AggregateGroupByDurationRequest
import androidx.health.connect.client.request.AggregateRequest
import androidx.health.connect.client.request.ChangesTokenRequest
import androidx.health.connect.client.request.ReadRecordsRequest
import androidx.health.connect.client.time.TimeRangeFilter
import androidx.health.connect.client.units.Energy
import androidx.health.connect.client.units.Mass
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.ActivityCallback
import com.getcapacitor.annotation.CapacitorPlugin
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import java.time.Duration
import java.time.Instant
import java.time.ZoneId
import java.time.ZoneOffset

/**
 * LP-133: Health Connect, the Android counterpart of `LpHealthPlugin.swift`, with the same name and
 * calls, so the web app (`lib/native-health.ts`) does not care which phone it runs on:
 *
 * - `readActivity`: steps and active calories as hourly totals (`aggregateGroupByDuration`, which
 *   merges apps by Health Connect's own priority, so nothing is counted twice).
 * - `readWeights`, `readWorkouts`: weights, and other apps' exercise sessions through the changes
 *   feed (the "anchor" is Health Connect's changes token), deletions included. Never our own.
 * - `write*`: our workouts, weigh-ins and meals, with `clientRecordId` / version, so writing again
 *   replaces; a day's meals first delete what LifePortal wrote for that day.
 * - `setBackgroundUpload`: a scale's weigh-in arrives while the app is closed through a periodic
 *   job (`LpHealthWorker`), sent with the phone's upload key, never the person's session.
 */
@CapacitorPlugin(name = "LpHealth")
class LpHealthPlugin : Plugin() {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

    private fun client(): HealthConnectClient? =
        if (HealthConnectClient.getSdkStatus(context) == HealthConnectClient.SDK_AVAILABLE) HealthConnectClient.getOrCreate(context) else null

    private fun launch(call: PluginCall, block: suspend (HealthConnectClient) -> Unit) {
        val client = client()
        if (client == null) {
            call.reject("Health Connect is not available on this phone.", "unavailable")
            return
        }
        scope.launch {
            try {
                block(client)
            } catch (error: Exception) {
                call.reject(error.message ?: "Health Connect refused.", error)
            }
        }
    }

    @PluginMethod
    fun isAvailable(call: PluginCall) {
        call.resolve(JSObject().put("available", client() != null))
    }

    @PluginMethod
    fun requestAuthorization(call: PluginCall) = ask(call, READ)

    @PluginMethod
    fun requestWriteAuthorization(call: PluginCall) {
        val kinds = kinds(call)
        ask(call, READ + kinds.flatMap { WRITE[it] ?: emptySet() })
    }

    @PluginMethod
    fun writeStatus(call: PluginCall) = launch(call) { client ->
        val granted = client.permissionController.getGrantedPermissions()
        val result = JSObject()
        for (kind in kinds(call).ifEmpty { WRITE.keys.toList() }) result.put(kind, granted.containsAll(WRITE[kind] ?: emptySet()))
        call.resolve(result)
    }

    private fun ask(call: PluginCall, permissions: Set<String>) {
        if (client() == null) {
            call.reject("Health Connect is not available on this phone.", "unavailable")
            return
        }
        val intent = PermissionController.createRequestPermissionResultContract().createIntent(context, permissions)
        startActivityForResult(call, intent, "permissionsAnswered")
    }

    @ActivityCallback
    private fun permissionsAnswered(call: PluginCall, result: ActivityResult) {
        val granted = PermissionController.createRequestPermissionResultContract().parseResult(result.resultCode, result.data)
        val answer = JSObject().put("granted", granted.isNotEmpty())
        for ((kind, permissions) in WRITE) answer.put(kind, granted.containsAll(permissions))
        call.resolve(answer)
    }

    @PluginMethod
    fun readActivity(call: PluginCall) = launch(call) { client ->
        val since = instant(call.getString("since")) ?: throw IllegalArgumentException("A valid `since` is required.")
        val groups = client.aggregateGroupByDuration(
            AggregateGroupByDurationRequest(
                metrics = setOf(StepsRecord.COUNT_TOTAL, ActiveCaloriesBurnedRecord.ACTIVE_CALORIES_TOTAL),
                timeRangeFilter = TimeRangeFilter.between(since, Instant.now()),
                timeRangeSlicer = Duration.ofHours(1),
            ),
        )
        val hours = JSArray()
        for (group in groups) {
            group.result[StepsRecord.COUNT_TOTAL]?.takeIf { it > 0 }?.let {
                hours.put(hour("steps", group.startTime, group.endTime, it.toDouble()))
            }
            group.result[ActiveCaloriesBurnedRecord.ACTIVE_CALORIES_TOTAL]?.inKilocalories?.takeIf { it > 0 }?.let {
                hours.put(hour("activeEnergy", group.startTime, group.endTime, it))
            }
        }
        call.resolve(JSObject().put("hours", hours))
    }

    private fun hour(type: String, start: Instant, end: Instant, value: Double) =
        JSObject().put("type", type).put("start", start.toString()).put("end", end.toString()).put("value", value)

    @PluginMethod
    fun readWeights(call: PluginCall) = launch(call) { client ->
        val since = instant(call.getString("since")) ?: throw IllegalArgumentException("A valid `since` is required.")
        val weights = JSArray()
        for (record in readAll(client, WeightRecord::class, TimeRangeFilter.after(since))) {
            if (record.metadata.dataOrigin.packageName == context.packageName) continue
            weights.put(JSObject().put("id", record.metadata.id).put("at", record.time.toString()).put("grams", record.weight.inGrams))
        }
        call.resolve(JSObject().put("weights", weights))
    }

    /** Other apps' exercise sessions since `anchor` (a changes token), or the last 60 days without one. */
    @PluginMethod
    fun readWorkouts(call: PluginCall) = launch(call) { client ->
        val workouts = JSArray()
        val deleted = JSArray()
        var token = call.getString("anchor")
        if (token == null) {
            token = client.getChangesToken(ChangesTokenRequest(setOf(ExerciseSessionRecord::class)))
            val since = Instant.now().minus(Duration.ofDays(60))
            for (session in readAll(client, ExerciseSessionRecord::class, TimeRangeFilter.after(since))) {
                workout(client, session)?.let { workouts.put(it) }
            }
        } else {
            do {
                val response = client.getChanges(token!!)
                if (response.changesTokenExpired) {
                    // Too old: start again from now (the server keeps what it has).
                    token = client.getChangesToken(ChangesTokenRequest(setOf(ExerciseSessionRecord::class)))
                    break
                }
                for (change in response.changes) {
                    when (change) {
                        is UpsertionChange -> (change.record as? ExerciseSessionRecord)?.let { session -> workout(client, session)?.let { workouts.put(it) } }
                        is DeletionChange -> deleted.put(change.recordId)
                    }
                }
                token = response.nextChangesToken
            } while (response.hasMore)
        }
        call.resolve(JSObject().put("workouts", workouts).put("deleted", deleted).put("anchor", token))
    }

    private suspend fun workout(client: HealthConnectClient, session: ExerciseSessionRecord): JSObject? {
        val origin = session.metadata.dataOrigin
        if (origin.packageName == context.packageName) return null
        val totals = runCatching {
            client.aggregate(
                AggregateRequest(
                    metrics = setOf(ActiveCaloriesBurnedRecord.ACTIVE_CALORIES_TOTAL, DistanceRecord.DISTANCE_TOTAL),
                    timeRangeFilter = TimeRangeFilter.between(session.startTime, session.endTime),
                    dataOriginFilter = setOf(DataOrigin(origin.packageName)),
                ),
            )
        }.getOrNull()
        val day = session.startTime.atZone(ZoneId.systemDefault()).toLocalDate().toString()
        val result = JSObject()
            .put("healthId", session.metadata.id)
            .put("activity", activity(session.exerciseType))
            .put("sourceName", appName(origin.packageName))
            .put("startedAt", session.startTime.toString())
            .put("endedAt", session.endTime.toString())
            .put("day", day)
            .put("durationSeconds", Duration.between(session.startTime, session.endTime).seconds.toInt())
        totals?.get(ActiveCaloriesBurnedRecord.ACTIVE_CALORIES_TOTAL)?.inKilocalories?.let { if (it > 0) result.put("energyKcal", Math.round(it).toInt()) }
        totals?.get(DistanceRecord.DISTANCE_TOTAL)?.inMeters?.let { if (it > 0) result.put("distanceMeters", Math.round(it).toInt()) }
        return result
    }

    private fun appName(packageName: String): String = try {
        val info = context.packageManager.getApplicationInfo(packageName, 0)
        context.packageManager.getApplicationLabel(info).toString()
    } catch (_: PackageManager.NameNotFoundException) {
        packageName
    }

    @PluginMethod
    fun writeWorkouts(call: PluginCall) = launch(call) { client ->
        val records = rows(call, "workouts").mapNotNull { row ->
            val start = instant(row.optString("start")) ?: return@mapNotNull null
            val end = instant(row.optString("end")) ?: return@mapNotNull null
            if (!end.isAfter(start)) return@mapNotNull null
            ExerciseSessionRecord(
                startTime = start,
                startZoneOffset = offset(start),
                endTime = end,
                endZoneOffset = offset(end),
                exerciseType = ExerciseSessionRecord.EXERCISE_TYPE_STRENGTH_TRAINING,
                metadata = Metadata.manualEntry(clientRecordId = "lifeportal:" + row.optString("id"), clientRecordVersion = row.optLong("version")),
            )
        }
        if (records.isNotEmpty()) client.insertRecords(records)
        call.resolve(JSObject().put("saved", records.size))
    }

    @PluginMethod
    fun writeWeights(call: PluginCall) = launch(call) { client ->
        val records = rows(call, "weights").mapNotNull { row ->
            val at = instant(row.optString("at")) ?: return@mapNotNull null
            WeightRecord(
                time = at,
                zoneOffset = offset(at),
                weight = Mass.grams(row.optDouble("grams")),
                metadata = Metadata.manualEntry(clientRecordId = "lifeportal:" + row.optString("id"), clientRecordVersion = row.optLong("version")),
            )
        }
        if (records.isNotEmpty()) client.insertRecords(records)
        call.resolve(JSObject().put("saved", records.size))
    }

    @PluginMethod
    fun writeMeals(call: PluginCall) = launch(call) { client ->
        val start = instant(call.getString("start")) ?: throw IllegalArgumentException("`start` is required.")
        val end = instant(call.getString("end")) ?: throw IllegalArgumentException("`end` is required.")
        // An app can delete only what it wrote itself: this is LifePortal's meals of that day.
        client.deleteRecords(NutritionRecord::class, TimeRangeFilter.between(start, end))
        val records = rows(call, "meals").mapNotNull { row ->
            val at = instant(row.optString("at")) ?: return@mapNotNull null
            NutritionRecord(
                startTime = at,
                startZoneOffset = offset(at),
                endTime = at.plusSeconds(60),
                endZoneOffset = offset(at),
                energy = Energy.kilocalories(row.optDouble("kcal")),
                protein = Mass.grams(row.optDouble("proteinG")),
                totalCarbohydrate = Mass.grams(row.optDouble("carbG")),
                totalFat = Mass.grams(row.optDouble("fatG")),
                metadata = Metadata.manualEntry(clientRecordId = "lifeportal:" + row.optString("id")),
            )
        }
        if (records.isNotEmpty()) client.insertRecords(records)
        call.resolve(JSObject().put("saved", records.size))
    }

    @PluginMethod
    fun setBackgroundUpload(call: PluginCall) {
        val url = call.getString("url")
        val key = call.getString("key")
        if (url == null || key == null) {
            call.reject("`url` and `key` are required.")
            return
        }
        LpHealthWorker.save(context, url, key)
        LpHealthWorker.schedule(context)
        call.resolve()
    }

    @PluginMethod
    fun clearBackgroundUpload(call: PluginCall) {
        LpHealthWorker.clear(context)
        call.resolve()
    }

    private fun kinds(call: PluginCall): List<String> = call.getArray("kinds")?.toList<String>() ?: emptyList()

    private fun rows(call: PluginCall, key: String): List<org.json.JSONObject> {
        val array = call.getArray(key) ?: return emptyList()
        return (0 until array.length()).mapNotNull { array.optJSONObject(it) }
    }

    companion object {
        val READ: Set<String> = setOf(
            HealthPermission.getReadPermission(StepsRecord::class),
            HealthPermission.getReadPermission(ActiveCaloriesBurnedRecord::class),
            HealthPermission.getReadPermission(WeightRecord::class),
            HealthPermission.getReadPermission(ExerciseSessionRecord::class),
            HealthPermission.getReadPermission(DistanceRecord::class),
        )
        val WRITE: Map<String, Set<String>> = mapOf(
            "workouts" to setOf(HealthPermission.getWritePermission(ExerciseSessionRecord::class)),
            "weight" to setOf(HealthPermission.getWritePermission(WeightRecord::class)),
            "nutrition" to setOf(HealthPermission.getWritePermission(NutritionRecord::class)),
        )

        fun instant(text: String?): Instant? = try {
            if (text.isNullOrEmpty()) null else Instant.parse(text)
        } catch (_: Exception) {
            null
        }

        fun offset(at: Instant): ZoneOffset = ZoneId.systemDefault().rules.getOffset(at)

        /** Every record of a type in a range, following the pages. */
        suspend fun <T : Record> readAll(client: HealthConnectClient, type: kotlin.reflect.KClass<T>, range: TimeRangeFilter): List<T> {
            val all = mutableListOf<T>()
            var page: String? = null
            do {
                val response = client.readRecords(ReadRecordsRequest(recordType = type, timeRangeFilter = range, pageToken = page))
                all.addAll(response.records)
                page = response.pageToken
            } while (page != null)
            return all
        }

        /** Health Connect's exercise types, in the groups Training shows (`EXTERNAL_WORKOUT_ACTIVITIES`). */
        fun activity(type: Int): String = when (type) {
            ExerciseSessionRecord.EXERCISE_TYPE_RUNNING, ExerciseSessionRecord.EXERCISE_TYPE_RUNNING_TREADMILL -> "run"
            ExerciseSessionRecord.EXERCISE_TYPE_WALKING -> "walk"
            ExerciseSessionRecord.EXERCISE_TYPE_HIKING -> "hike"
            ExerciseSessionRecord.EXERCISE_TYPE_BIKING, ExerciseSessionRecord.EXERCISE_TYPE_BIKING_STATIONARY -> "ride"
            ExerciseSessionRecord.EXERCISE_TYPE_SWIMMING_POOL, ExerciseSessionRecord.EXERCISE_TYPE_SWIMMING_OPEN_WATER -> "swim"
            ExerciseSessionRecord.EXERCISE_TYPE_STRENGTH_TRAINING, ExerciseSessionRecord.EXERCISE_TYPE_WEIGHTLIFTING,
            ExerciseSessionRecord.EXERCISE_TYPE_CALISTHENICS -> "strength"
            ExerciseSessionRecord.EXERCISE_TYPE_HIGH_INTENSITY_INTERVAL_TRAINING, ExerciseSessionRecord.EXERCISE_TYPE_BOOT_CAMP -> "hiit"
            ExerciseSessionRecord.EXERCISE_TYPE_YOGA, ExerciseSessionRecord.EXERCISE_TYPE_PILATES,
            ExerciseSessionRecord.EXERCISE_TYPE_STRETCHING -> "yoga"
            ExerciseSessionRecord.EXERCISE_TYPE_ROWING, ExerciseSessionRecord.EXERCISE_TYPE_ROWING_MACHINE -> "row"
            ExerciseSessionRecord.EXERCISE_TYPE_ELLIPTICAL, ExerciseSessionRecord.EXERCISE_TYPE_STAIR_CLIMBING,
            ExerciseSessionRecord.EXERCISE_TYPE_STAIR_CLIMBING_MACHINE -> "elliptical"
            ExerciseSessionRecord.EXERCISE_TYPE_DANCING -> "dance"
            ExerciseSessionRecord.EXERCISE_TYPE_SOCCER, ExerciseSessionRecord.EXERCISE_TYPE_BASKETBALL,
            ExerciseSessionRecord.EXERCISE_TYPE_TENNIS, ExerciseSessionRecord.EXERCISE_TYPE_BADMINTON,
            ExerciseSessionRecord.EXERCISE_TYPE_VOLLEYBALL, ExerciseSessionRecord.EXERCISE_TYPE_FOOTBALL_AMERICAN,
            ExerciseSessionRecord.EXERCISE_TYPE_RUGBY, ExerciseSessionRecord.EXERCISE_TYPE_ICE_HOCKEY,
            ExerciseSessionRecord.EXERCISE_TYPE_HANDBALL, ExerciseSessionRecord.EXERCISE_TYPE_BASEBALL,
            ExerciseSessionRecord.EXERCISE_TYPE_GOLF, ExerciseSessionRecord.EXERCISE_TYPE_BOXING,
            ExerciseSessionRecord.EXERCISE_TYPE_MARTIAL_ARTS, ExerciseSessionRecord.EXERCISE_TYPE_ROCK_CLIMBING,
            ExerciseSessionRecord.EXERCISE_TYPE_SKIING, ExerciseSessionRecord.EXERCISE_TYPE_SNOWBOARDING,
            ExerciseSessionRecord.EXERCISE_TYPE_SURFING, ExerciseSessionRecord.EXERCISE_TYPE_SQUASH,
            ExerciseSessionRecord.EXERCISE_TYPE_TABLE_TENNIS -> "sport"
            else -> "other"
        }
    }
}
