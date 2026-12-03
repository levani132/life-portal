package one.lifeportal.app

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.work.BackoffPolicy
import androidx.work.Constraints
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.Worker
import androidx.work.WorkerParameters
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import java.io.File
import java.io.IOException
import java.util.concurrent.TimeUnit
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONArray
import org.json.JSONObject

/**
 * LP-138: what waits to be sent, sent by the phone while the app is closed. The web app keeps a
 * copy of its outbox here (`lib/native-outbox.ts`: only the writes the phone may send, in order)
 * and a key tied to its sign-in. When there is something to send, a WorkManager job waits for a
 * connection, trades the key for a short token (it may only send Training, Food and Social
 * writes) and sends each write with its own `Idempotency-Key`, so the app sending it again later
 * is answered from the server's replay. A refused write stops the run and the phone says so with
 * a notification; the app's sync sheet then has it.
 */
@CapacitorPlugin(name = "LpOutbox")
class LpOutboxPlugin : Plugin() {
    @PluginMethod
    fun setKey(call: PluginCall) {
        prefs(context).edit()
            .putString("tokenUrl", call.getString("tokenUrl"))
            .putString("apiBase", call.getString("apiBase"))
            .putString("key", call.getString("key"))
            .putString("userId", call.getString("userId"))
            .apply()
        call.resolve()
    }

    @PluginMethod
    fun mirror(call: PluginCall) {
        val userId = call.getString("userId")
        val items = call.getArray("items") ?: JSONArray()
        if (userId == null || prefs(context).getString("userId", null) != userId) {
            // Another account's key (or none yet): nothing of this one is sent in the background.
            call.resolve()
            return
        }
        save(context, items)
        schedule(context, items.length() > 0)
        call.resolve()
    }

    @PluginMethod
    fun clear(call: PluginCall) {
        prefs(context).edit().clear().apply()
        file(context).delete()
        schedule(context, false)
        call.resolve()
    }

    companion object {
        private const val WORK = "lp-outbox"
        private const val CHANNEL = "sync"

        fun prefs(context: Context) = context.getSharedPreferences("lp_outbox", Context.MODE_PRIVATE)

        fun file(context: Context) = File(context.filesDir, "lp-outbox.json")

        fun load(context: Context): JSONArray = try {
            JSONArray(file(context).readText())
        } catch (_: Exception) {
            JSONArray()
        }

        fun save(context: Context, items: JSONArray) {
            val target = file(context)
            val temp = File(target.parentFile, "lp-outbox.tmp")
            temp.writeText(items.toString())
            temp.renameTo(target)
        }

        fun schedule(context: Context, pending: Boolean) {
            val manager = WorkManager.getInstance(context)
            if (!pending) {
                manager.cancelUniqueWork(WORK)
                return
            }
            val request = OneTimeWorkRequestBuilder<LpOutboxWorker>()
                .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
                .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 30, TimeUnit.SECONDS)
                .build()
            manager.enqueueUniqueWork(WORK, ExistingWorkPolicy.KEEP, request)
        }

        fun needsYou(context: Context) {
            if (!LpLiveWorkoutPlugin.canNotify(context)) return
            if (Build.VERSION.SDK_INT >= 26) {
                context.getSystemService(NotificationManager::class.java).createNotificationChannel(
                    NotificationChannel(CHANNEL, "Changes waiting to sync", NotificationManager.IMPORTANCE_DEFAULT),
                )
            }
            val open = PendingIntent.getActivity(
                context, 7, Intent(context, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK), PendingIntent.FLAG_IMMUTABLE,
            )
            val notification = NotificationCompat.Builder(context, CHANNEL)
                .setSmallIcon(R.mipmap.ic_launcher_monochrome)
                .setContentTitle("A change needs you")
                .setContentText("Something you saved offline could not be sent. Open LifePortal to choose what to keep.")
                .setContentIntent(open)
                .setAutoCancel(true)
                .build()
            NotificationManagerCompat.from(context).notify(4201, notification)
        }
    }
}

class LpOutboxWorker(context: Context, params: WorkerParameters) : Worker(context, params) {
    private val client = OkHttpClient.Builder().connectTimeout(15, TimeUnit.SECONDS).readTimeout(30, TimeUnit.SECONDS).build()
    private val json = "application/json".toMediaType()

    override fun doWork(): Result {
        val context = applicationContext
        val prefs = LpOutboxPlugin.prefs(context)
        val tokenUrl = prefs.getString("tokenUrl", null) ?: return Result.success()
        val apiBase = prefs.getString("apiBase", null) ?: return Result.success()
        val key = prefs.getString("key", null) ?: return Result.success()
        var items = LpOutboxPlugin.load(context)
        if (items.length() == 0) return Result.success()

        val token = try {
            client.newCall(
                Request.Builder().url(tokenUrl).header("x-sync-key", key).post("{}".toRequestBody(json)).build(),
            ).execute().use { response ->
                if (response.code == 401) {
                    // Signed out: nothing more is sent from here until the app gives a new key.
                    prefs.edit().remove("key").apply()
                    return Result.success()
                }
                if (!response.isSuccessful) return Result.retry()
                JSONObject(response.body?.string() ?: "{}").optString("accessToken")
            }
        } catch (_: IOException) {
            return Result.retry()
        }
        if (token.isEmpty()) return Result.retry()

        while (items.length() > 0) {
            val item = items.getJSONObject(0)
            val method = item.optString("method", "POST")
            val body = if (item.has("body")) item.get("body").toString() else null
            val ageSeconds = (System.currentTimeMillis() - item.optLong("createdAt", System.currentTimeMillis())) / 1000
            val request = Request.Builder()
                .url(apiBase + item.optString("path"))
                .header("Authorization", "Bearer $token")
                .header("Idempotency-Key", item.optString("id"))
                .header("X-Queued-Age", ageSeconds.coerceAtLeast(0).toString())
                .method(method, if (method == "DELETE" && body == null) null else (body ?: "{}").toRequestBody(json))
                .build()
            val outcome = try {
                client.newCall(request).execute().use { response ->
                    val text = response.body?.string() ?: ""
                    when {
                        response.isSuccessful -> "sent"
                        response.code == 401 -> "stop"
                        response.code >= 500 || response.code == 408 || response.code == 429 -> "later"
                        response.code == 409 && text.contains("IDEMPOTENCY_IN_PROGRESS") -> "later"
                        else -> "refused"
                    }
                }
            } catch (_: IOException) {
                "later"
            }
            when (outcome) {
                "sent" -> {
                    val rest = JSONArray()
                    for (i in 1 until items.length()) rest.put(items.get(i))
                    items = rest
                    LpOutboxPlugin.save(context, items)
                }
                "later" -> return Result.retry()
                "refused" -> {
                    // The app's sync sheet has it; nothing after it may overtake it.
                    LpOutboxPlugin.needsYou(context)
                    return Result.success()
                }
                else -> return Result.success()
            }
        }
        return Result.success()
    }
}
