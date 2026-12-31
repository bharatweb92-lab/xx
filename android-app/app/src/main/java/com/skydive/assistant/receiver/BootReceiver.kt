package com.skydive.assistant.receiver

import android.Manifest
import android.app.*
import android.content.*
import android.content.pm.PackageManager
import android.os.Build
import androidx.core.content.ContextCompat
import com.skydive.assistant.R
import com.skydive.assistant.data.SettingsStore
import com.skydive.assistant.service.AssistantService

class BootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent?) {
        if (intent?.action != Intent.ACTION_BOOT_COMPLETED) return
        val settings = SettingsStore.load(context)
        if (!settings.autoStartOnBoot || !settings.autoListenOnOpen) return
        if (ContextCompat.checkSelfPermission(context, Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) return
        if (Build.VERSION.SDK_INT < 30 && runCatching { AssistantService.start(context) }.isSuccess) return
        if (Build.VERSION.SDK_INT >= 33 &&
            context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) return
        val nm = context.getSystemService(NotificationManager::class.java) ?: return
        nm.createNotificationChannel(NotificationChannel("resume", "Resume Nova", NotificationManager.IMPORTANCE_LOW))
        nm.notify(7601, Notification.Builder(context, "resume")
            .setSmallIcon(R.drawable.ic_stat_mic)
            .setContentTitle("Resume Nova")
            .setContentText("Tap to start listening after restart.")
            .setContentIntent(AviWidget.control(context, true))
            .setAutoCancel(true).build())
    }
}
