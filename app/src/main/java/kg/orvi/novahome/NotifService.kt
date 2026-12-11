package kg.orvi.novahome

import android.app.Notification
import android.app.PendingIntent
import android.content.ComponentName
import android.content.Context
import android.media.session.MediaController
import android.media.session.MediaSessionManager
import android.media.session.PlaybackState
import android.provider.Settings
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification

data class NItem(
    val key: String,
    val pkg: String,
    val app: String,
    val title: String,
    val text: String,
    val time: Long,
    val intent: PendingIntent?,
    val autoCancel: Boolean
)

/** Даёт лаунчеру список уведомлений и доступ к плееру. */
class NotifService : NotificationListenerService() {

    override fun onListenerConnected() {
        instance = this
        publish()
    }

    override fun onListenerDisconnected() {
        instance = null
        items = emptyList()
        notifyListeners()
    }

    override fun onNotificationPosted(sbn: StatusBarNotification?) = publish()

    override fun onNotificationRemoved(sbn: StatusBarNotification?) = publish()

    private fun publish() {
        val list = try {
            activeNotifications?.toList() ?: emptyList()
        } catch (e: Exception) {
            emptyList()
        }
        items = list
            .filter {
                it.isClearable && it.packageName != packageName &&
                    (it.notification.flags and Notification.FLAG_GROUP_SUMMARY) == 0
            }
            .sortedByDescending { it.postTime }
            .mapNotNull { toItem(it) }
        notifyListeners()
    }

    private fun toItem(s: StatusBarNotification): NItem? {
        val ex = s.notification.extras
        val title = ex.getCharSequence(Notification.EXTRA_TITLE)?.toString() ?: ""
        val text = ex.getCharSequence(Notification.EXTRA_TEXT)?.toString() ?: ""
        if (title.isBlank() && text.isBlank()) return null
        val app = try {
            packageManager.getApplicationLabel(packageManager.getApplicationInfo(s.packageName, 0)).toString()
        } catch (e: Exception) {
            s.packageName.substringAfterLast('.')
        }
        return NItem(
            s.key, s.packageName, app, title, text, s.postTime, s.notification.contentIntent,
            (s.notification.flags and Notification.FLAG_AUTO_CANCEL) != 0
        )
    }

    companion object {
        @Volatile
        var instance: NotifService? = null
        var items: List<NItem> = emptyList()
        val listeners = mutableSetOf<() -> Unit>()

        private fun notifyListeners() {
            listeners.toList().forEach { it() }
        }

        fun enabled(ctx: Context): Boolean {
            val s = Settings.Secure.getString(ctx.contentResolver, "enabled_notification_listeners") ?: return false
            return s.contains(ctx.packageName)
        }

        fun cancel(key: String) {
            try {
                instance?.cancelNotification(key)
            } catch (e: Exception) {
            }
        }

        fun mediaController(ctx: Context): MediaController? = try {
            val msm = ctx.getSystemService(Context.MEDIA_SESSION_SERVICE) as MediaSessionManager
            val list = msm.getActiveSessions(ComponentName(ctx, NotifService::class.java))
            list.firstOrNull { it.playbackState?.state == PlaybackState.STATE_PLAYING } ?: list.firstOrNull()
        } catch (e: Exception) {
            null
        }
    }
}
