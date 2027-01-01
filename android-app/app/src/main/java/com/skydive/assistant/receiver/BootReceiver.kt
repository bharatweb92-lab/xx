package com.skydive.assistant.receiver

import android.Manifest
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import androidx.core.content.ContextCompat
import com.skydive.assistant.data.SettingsStore
import com.skydive.assistant.service.AssistantService

/**
 * Restart listening after a reboot, if the user kept "auto-start on boot" on.
 *
 * Android 12+ restricts starting microphone foreground services from the
 * background; BOOT_COMPLETED is one of the blessed exceptions on most
 * builds, but if the platform refuses we simply fail silently — the user
 * opens Skydive once and taps Start.
 */
class BootReceiver : BroadcastReceiver() {

    override fun onReceive(context: Context, intent: Intent?) {
        if (intent?.action != Intent.ACTION_BOOT_COMPLETED) return
        val settings = SettingsStore.load(context)
        if (!settings.autoStartOnBoot) return
        val granted = ContextCompat.checkSelfPermission(
            context, Manifest.permission.RECORD_AUDIO
        ) == PackageManager.PERMISSION_GRANTED
        if (!granted) return
        try {
            AssistantService.start(context)
        } catch (_: Exception) {
            // Background FGS start was refused by this Android build; the
            // user tapping the app icon will start it manually.
        }
    }
}
