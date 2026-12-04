package one.lifeportal.app

import android.app.PendingIntent
import android.content.Intent
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage

/**
 * LP-134: draws each notification the API sends (`fcmMessage()`): title, text, its channel, and
 * a tag, so a newer notification about the same thing replaces the older one. A tap opens the app
 * at the notification's path (`LpPushPlugin.EXTRA_URL`). Every message is shown: what not to send
 * is decided on the server.
 */
class LpMessagingService : FirebaseMessagingService() {

    override fun onNewToken(token: String) {
        LpPushPlugin.instance?.tokenChanged(token)
    }

    override fun onMessageReceived(message: RemoteMessage) {
        val data = message.data
        val title = data["title"] ?: return
        val body = data["body"] ?: ""
        val tag = data["tag"] ?: title
        val channel = data["channel"]?.takeIf { it in CHANNELS } ?: "social"
        LpPushPlugin.ensureChannels(this)
        val open = Intent(this, MainActivity::class.java).apply {
            addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP)
            data["url"]?.let { putExtra(LpPushPlugin.EXTRA_URL, it) }
        }
        val tap = PendingIntent.getActivity(this, tag.hashCode(), open, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        val notification = NotificationCompat.Builder(this, channel)
            .setSmallIcon(R.mipmap.ic_launcher_monochrome)
            .setColor(0xFF37D69B.toInt())
            .setContentTitle(title)
            .setContentText(body)
            .setStyle(NotificationCompat.BigTextStyle().bigText(body))
            .setAutoCancel(true)
            .setContentIntent(tap)
            .setGroup(channel)
            .setCategory(if (channel == "messages") NotificationCompat.CATEGORY_MESSAGE else NotificationCompat.CATEGORY_SOCIAL)
            .setNumber(data["badge"]?.toIntOrNull() ?: 0)
            .build()
        val manager = NotificationManagerCompat.from(this)
        if (!manager.areNotificationsEnabled()) return
        try {
            manager.notify(tag, ID, notification)
        } catch (_: SecurityException) {
            // The permission was taken back between the check and now.
        }
    }

    companion object {
        private const val ID = 1
        private val CHANNELS = setOf("messages", "social", "training", "reminders")
    }
}
