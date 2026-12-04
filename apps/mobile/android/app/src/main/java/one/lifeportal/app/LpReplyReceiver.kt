package one.lifeportal.app

import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.app.RemoteInput
import java.util.UUID
import java.util.concurrent.TimeUnit
import kotlin.concurrent.thread
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject

/**
 * LP-134: a reply typed into a message notification, sent by the phone without opening the app.
 * It uses the same key as the background outbox (LP-138): traded for a short token whose scope
 * allows sending a message to a conversation and nothing else in Messages. The text is sent once
 * and never stored on the phone; if it cannot be sent, the notification comes back saying so,
 * and tapping it opens the chat.
 */
class LpReplyReceiver : BroadcastReceiver() {

    override fun onReceive(context: Context, intent: Intent) {
        val text = RemoteInput.getResultsFromIntent(intent)?.getCharSequence(KEY_TEXT)?.toString()?.trim()
        val conversation = intent.getStringExtra(EXTRA_CONVERSATION) ?: return
        val tag = intent.getStringExtra(EXTRA_TAG) ?: return
        val title = intent.getStringExtra(EXTRA_TITLE) ?: ""
        val url = intent.getStringExtra(EXTRA_URL)
        if (text.isNullOrEmpty()) return
        val pending = goAsync()
        thread {
            try {
                if (send(context, conversation, text)) {
                    NotificationManagerCompat.from(context).cancel(tag, LpMessagingService.ID)
                    LpMessagingService.summarise(context, "messages")
                } else {
                    LpMessagingService.show(
                        context,
                        LpMessagingService.Shown(
                            title = title,
                            body = "Not sent: “$text”. Open the chat to try again.",
                            tag = tag,
                            channel = "messages",
                            url = url,
                            quiet = true,
                        ),
                    )
                }
            } finally {
                pending.finish()
            }
        }
    }

    private fun send(context: Context, conversation: String, text: String): Boolean {
        val prefs = LpOutboxPlugin.prefs(context)
        val tokenUrl = prefs.getString("tokenUrl", null) ?: return false
        val apiBase = prefs.getString("apiBase", null) ?: return false
        val key = prefs.getString("key", null) ?: return false
        val client = OkHttpClient.Builder().connectTimeout(10, TimeUnit.SECONDS).readTimeout(15, TimeUnit.SECONDS).build()
        val json = "application/json".toMediaType()
        return try {
            val token = client.newCall(Request.Builder().url(tokenUrl).header("x-sync-key", key).post("{}".toRequestBody(json)).build())
                .execute().use { response ->
                    if (!response.isSuccessful) return false
                    JSONObject(response.body?.string() ?: "{}").optString("accessToken")
                }
            if (token.isEmpty()) return false
            val requestId = UUID.randomUUID().toString()
            val body = JSONObject().put("requestId", requestId).put("text", text).toString()
            client.newCall(
                Request.Builder()
                    .url("$apiBase/messages/conversations/$conversation/messages")
                    .header("Authorization", "Bearer $token")
                    .header("Idempotency-Key", "reply-$requestId")
                    .post(body.toRequestBody(json))
                    .build(),
            ).execute().use { it.isSuccessful }
        } catch (_: Exception) {
            false
        }
    }

    companion object {
        private const val KEY_TEXT = "lp_reply_text"
        private const val EXTRA_CONVERSATION = "conversation"
        private const val EXTRA_TAG = "tag"
        private const val EXTRA_TITLE = "title"
        private const val EXTRA_URL = "url"

        fun action(context: Context, shown: LpMessagingService.Shown): NotificationCompat.Action {
            val intent = Intent(context, LpReplyReceiver::class.java)
                .putExtra(EXTRA_CONVERSATION, shown.replyTo)
                .putExtra(EXTRA_TAG, shown.tag)
                .putExtra(EXTRA_TITLE, shown.title)
                .putExtra(EXTRA_URL, shown.url)
            // The typed text is added to this intent by the system, so it must be mutable.
            val flags = PendingIntent.FLAG_UPDATE_CURRENT or (if (Build.VERSION.SDK_INT >= 31) PendingIntent.FLAG_MUTABLE else 0)
            val pending = PendingIntent.getBroadcast(context, shown.tag.hashCode(), intent, flags)
            val input = RemoteInput.Builder(KEY_TEXT).setLabel("Reply").build()
            return NotificationCompat.Action.Builder(R.drawable.ic_stat_lifeportal, "Reply", pending)
                .addRemoteInput(input)
                .setAllowGeneratedReplies(true)
                .setSemanticAction(NotificationCompat.Action.SEMANTIC_ACTION_REPLY)
                .setShowsUserInterface(false)
                .build()
        }
    }
}
