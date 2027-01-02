package com.skydive.assistant.brain

import android.content.Context
import com.skydive.assistant.data.PersonalStore as Store
import com.skydive.assistant.receiver.Reminders
import java.time.*

object Profile {
    val styles=listOf("Friendly","Brief","Coach")
    fun instruction(style:String)=when(style) {
        "Brief" -> "Give the answer directly in one concise sentence whenever possible."
        "Coach" -> "Encourage the user. Explain in plain words and give one practical next step."
        else -> "Be warm, friendly and conversational."
    }
    fun slot(hour:Int)=when(hour) { in 5..11 -> "morning"; in 12..16 -> "afternoon"; in 17..21 -> "evening"; else -> "night" }
    fun prefs(c:Context)=c.getSharedPreferences("profile37",0)
    fun style(c:Context)=prefs(c).getString("style","Friendly") ?: "Friendly"
    fun learning(c:Context)=prefs(c).getBoolean("learning",false)
    private fun usage(c:Context)=c.getSharedPreferences("routine_counts37",0)
    fun reset(c:Context) { usage(c).edit().clear().apply(); Store.changed() }
    fun enable(c:Context,on:Boolean) {
        prefs(c).edit().putBoolean("learning",on).apply()
        if(!on) reset(c) else Store.changed()
    }
    fun record(c:Context,name:String){
        if(!learning(c)) return
        val key=slot(LocalTime.now().hour)+"|"+name
        val u=usage(c)
        u.edit().putInt(key,(u.getInt(key,0)+1).coerceAtMost(10000)).apply()
        Store.changed()
    }
    fun forget(c:Context,name:String) {
        val e=usage(c).edit()
        for(period in listOf("morning","afternoon","evening","night")) e.remove("$period|$name")
        e.apply()
    }
    fun best(scores:Map<String,Int>)=scores.filterValues { it>=3 }.toSortedMap().maxByOrNull { it.value }?.key
    fun suggestion(c:Context):String? {
        if(!learning(c)) return null
        val period=slot(LocalTime.now().hour)
        val names=c.getSharedPreferences("nova_routines",0).all.keys
        return best(names.associateWith { usage(c).getInt("$period|$it",0) })
    }
    fun briefing(c:Context):String {
        val now=ZonedDateTime.now()
        val reminders=Store.list(c).filter { (_,r) -> !r.briefing && Instant.ofEpochMilli(r.due).atZone(now.zone).toLocalDate()==now.toLocalDate() }
        val welcome=when(style(c)){
            "Coach" -> "One step at a time."
            "Brief" -> "Today"
            else -> "Hello"+(Store.entries(c)["name"]?.let { ", "+it.take(28) } ?: "")+"!"
        }
        val power=ToolExecutor.execute(c,CommandRouter.Parsed(CommandRouter.Action.BATTERY),"battery level")
        val rows=reminders.take(if(style(c)=="Brief") 1 else 5).map { Store.label(it.second)+" · "+it.second.text }
        return (listOf(welcome+" · "+now.dayOfWeek.name.lowercase().replaceFirstChar{it.uppercase()},power,
            if(rows.isEmpty()) "No reminders today." else "Today’s reminders · "+reminders.size)+rows+
            listOfNotNull(suggestion(c)?.let{"Try “Run routine $it”"})).joinToString("\n")
    }
    fun schedule(c:Context,clock:String):String {
        val r=PersonalPlan.parse("Remind me daily at $clock to Daily briefing")?.copy(briefing=true)
            ?: return "Try Schedule daily briefing at 8 AM."
        if(Store.list(c).any{ it.second.briefing }) return "Cancel the current daily briefing first."
        return Reminders.create(c,r)
    }
    fun bookmark(turns:List<Pair<String,String>>):String? {
        if(turns.size<2 || turns.last().first!="assistant" || turns[turns.lastIndex-1].first!="user") return null
        val q=turns[turns.lastIndex-1].second
        val a=turns.last().second
        if(PersonalPlan.sensitive(q+" "+a)) return null
        return q.take(65)+"\n"+a.take(150)
    }
    fun handle(c:Context,input:String,turns:List<Pair<String,String>>):String? {
        val low=input.trim().lowercase().trimEnd('.','?','!')
        val save=low.startsWith("save conversation as ") || low.startsWith("remember this conversation as ")
        val style=low.startsWith("set reply style ")
        val scheduled=low.startsWith("schedule daily briefing")
        if(!save && !style && !scheduled && low !in setOf("cancel daily briefing","suggest a routine","routine suggest karo","what were we discussing","stop learning routines","good morning","daily briefing","morning briefing","show my day","aaj ka plan","what is next","what's next","agla reminder","next reminder")) return null
        if(c.getSystemService(android.app.KeyguardManager::class.java)?.isDeviceLocked!=false) return "Unlock to use personal information."
        if(save) {
            val name=low.substringAfter("conversation as ").trim()
            if(name.length !in 1..35 || PersonalPlan.sensitive(name)) return "Choose a short, non-sensitive name."
            val text=bookmark(turns) ?: return "I need a recent Gemini exchange without sensitive codes."
            val key="chat $name"
            if(Store.entries(c).containsKey(key)) return "That conversation label is taken."
            Store.write(c,key,text)
            return "Saved a short excerpt on this phone. Say Recall $key."
        }
        if(style) {
            val value=styles.find { it.lowercase()==low.substringAfter("set reply style ").removePrefix("to ") }
                ?: return "Choose Friendly, Brief or Coach."
            prefs(c).edit().putString("style",value).apply()
            Store.changed()
            return "Reply style · $value"
        }
        if(scheduled) return schedule(c,low.removePrefix("schedule daily briefing").trim().removePrefix("at "))
        return when(low) {
            "stop learning routines" -> {enable(c,false);"Routine learning off. Counts erased."}
            "what were we discussing" -> bookmark(turns) ?: "No recent Gemini exchange available."
            "cancel daily briefing" -> {
                Store.list(c).filter{it.second.briefing}.forEach{Reminders.remove(c,it.first)}
                "Daily briefing schedule off."
            }
            "suggest a routine","routine suggest karo" -> if(!learning(c)) "Enable routine suggestions in My Nova → Personalize."
                else suggestion(c)?.let{"Try “Run routine $it”."} ?: "Use a saved routine three times in the same part of the day."
            "what is next","what's next","next reminder","agla reminder" -> Store.list(c).firstOrNull{!it.second.briefing}?.let{
                Store.label(it.second)+" · "+it.second.text
            } ?: "No upcoming reminders."
            else -> briefing(c)
        }
    }
}
