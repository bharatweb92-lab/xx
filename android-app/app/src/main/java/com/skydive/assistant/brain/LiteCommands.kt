package com.skydive.assistant.brain

import com.skydive.assistant.brain.CommandRouter.Action
import com.skydive.assistant.brain.CommandRouter.Parsed

object LiteCommands {
    val allowed=setOf(Action.FLASHLIGHT,Action.VOLUME_SET,Action.BRIGHTNESS_SET,Action.MEDIA_KEY,Action.BATTERY,Action.DATE,Action.TIME,Action.OPEN_APP,Action.METRO)
    fun routine(raw:String):Pair<String,String>? {
        val m=Regex("""(?i)^(?:learn|save) routine (.{1,32}?)(?: means |:\s*)(.{1,200})$""").matchEntire(raw) ?: return null
        return m.groupValues[1].trim().lowercase() to m.groupValues[2].trim()
    }
    fun routinePlan(raw:String):List<Parsed>? {
        val steps=raw.split(Regex("""(?i)\s+(?:and then|then|aur phir|phir)\s+"""))
        if(steps.size !in 1..5) return null
        val list=steps.flatMap { NovaPlan.plan(it) }
        return list.takeIf { it.size in 1..5 && it.all { step -> step.action in allowed } }
    }
    private val numberWord = "zero one two three four five six seven eight nine".split(" ")
    fun phone(value:String):String? {
        val digits=value.trim().lowercase().split(Regex("""[\s(),.-]+""")).joinToString("") {
            val n=when(it) {
                "oh","शून्य","जीरो","ज़ीरो" -> 0
                "ek","एक" -> 1
                "do","दो" -> 2
                "teen","तीन" -> 3
                "char","chaar","चार" -> 4
                "panch","paanch","पांच","पाँच" -> 5
                "chhe","छह" -> 6
                "saat","सात" -> 7
                "aath","आठ" -> 8
                "nau","नौ" -> 9
                else -> numberWord.indexOf(it)
            }
            if(n<0) it.map { ch -> ch.digitToIntOrNull()?.digitToChar() ?: ch }.joinToString("") else n.toString()
        }
        return digits.takeIf { Regex("""\+?[0-9]{7,15}""").matches(it) }
    }
    private fun target(s:String)=phone(s) ?: s.trim()
    fun confirm(s:String)=s.trim().lowercase().trimEnd('.','!','?') in setOf(
        "confirm","confirm karo","yes confirm","haan confirm","send it","bhej do","call now","call karo","भेज दो","कन्फर्म")
    fun match(raw:String,app:String,person:String):Parsed? {
        val text=raw.trim().replace(Regex("""(?i)^(?:please |can you |could you )"""),"")
        val low=text.lowercase().trimEnd('.','?','!')
        if(low in listOf("call on this number","call this number","call the number on my screen","call the number visible on my screen","call this number on screen","is number par call karo"))
            return Parsed(Action.CALL,"@visible-phone")
        val key=when(low) {
            "pause","pause music","pause song","gaana roko","music pause karo" -> "pause"
            "resume music","play music","resume","resume playback","music chalao" -> "resume"
            "next","skip song","next song","next track","agla gaana" -> "next"
            "previous song","previous track","pichla gaana" -> "previous"
            "stop music","music band karo" -> "stop"
            else -> ""
        }
        if(key!="") return Parsed(Action.MEDIA_KEY,key)
        val metro=text.replace(Regex("""(?i)metro\s*list"""),"MetroList").trimEnd('.','!')
        val query=Regex("""(?i)^(?:play|search for|search) (.+?) (?:on|in|using) (?:my )?MetroList(?: app)?$""").matchEntire(metro)
            ?: Regex("""(?i)^(?:(?:open )?MetroList(?: kholo)?(?: par| pe| mein)?[, ]+(?:(?:and|aur) )?(?:play |search for |search )?)(.+?)(?: play karo| bajao| chalao| search karo)?$""").matchEntire(metro)
        if(query!=null && !low.endsWith("kholo")) {
            val q=query.groupValues[1].trim()
            return Parsed(Action.METRO,q,if(low.contains("search") && !low.contains("play")) "search" else "play")
        }
        if(low in setOf("metrolist kholo","open metrolist","open metro list")) return Parsed(Action.OPEN_APP,"metrolist")
        if(app=="metrolist" && low.startsWith("play ")) return Parsed(Action.METRO,text.drop(5),"play")
        Regex("""(?i)^(?:call|dial)(?: on)?(?: this| the)?(?: number)?[: ]+(.+)$""").matchEntire(text)?.let {
            val t=it.groupValues[1].trim().trimEnd('.','!')
            if(t.lowercase() in setOf("number","this number","this","the number","on this number") || t.contains("screen",true)) return Parsed(Action.CLARIFY)
            return Parsed(Action.CALL,target(t))
        }
        val wa=text.replace(Regex("""(?i)what['’]?s\s*app"""),"WhatsApp")
        Regex("""(?i)^(?:send (?:a )?(?:whatsapp )?message to|message|whatsapp) (.+?)(?: on whatsapp)?(?: saying | that |[: ,]+(?:ki )?["“]|:\s*)(.+)$""").matchEntire(wa)?.let {
            if(wa.contains("whatsapp",true)||app=="whatsapp") return Parsed(Action.WHATSAPP,target(it.groupValues[1]),it.groupValues[2].trimEnd('"','”'))
        }
        val rest=wa.replace(Regex("""(?i)^(?:open whatsapp|whatsapp kholo)[, ]+(?:(?:and|aur) )?"""),"")
        if(wa!=rest || app=="whatsapp" || wa.contains("whatsapp",true)) {
            val search=Regex("""(?i)^(?:search(?: for)?|find|open (?:the )?(?:whatsapp )?chat (?:of|with)|open whatsapp chat with) (?:this number |number )?(.+?)(?: on whatsapp)?(?: (?:and|aur) (?:open (?:the |his |her )?chat|chat kholo))?[.!]?$""").matchEntire(rest)
            if(search!=null) {
                val parts=search.groupValues[1].split(Regex("""(?i)\s+and (?:open (?:the |his |her )?chat and )?(?:send (?:him |her )?(?:a )?message(?: saying)?|tell (?:him|her)(?: that)?)[: ]+"""),limit=2)
                return Parsed(Action.WHATSAPP,target(parts.first()),parts.getOrNull(1).orEmpty())
            }
            if(app=="whatsapp" && person.isNotBlank()) {
                if(low in setOf("open her chat","open his chat","open the chat")) return Parsed(Action.WHATSAPP,person)
                Regex("""(?i)^(?:reply(?: to (?:him|her))?|send (?:him|her) (?:a )?message|tell (?:him|her)|isko reply karo)(?: saying| that)?[: ]+(.+)$""").matchEntire(rest)?.let {
                    return Parsed(Action.WHATSAPP,person,it.groupValues[1])
                }
            }
        }
        return null
    }
}
