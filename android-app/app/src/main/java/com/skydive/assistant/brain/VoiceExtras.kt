package com.skydive.assistant.brain

import android.content.Context
import android.os.Handler
import android.os.Looper
import com.skydive.assistant.data.SettingsStore

object VoiceExtras {
    private val handler=Handler(Looper.getMainLooper())
    private var timer:Runnable?=null
    fun stopTimer(){timer?.let{handler.removeCallbacks(it)};timer=null}
    fun whatsapp(context:Context)=if(SettingsStore.prefs(context).getBoolean("business",false)) "com.whatsapp.w4b" else "com.whatsapp"
    fun alias(context:Context,s:String):String = context.getSharedPreferences("voice_aliases",0).getString(s.trim().lowercase(),null) ?: s
    fun action(context:Context,input:String):String? {
        val s=input.trim().trimEnd('.','!','?')
        val low=s.lowercase()
        if(low=="cancel music timer"){stopTimer();return "Music timer cancelled."}
        Regex("""(?i)^(?:stop|pause) (?:the )?music (?:after|in) (\d{1,3}) minutes?$""").matchEntire(s)?.let {
            val minutes=it.groupValues[1].toInt()
            if(minutes !in 1..180) return "Choose 1 to 180 minutes."
            val player=Playback.active(context) ?: return "Start music and enable Notification access first."
            stopTimer()
            val token=player.sessionToken
            timer=Runnable {
                val current=Playback.active(context)
                if(current!=null && current.sessionToken==token) runCatching { current.transportControls.pause() }
                timer=null
            }.also{handler.postDelayed(it,minutes*60000L)}
            return "Pause requested in $minutes minutes for this player. Keep Nova running."
        }
        if(!low.startsWith("remember nickname ") && !low.startsWith("forget nickname ") && low!="show nicknames") return null
        if(context.getSystemService(android.app.KeyguardManager::class.java)?.isDeviceLocked!=false) return "Unlock before editing nicknames."
        val prefs=context.getSharedPreferences("voice_aliases",0)
        if(low=="show nicknames") return prefs.all.entries.joinToString("\n"){it.key+" · "+it.value}.ifBlank{"No nicknames saved."}
        if(low.startsWith("forget nickname ")) {
            prefs.edit().remove(low.removePrefix("forget nickname ")).apply()
            return "Removed that nickname if saved."
        }
        val m=Regex("""(?i)^remember nickname ([\p{L}\p{M} ]{2,25}) for (.{2,70})$""").matchEntire(s)
            ?: return "Try Remember nickname best friend for Ritika Chowdhury."
        val alias=m.groupValues[1].trim().lowercase()
        if(alias.length<2 || runCatching { ToolExecutor.findContact(context,alias,false) }.getOrNull()!=null)
            return "Choose a unique nickname different from your contacts."
        val contact=runCatching {ToolExecutor.findContact(context,m.groupValues[2],false)}.getOrNull()
            ?: return "Say the full name of a unique saved contact."
        if(LiteCommands.phone(contact.name)!=null || !contact.name.equals(m.groupValues[2],true)) return "Use the full saved contact name."
        prefs.edit().putString(alias,contact.name).apply()
        return "Saved on this phone · $alias → ${contact.name}"
    }
}
