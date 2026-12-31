package com.skydive.assistant.receiver

import android.Manifest
import android.app.Activity
import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.widget.RemoteViews
import com.skydive.assistant.MainActivity
import com.skydive.assistant.R
import com.skydive.assistant.service.AssistantService

class AviWidget : AppWidgetProvider() {
    override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) {
        val view = RemoteViews(context.packageName, R.layout.avi_controls)
        view.setOnClickPendingIntent(R.id.avi_start, control(context, true))
        view.setOnClickPendingIntent(R.id.avi_stop, control(context, false))
        manager.updateAppWidget(ids, view)
    }

    companion object {
        fun control(context: Context, start: Boolean): PendingIntent = PendingIntent.getActivity(
            context, if (start) 701 else 702,
            Intent(context, ControlActivity::class.java).putExtra("start", start),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
        )
    }
}

/** Only reached through a user tap on an immutable pending intent. */
class ControlActivity : Activity() {
    override fun onResume() {
        super.onResume()
        if (!intent.getBooleanExtra("start", false)) AssistantService.stop(this)
        else if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED ||
            runCatching { AssistantService.start(this) }.isFailure) {
            startActivity(Intent(this, MainActivity::class.java))
        }
        finish()
    }
}
