package com.skydive.assistant.brain

import java.time.*
import java.time.temporal.TemporalAdjusters

object PersonalPlan {
    data class Reminder(val text:String,val due:Long,val days:Int=0,val briefing:Boolean=false)
    private val relative=Regex("""(?i)^remind me in (\d{1,4}) (minute|hour|day)s? (?:to )?(.+)$""")
    private val hindi=Regex("""(?i)^(\d{1,4}) (minute|minut|ghante|ghanta|din) (?:ke )?baad (?:mujhe )?yaad dila(?:na|o)(?: ki)? (.+)$""")
    private val clock=Regex("""(?i)^remind me (?:(today|tomorrow|daily|every day|every monday|every tuesday|every wednesday|every thursday|every friday|every saturday|every sunday) )?at (\d{1,2})(?::(\d\d))?(?:\s*([ap])\.?m\.?)? (?:to )?(.+)$""")
    fun parse(raw:String,now:ZonedDateTime=ZonedDateTime.now()):Reminder? {
        val s=raw.trim().replace(Regex("""\s+""")," ")
            .replace(Regex("""(?i)^remind me (.+?) (in \d+ (?:minutes?|hours?|days?))$""")) {
                if(it.groupValues[1].startsWith("to ",true)) "Remind me "+it.groupValues[2]+" "+it.groupValues[1] else it.value
            }
        val rel=relative.matchEntire(s) ?: hindi.matchEntire(s)
        if(rel!=null) {
            val n=rel.groupValues[1].toLong()
            if(n==0L) return null
            val due=when(rel.groupValues[2].lowercase()){
                "minute","minut" -> now.plusMinutes(n)
                "hour","ghante","ghanta" -> now.plusHours(n)
                else -> now.plusDays(n)
            }
            return Reminder(rel.groupValues[3].trim(),due.toInstant().toEpochMilli())
        }
        val localized=s.replace(Regex("""(?i)^(kal|aaj|roz) (?:(subah|shaam|raat) )?(\d{1,2})(?::(\d\d))? baje (?:mujhe )?yaad dila(?:na|o)(?: ki)? """)) { m->
            val g=m.groupValues
            val day=when(g[1].lowercase()){"kal"->"tomorrow";"roz"->"daily";else->"today"}
            val period=when(g[2].lowercase()){"subah"->" am";"shaam","raat"->" pm";else->""}
            "Remind me $day at "+g[3]+(if(g[4].isBlank()) "" else ":"+g[4])+period+" to "
        }
        val g=clock.matchEntire(localized)?.groupValues ?: return null
        val day=g[1].lowercase()
        var hour=g[2].toInt()
        val min=g[3].toIntOrNull() ?: 0
        if(hour !in 0..23 || min !in 0..59) return null
        if(g[4].isNotBlank()){
            if(hour !in 1..12) return null
            hour=hour%12+if(g[4].equals("p",true))12 else 0
        }
        var due=now.withHour(hour).withMinute(min).withSecond(0).withNano(0)
        val days=when(day) {
            "daily","every day" -> 1
            "today","tomorrow","" -> 0
            else -> 7
        }
        if(day=="tomorrow") due=due.plusDays(1)
        if(days==7) due=due.with(TemporalAdjusters.nextOrSame(DayOfWeek.valueOf(day.substringAfter("every ").uppercase())))
        if(!due.isAfter(now)) {
            if(day=="today") return null
            due=due.plusDays(if(days==7) 7L else 1L)
        }
        return Reminder(g[5].trim(),due.toInstant().toEpochMilli(),days)
    }
    fun next(r:Reminder,now:ZonedDateTime):Reminder? {
        if(r.days !in listOf(1,7)) return null
        var time=Instant.ofEpochMilli(r.due).atZone(now.zone)
        do { time=time.plusDays(r.days.toLong()) } while(!time.isAfter(now))
        return r.copy(due=time.toInstant().toEpochMilli())
    }
    fun fact(input:String):Pair<String,String>? {
        val s=input.trim().trimEnd('.')
        val owner=Regex("""(?i)^remember (?:that )?I run (.{1,100})$""").matchEntire(s)
        if(owner!=null) return "business" to owner.groupValues[1]
        val key=Regex("""(?i)^(?:remember (?:that )?|update |yaad rakho (?:ki )?)(?:my )?(.{1,45}?) (?:is|to|=) (.{1,220})$""").matchEntire(s)
        if(key!=null) return key.groupValues[1].trim().lowercase() to key.groupValues[2].trim()
        val name=Regex("""(?i)^yaad rakho mera naam (.+?) hai$""").matchEntire(s)
        if(name!=null) return "name" to name.groupValues[1]
        return null
    }
    fun sensitive(s:String)=Regex("""(?i)\b(?:otp|pin|password|passcode|cvv|api key|secret key|recovery phrase|bank account|card number|verification code)\b|\d{12,}""").containsMatchIn(s)
}
