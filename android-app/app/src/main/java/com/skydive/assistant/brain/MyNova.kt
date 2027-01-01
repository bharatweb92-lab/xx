package com.skydive.assistant.brain

import android.app.KeyguardManager
import android.content.Context
import android.os.SystemClock
import com.skydive.assistant.data.PersonalStore as Store
import com.skydive.assistant.receiver.Reminders
import java.time.*

object MyNova {
    private var lesson=""
    private val steps=mutableListOf<String>()
    private var until=0L
    fun stop(){lesson="";steps.clear();until=0L}
    fun teaching()=lesson.isNotEmpty() && until>SystemClock.elapsedRealtime()
    private fun summary()="Teaching · "+lesson+"\n"+steps.mapIndexed{i,s->"${i+1}. $s"}.joinToString("\n")+"\nSay Add step, Undo step or Save routine."
    private fun unlocked(c:Context)=c.getSystemService(KeyguardManager::class.java)?.isDeviceLocked==false
    fun handle(c:Context,raw:String):String? {
        val input=raw.trim()
        val low=input.lowercase().trimEnd('.','!','?')
        val routines=c.getSharedPreferences("nova_routines",0)
        if(!teaching()) stop()
        if(!teaching() && (low.startsWith("remember nickname ") || low=="show nicknames" || low.startsWith("forget nickname "))) return null
        val teachingRequest=low.startsWith("teach routine ") || low.startsWith("teach mode ") || low.startsWith("learn a task called ")
        val reminder=low.startsWith("remind me") || Regex("""^(?:kal|aaj|roz|\d+) .+yaad dila""").containsMatchIn(low) || low.contains("reminder") && low.substringBefore(' ') in setOf("list","cancel","remove","delete","show","my","today's")
        val list=low in setOf("show memories","show my memories","what do you remember about me","meri memories dikhao")
        val recall=Regex("""^(?:what is my|what's my|tell me my|recall) (.+)$""").matchEntire(low)?.groupValues?.get(1)
            ?: Regex("""^(?:mera|meri) (.+?) kya hai$""").matchEntire(low)?.groupValues?.get(1)
        val fact=PersonalPlan.fact(input)
        val forget=low.startsWith("forget my ") || low.startsWith("forget memory ")
        val brief=low in setOf("good morning","daily briefing","morning briefing","show my day","aaj ka plan")
        if(!teachingRequest && !teaching() && !reminder && !list && recall==null && fact==null && !forget && !brief &&
            !low.startsWith("remember ") && !low.startsWith("yaad rakho ") && !low.startsWith("add step ") &&
            low !in setOf("save routine","cancel teaching","undo step","forget everything","delete all memories")) return null
        if(!unlocked(c)) { stop(); return "Unlock to use My Nova." }
        if(teachingRequest) {
            stop()
            val name=low.substringAfter("teach routine ").substringAfter("teach mode ").substringAfter("learn a task called ").trim()
            if(name.length !in 1..32 || routines.contains(name)) return "Choose a new routine name up to 32 characters."
            lesson=name
            until=SystemClock.elapsedRealtime()+180000
            return "Teaching $lesson. Say Add step followed by a command. Nothing runs until you request the saved routine."
        }
        if(teaching()) {
            until=SystemClock.elapsedRealtime()+180000
            when {
                low in listOf("cancel teaching","cancel","stop","discard routine") -> { stop();return "Lesson discarded." }
                low=="undo step" -> if(steps.isNotEmpty()) steps.removeAt(steps.lastIndex)
                low.startsWith("add step ") -> {
                    val value=input.drop(9).trim()
                    val body=(steps+value).joinToString(" then ")
                    if(body.length>200 || LiteCommands.routinePlan(body)==null) return "Try up to five safe steps such as brightness 45%, volume 20% or open Chrome."
                    steps.add(value)
                }
                low=="save routine" -> {
                    if(steps.isEmpty()) return "Add a step first."
                    val saved=lesson
                    routines.edit().putString(saved,steps.joinToString(" then ")).apply()
                    stop()
                    Store.changed()
                    return "Saved. Say Run routine $saved."
                }
            }
            return summary()
        }
        if(brief || reminder) {
            if(brief || low.startsWith("show ") || low.startsWith("list ") || low in setOf("my reminders","today's reminders")) {
                val today=LocalDate.now()
                val rows=Store.list(c).filter{!brief && !low.contains("today") || Instant.ofEpochMilli(it.second.due).atZone(ZoneId.systemDefault()).toLocalDate()==today}
                val heading=if(brief) "Today · "+today.dayOfWeek.name.lowercase().replaceFirstChar{it.uppercase()}+"\n"+
                    ToolExecutor.execute(c,CommandRouter.Parsed(CommandRouter.Action.BATTERY),"battery level")+"\n" else ""
                return heading+rows.take(10).joinToString("\n"){"#"+it.first+" · "+Store.label(it.second)+" · "+it.second.text}.ifEmpty{"No upcoming reminders."}
            }
            val id=Regex("""^(?:cancel|remove|delete) reminder (?:number )?#?(\d+)$""").matchEntire(low)?.groupValues?.get(1)?.toIntOrNull()
            if(id!=null) {
                if(Store.read(c,id)==null) return "No reminder #$id."
                Reminders.remove(c,id)
                return "Removed reminder #$id."
            }
            val r=PersonalPlan.parse(input) ?: return "Try Remind me tomorrow at 5 PM to call Rahul, or Remind me in 10 minutes to take a break."
            if(r.text.length>200 || PersonalPlan.sensitive(r.text)) return "Use a short reminder without sensitive information."
            return Reminders.create(c,r)
        }
        if(low in setOf("delete all memories","forget everything")) return "Open My Nova → Memories to confirm deletion."
        if(list) return Store.entries(c).entries.take(10).joinToString("\n"){it.key+" · "+it.value}.ifEmpty{"No facts yet. Say Remember my city is Jamshedpur."}
        if(forget) {
            val key=low.removePrefix("forget my ").removePrefix("forget memory ")
            Store.write(c,key,null)
            return "Removed $key if saved."
        }
        if(fact!=null) {
            if(PersonalPlan.sensitive(input)) return "Keep passwords, codes and keys out of memory."
            Store.write(c,fact.first,fact.second)
            return "Saved locally · "+fact.first+" · "+fact.second
        }
        if(recall!=null) {
            val key=if(recall=="naam") "name" else recall
            val value=Store.entries(c)[key]
            if(value!=null) return "$key · $value"
            if(recall.contains("naam") && recall.contains("tumhara")) return null
            if(key.contains("battery") || key.contains("time") || key.contains("date")) return null
            return "I haven't saved that. Say Remember my $key is followed by the value."
        }
        return "Try Remember my city is Jamshedpur, or Teach routine study."
    }
}
