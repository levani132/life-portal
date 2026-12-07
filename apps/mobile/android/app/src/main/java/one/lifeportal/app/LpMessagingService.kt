package one.lifeportal.app

import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage

/**
 * LP-134: draws each notification the API sends (`fcmMessage()`): title, text, its channel, and
 * a tag, so a newer notification about the same thing replaces the older one. A tap opens the app
 * at the notification's path (`LpPushPlugin.EXTRA_URL`). A message can be answered from the
 * notification (`replyTo`, `LpReplyReceiver`). Two or more in one channel fold under a summary.
 * A `retract` message takes one back by its tag (LP-196) and shows nothing.
 * Every message is shown: what not to send is decided on the server.
 */
class LpMessagingService : FirebaseMessagingService() {

    override fun onNewToken(token: String) {
        LpPushPlugin.instance?.tokenChanged(token)
    }

    override fun onMessageReceived(message: RemoteMessage) {
        val data = message.data
        // LP-196: what it was about was undone (an unlike, a deleted comment, an unsent message).
        data["retract"]?.let { tag ->
            clear(this, tag)
            return
        }
        val title = data["title"] ?: return
        show(
            this,
            Shown(
                title = title,
                body = data["body"] ?: "",
                tag = data["tag"] ?: title,
                channel = data["channel"]?.takeIf { it in CHANNELS } ?: "social",
                url = data["url"],
                replyTo = data["replyTo"]?.takeIf { Regex("^[0-9a-f]{24}$").matches(it) },
                badge = data["badge"]?.toIntOrNull() ?: 0,
            ),
        )
    }

    data class Shown(
        val title: String,
        val body: String,
        val tag: String,
        val channel: String,
        val url: String?,
        val replyTo: String? = null,
        val badge: Int = 0,
        /** Shown again after a reply that could not be sent: quiet, no sound. */
        val quiet: Boolean = false,
    )

    companion object {
        const val ID = 1
        private const val SUMMARY_ID = 2
        private val CHANNELS = setOf("messages", "social", "training", "reminders")

        fun openIntent(context: Context, tag: String, url: String?): PendingIntent {
            val open = Intent(context, MainActivity::class.java).apply {
                addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP)
                url?.let { putExtra(LpPushPlugin.EXTRA_URL, it) }
            }
            return PendingIntent.getActivity(context, tag.hashCode(), open, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        }

        fun show(context: Context, shown: Shown) {
            LpPushPlugin.ensureChannels(context)
            val manager = NotificationManagerCompat.from(context)
            if (!manager.areNotificationsEnabled()) return
            val builder = NotificationCompat.Builder(context, shown.channel)
                .setSmallIcon(R.drawable.ic_stat_lifeportal)
                .setColor(0xFF37D69B.toInt())
                .setContentTitle(shown.title)
                // LP-215: a chat's unread messages come oldest first, one per line. Folded, the
                // notification shows one line: the newest. Opened, all of them in order.
                .setContentText(newestLine(shown.body))
                .setStyle(NotificationCompat.BigTextStyle().bigText(shown.body))
                .setAutoCancel(true)
                .setOnlyAlertOnce(shown.quiet)
                .setContentIntent(openIntent(context, shown.tag, shown.url))
                .setGroup(shown.channel)
                .setCategory(if (shown.channel == "messages") NotificationCompat.CATEGORY_MESSAGE else NotificationCompat.CATEGORY_SOCIAL)
                .setNumber(shown.badge)
            if (shown.replyTo != null) builder.addAction(LpReplyReceiver.action(context, shown))
            try {
                manager.notify(shown.tag, ID, builder.build())
                summarise(context, shown.channel)
            } catch (_: SecurityException) {
                // The permission was taken back between the check and now.
            }
        }

        /** The last non-empty line of a notification's text (the newest of a chat's messages). */
        fun newestLine(body: String): String = body.lines().lastOrNull { it.isNotBlank() } ?: body

        /** Two or more in a channel: one summary above them, which itself never rings. */
        fun summarise(context: Context, channel: String) {
            if (Build.VERSION.SDK_INT < 24) return
            val active = context.getSystemService(NotificationManager::class.java)?.activeNotifications ?: return
            val items = active.filter { it.notification.group == channel && it.id == ID }
            val manager = NotificationManagerCompat.from(context)
            if (items.size < 2) {
                manager.cancel("summary:$channel", SUMMARY_ID)
                return
            }
            val style = NotificationCompat.InboxStyle()
            items.take(6).forEach { item ->
                val extras = item.notification.extras
                style.addLine("${extras.getCharSequence(NotificationCompat.EXTRA_TITLE) ?: ""}  ${extras.getCharSequence(NotificationCompat.EXTRA_TEXT) ?: ""}".trim())
            }
            val summary = NotificationCompat.Builder(context, channel)
                .setSmallIcon(R.drawable.ic_stat_lifeportal)
                .setColor(0xFF37D69B.toInt())
                .setContentTitle("${items.size} new")
                .setStyle(style)
                .setGroup(channel)
                .setGroupSummary(true)
                .setGroupAlertBehavior(NotificationCompat.GROUP_ALERT_CHILDREN)
                .setAutoCancel(true)
                .setContentIntent(openIntent(context, "summary:$channel", if (channel == "messages") "/messages" else "/activity"))
                .build()
            try {
                manager.notify("summary:$channel", SUMMARY_ID, summary)
            } catch (_: SecurityException) {
            }
        }

        /** The page opened what a notification is about (a chat): it goes. */
        fun clear(context: Context, tag: String) {
            val manager = NotificationManagerCompat.from(context)
            val channel = activeChannel(context, tag)
            manager.cancel(tag, ID)
            channel?.let { summarise(context, it) }
        }

        private fun activeChannel(context: Context, tag: String): String? {
            if (Build.VERSION.SDK_INT < 24) return null
            return context.getSystemService(NotificationManager::class.java)?.activeNotifications
                ?.firstOrNull { it.tag == tag && it.id == ID }?.notification?.group
        }
    }
}
