package one.lifeportal.app

import android.content.Context
import androidx.health.connect.client.HealthConnectClient
import androidx.health.connect.client.HealthConnectFeatures
import androidx.health.connect.client.changes.UpsertionChange
import androidx.health.connect.client.records.WeightRecord
import androidx.health.connect.client.request.ChangesTokenRequest
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.NetworkType
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import org.json.JSONArray
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.time.ZoneId
import java.util.concurrent.TimeUnit

/**
 * LP-133: a scale's weigh-in reaches LifePortal while the app is closed. Health Connect does not
 * wake apps, so this job runs about every 15 minutes (WorkManager), reads new weights through the
 * changes feed (never LifePortal's own), keeps the latest per day and posts them with the phone's
 * upload key (`POST /nutrition/health/device-upload`), never the person's session. The token moves
 * only after a delivered upload. Reading in the background needs Health Connect's background-read
 * permission; without it the job does nothing and the app sends weights when it opens.
 *
 * The key is kept in the app's private storage (`MODE_PRIVATE`), readable by this app alone; it can
 * only send health readings to one account, and Disconnect revokes it on the server.
 */
class LpHealthWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {
    override suspend fun doWork(): Result {
        val prefs = prefs(applicationContext)
        val url = prefs.getString("url", null) ?: return Result.success()
        val key = prefs.getString("key", null) ?: return Result.success()
        if (HealthConnectClient.getSdkStatus(applicationContext) != HealthConnectClient.SDK_AVAILABLE) return Result.success()
        val client = HealthConnectClient.getOrCreate(applicationContext)
        val background = client.features.getFeatureStatus(HealthConnectFeatures.FEATURE_READ_HEALTH_DATA_IN_BACKGROUND) ==
            HealthConnectFeatures.FEATURE_STATUS_AVAILABLE
        if (!background) return Result.success()

        var token = prefs.getString("weightToken", null)
        if (token == null) {
            // The first run only marks where to start: earlier weights came with the app's own syncs.
            prefs.edit().putString("weightToken", client.getChangesToken(ChangesTokenRequest(setOf(WeightRecord::class)))).apply()
            return Result.success()
        }
        val latest = mutableMapOf<String, Pair<Long, Double>>()
        var next: String = token
        do {
            val response = client.getChanges(next)
            if (response.changesTokenExpired) {
                prefs.edit().putString("weightToken", client.getChangesToken(ChangesTokenRequest(setOf(WeightRecord::class)))).apply()
                return Result.success()
            }
            for (change in response.changes) {
                val record = (change as? UpsertionChange)?.record as? WeightRecord ?: continue
                if (record.metadata.dataOrigin.packageName == applicationContext.packageName) continue
                val day = record.time.atZone(ZoneId.systemDefault()).toLocalDate().toString()
                val at = record.time.toEpochMilli()
                val kept = latest[day]
                if (kept == null || at >= kept.first) latest[day] = at to record.weight.inGrams
            }
            next = response.nextChangesToken
        } while (response.hasMore)

        val weights = JSONArray()
        for ((day, reading) in latest) {
            val grams = Math.round(reading.second).toInt()
            if (grams in 20_000..400_000) weights.put(JSONObject().put("day", day).put("weightGrams", grams))
        }
        if (weights.length() > 0) {
            val sent = try {
                post(url, key, JSONObject().put("provider", "healthConnect").put("hours", JSONArray()).put("weights", weights).toString())
            } catch (_: Exception) {
                false
            }
            if (!sent) return Result.retry()
        }
        prefs.edit().putString("weightToken", next).apply()
        return Result.success()
    }

    private fun post(address: String, key: String, body: String): Boolean {
        val connection = URL(address).openConnection() as HttpURLConnection
        return try {
            connection.requestMethod = "POST"
            connection.doOutput = true
            connection.connectTimeout = 15_000
            connection.readTimeout = 15_000
            connection.setRequestProperty("content-type", "application/json")
            connection.setRequestProperty("x-health-key", key)
            connection.outputStream.use { it.write(body.toByteArray()) }
            connection.responseCode in 200..299
        } finally {
            connection.disconnect()
        }
    }

    companion object {
        private const val WORK = "lp-health-weights"

        private fun prefs(context: Context) = context.getSharedPreferences("lp-health-upload", Context.MODE_PRIVATE)

        fun save(context: Context, url: String, key: String) {
            prefs(context).edit().putString("url", url).putString("key", key).apply()
        }

        fun clear(context: Context) {
            prefs(context).edit().clear().apply()
            WorkManager.getInstance(context).cancelUniqueWork(WORK)
        }

        fun schedule(context: Context) {
            val request = PeriodicWorkRequestBuilder<LpHealthWorker>(15, TimeUnit.MINUTES)
                .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
                .build()
            WorkManager.getInstance(context).enqueueUniquePeriodicWork(WORK, ExistingPeriodicWorkPolicy.KEEP, request)
        }
    }
}
