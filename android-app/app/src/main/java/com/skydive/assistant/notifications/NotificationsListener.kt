package com.skydive.assistant.notifications

import android.app.Notification
import android.content.pm.PackageManager
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/** In-memory cache of the most recent notifications, newest last. */
object NotificationCache {

    data class Entry(
        val packageName: String,
        val appLabel: String,
        val title: String,
        val text: String,
        val atMillis: Long
    )

    private val lock = Any()
    private val entries = ArrayDeque<Entry>()

    private const val MAX_ENTRIES = 25

    fun add(entry: Entry) {
        synchronized(lock) {
            entries.addLast(entry)
            while (entries.size > MAX_ENTRIES) entries.removeFirst()
        }
    }

    fun recent(): List<Entry> = synchronized(lock) { entries.toList() }

    /** Human-readable summary used as the spoken-style (text) reply. */
    fun recentText(): String {
        val list = recent()
        if (list.isEmpty()) {
            return "Koi nayi notification nahi hai 🔔 (Agar notifications honi chahiye thi, to App kholo → Permissions → Notification access ON karo.)"
        }
        val fmt = SimpleDateFormat("h:mm a", Locale.getDefault())
        val sb = StringBuilder("Tumhari recent notifications (${list.size}):\n")
        for (e in list.takeLast(12)) {
            sb.append("\n• ${e.appLabel} (${fmt.format(Date(e.atMillis))})")
            if (e.title.isNotBlank()) sb.append(" — ").append(e.title)
            if (e.text.isNotBlank()) sb.append(": ").append(e.text)
        }
        return sb.toString().trim()
    }

    fun clear() {
        synchronized(lock) { entries.clear() }
    }
}

/**
 * Keeps [NotificationCache] fresh so "meri notifications padho" can answer
 * instantly. Requires the user to grant Notification Access once.
 */
class NotificationsListener : NotificationListenerService() {

    override fun onListenerConnected() {
        instance = this
        // Seed with whatever is already in the shade.
        try {
            for (sbn in activeNotifications.orEmpty()) {
                addFrom(sbn)
            }
        } catch (_: Exception) {
        }
    }

    override fun onDestroy() {
        if (instance === this) { instance = null; NotificationCache.clear() }
        super.onDestroy()
    }

    override fun onNotificationPosted(sbn: StatusBarNotification?) {
        if (sbn != null) addFrom(sbn)
    }

    override fun onNotificationRemoved(sbn: StatusBarNotification?) {
        // Cache intentionally keeps history for "padho" read-backs.
    }

    fun clearAllPublic() {
        try {
            cancelAllNotifications()
        } catch (_: Exception) {
        }
        NotificationCache.clear()
    }

    private fun addFrom(sbn: StatusBarNotification) {
        if (!com.skydive.assistant.data.SettingsStore.load(this).autoListenOnOpen) return
        val notification: Notification = sbn.notification ?: return
        val extras = notification.extras ?: return
        val title = extras.getCharSequence(Notification.EXTRA_TITLE)?.toString()
            ?: extras.getString(Notification.EXTRA_TITLE) ?: ""
        val text = extras.getCharSequence(Notification.EXTRA_TEXT)?.toString()
            ?: extras.getString(Notification.EXTRA_TEXT) ?: ""
        val bigText = extras.getCharSequence(Notification.EXTRA_BIG_TEXT)?.toString() ?: ""
        val body = bigText.ifBlank { text }
        if (title.isBlank() && body.isBlank()) return
        if (sbn.packageName == packageName || notification.visibility == Notification.VISIBILITY_SECRET) return
        if (Regex("""(?i)\b(otp|verification code|one.time (password|code)|security code|passcode)\b|ओटीपी""").containsMatchIn("$title $body")) return
        val label = try {
            val pm = packageManager
            val info = pm.getApplicationInfo(sbn.packageName, PackageManager.GET_META_DATA)
            pm.getApplicationLabel(info).toString()
        } catch (_: Exception) {
            sbn.packageName.substringAfterLast('.')
        }
        NotificationCache.add(
            NotificationCache.Entry(
                packageName = sbn.packageName,
                appLabel = label,
                title = title,
                text = body,
                atMillis = sbn.postTime
            )
        )
    }

    companion object {
        @Volatile
        var instance: NotificationsListener? = null
    }
}
