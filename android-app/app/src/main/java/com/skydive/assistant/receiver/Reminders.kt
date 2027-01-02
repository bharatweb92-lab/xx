package com.skydive.assistant.receiver

import android.app.*
import android.content.*
import android.os.Build
import android.net.Uri
import com.skydive.assistant.MainActivity
import com.skydive.assistant.R
import com.skydive.assistant.brain.PersonalPlan
import com.skydive.assistant.brain.PersonalPlan.Reminder
import com.skydive.assistant.data.PersonalStore as Store
import java.time.ZonedDateTime

class Reminders:BroadcastReceiver(){
    companion object {
        private const val CHANNEL="nova_quiet_reminders"
        private fun manager(c:Context)=requireNotNull(c.getSystemService(NotificationManager::class.java))
        private fun alarm(c:Context)=requireNotNull(c.getSystemService(AlarmManager::class.java))
        fun enabled(c:Context):Boolean {
            val nm=manager(c)
            nm.createNotificationChannel(NotificationChannel(CHANNEL,"Nova reminders",NotificationManager.IMPORTANCE_LOW).apply {
                setSound(null,null)
                enableVibration(false)
            })
            return nm.areNotificationsEnabled() && nm.getNotificationChannel(CHANNEL)?.importance!=NotificationManager.IMPORTANCE_NONE
        }
        fun precise(c:Context)=Build.VERSION.SDK_INT<31 || alarm(c).canScheduleExactAlarms()
        private fun pi(c:Context,id:Int,action:String="due")=PendingIntent.getBroadcast(c,id,
            Intent(c,Reminders::class.java).setAction(action).setData(Uri.parse("nova://reminder/$id")),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        private fun schedule(c:Context,id:Int,r:Reminder) {
            val pending=pi(c,id)
            if(precise(c)) try {
                alarm(c).setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP,r.due,pending)
                return
            } catch(_:SecurityException) {}
            alarm(c).setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP,r.due,pending)
        }
        fun create(c:Context,r:Reminder):String {
            if(!enabled(c)) return "Enable Nova notifications in My Nova and try again."
            if(Store.list(c).size>=60) return "Remove a reminder first. Limit 60."
            val id=Store.nextId(c)
            Store.put(c,id,r)
            try { schedule(c,id,r) } catch(_:Exception) {
                Store.put(c,id,null)
                return "Android couldn't schedule this reminder."
            }
            return "Reminder #$id · "+Store.label(r)+"\n"+r.text+if(precise(c)) "" else "\nApproximate delivery · exact alarms off"
        }
        fun remove(c:Context,id:Int) {
            alarm(c).cancel(pi(c,id))
            Store.put(c,id,null)
            manager(c).cancel("reminder",id)
        }
        fun restore(c:Context) {
            Store.list(c).forEach { (id,r) ->
                runCatching {
                    if(r.due>System.currentTimeMillis()) schedule(c,id,r)
                    else deliver(c,id,r)
                }
            }
        }
        @android.annotation.SuppressLint("MissingPermission")
        private fun deliver(c:Context,id:Int,r:Reminder) {
            if(!enabled(c)) return
            val open=PendingIntent.getActivity(c,id,Intent(c,MainActivity::class.java)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP),PendingIntent.FLAG_IMMUTABLE)
            val body=if(!r.briefing) r.text else if(c.getSystemService(KeyguardManager::class.java)?.isDeviceLocked!=false)
                "Unlock and say Daily briefing to see your plan."
            else runCatching { com.skydive.assistant.brain.Profile.briefing(c) }.getOrDefault("Open Nova for your plan.")
            val n=Notification.Builder(c,CHANNEL).setSmallIcon(R.drawable.ic_stat_mic)
                .setContentTitle("Nova · "+Store.time(r.due)).setContentText(body)
                .setStyle(Notification.BigTextStyle().bigText(body))
                .setVisibility(Notification.VISIBILITY_PRIVATE)
                .setContentIntent(open).setAutoCancel(true).setOnlyAlertOnce(true)
                .setCategory(Notification.CATEGORY_REMINDER).build()
            manager(c).notify("reminder",id,n)
            val next=PersonalPlan.next(r,ZonedDateTime.now())
            Store.put(c,id,next)
            if(next!=null) schedule(c,id,next)
        }
    }
    override fun onReceive(context:Context,intent:Intent) {
        if(intent.action!="due") { restore(context);return }
        val id=intent.data?.lastPathSegment?.toIntOrNull() ?: return
        val r=Store.read(context,id) ?: return
        if(r.due<=System.currentTimeMillis()) deliver(context,id,r) else schedule(context,id,r)
    }
}
