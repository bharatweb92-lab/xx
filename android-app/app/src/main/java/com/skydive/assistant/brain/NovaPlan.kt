package com.skydive.assistant.brain

import com.skydive.assistant.brain.CommandRouter.Action
import com.skydive.assistant.brain.CommandRouter.Parsed

/** Read-only interpretation. No phone action runs while speech is provisional. */
object NovaPlan {
    private val connector = Regex("""(?i)(?:\s*[,;]\s*|\s+)(?:and then|aur phir|uske baad|and|then|aur|phir|और|फिर)\s+""")
    private val chat = Regex("""(?i)^(?:(?:please )?open (?:the )?)?(?:whatsapp )?chat (?:of |with |for )?(.+)$""")
    private val hindiChat = Regex("""(?i)^(.+?)\s+(?:ki|ka|ke|की|का)\s+(?:whatsapp )?(?:chat|चैट)(?:\s+(?:kholo|khol do|open karo|खोलो))?$""")
    private val follow = Regex("""(?i)^(?:tell (?:her|him|them)(?: that)?|(?:usko|use|usse|isko) (?:message|msg) (?:karo|likho|bhejo)(?: ki)?|reply(?: to (?:him|her))?)[:\s]+(.+)$""")
    private val send = Regex("""(?i)^(.+?)\s+ko\s+(?:whatsapp (?:par |pe )?)?(?:message|msg)\s+(?:karo|likho|bhejo)(?: ki)?[:\s]+(.+)$""")
    private val appStart = Regex("""(?i)^(?:open (?:the )?(?:google )?(whatsapp|chrome|youtube)|(?:google )?(whatsapp|chrome|youtube) (?:kholo|open karo|khol do))\s*[,.:]?\s*(?:(?:and then|aur phir|aur|and|then|phir)\s+)?""")
    private val destination = Regex("""(?i)^(?:open |go to )?(?:a |the |ek )?(?:new ?tab|naya tab|नया टैब)(?: open karo| kholo| खोलो)?$""")
    private val protected = Regex("""(?i)^(?:type |note |save note|note down|नोट |type karo|remind me|google karo|search for|search |play |टाइप )""")
    fun continuation(t:String) = Regex("""(?i).*\b(and|then|aur|phir|aur phir|uske baad|and then|और|फिर|chat of|chat with|open the|open|ki|ko|par|with)$""").matches(t.trim().trimEnd(',','.'))
    fun chatThenBrowser(raw:String):Pair<Parsed,Parsed>? {
        val pieces=raw.split(Regex("""(?i)[.,;]?\s+(?:uske baad|aur phir|and then|after that|then)\s*,?\s*(?=(?:open )?(?:google )?chrome\b)"""),limit=2)
        if (pieces.size!=2 || protected.containsMatchIn(raw)) return null
        val chatStep=plan(pieces.first()).singleOrNull() ?: return null
        if (chatStep.action!=Action.WHATSAPP) return null
        val browser=plan(pieces.last()).singleOrNull()
        return chatStep to (browser?.takeIf { it.action==Action.CHROME_TAB } ?: Parsed(Action.CLARIFY))
    }
    fun plan(raw:String, lastApp:String="", contact:String=""):List<Parsed> {
        val text=raw.trim().trimEnd('.','?','!','।')
        if (protected.containsMatchIn(text)) return listOf(CommandRouter.match(raw))
        val start=appStart.find(text)
        val app=start?.value?.lowercase()?.let { when {
            "whatsapp" in it -> "whatsapp"
            "youtube" in it -> "youtube"
            else -> "chrome"
        }} ?: lastApp
        val rest=if(start==null) text else text.drop(start.value.length).trim()
        if (rest.isEmpty() && start!=null) return listOf(Parsed(Action.OPEN_APP,app))
        val words=rest.replace(Regex("""(?i)^chat,?\s+(?:open|and open)\s+"""), "open ")
        if (app=="whatsapp" || words.contains("chat",true) || words.contains("चैट")) {
            val parts=words.split(connector,limit=2)
            val who=(chat.matchEntire(parts.first()) ?: hindiChat.matchEntire(parts.first()))?.groupValues?.get(1)?.trim()
            if (!who.isNullOrBlank()) {
                if(parts.size==1) return listOf(Parsed(Action.WHATSAPP,who))
                val msg=follow.matchEntire(parts[1])?.groupValues?.get(1)
                if(msg!=null) return listOf(Parsed(Action.WHATSAPP,who,msg))
            }
            send.matchEntire(words)?.let { return listOf(Parsed(Action.WHATSAPP,it.groupValues[1],it.groupValues[2])) }
            follow.matchEntire(words)?.let { if(contact.isNotBlank()) return listOf(Parsed(Action.WHATSAPP,contact,it.groupValues[1])) }
        }
        val tab=words.replace(Regex("""(?i)^(?:chrome (?:mein|me|par) |in chrome )"""),"")
        if (destination.matches(tab)) return listOf(Parsed(Action.CHROME_TAB))
        if (app in listOf("youtube","chrome") || Regex("""(?i)^(?:chrome|youtube) (?:par|pe|mein|me) """).containsMatchIn(words)) {
            val query=words.replace(Regex("""(?i)^(?:chrome|youtube) (?:par|pe|mein|me) """),"").replace(Regex("""(?i)^(?:ek )?(?:new tab|naya tab) (?:kholo|open karo) (?:aur|and) """),"").replace(Regex("""(?i)^google (?:par|pe) """),"").replace(Regex("""(?i)^(?:(?:youtube|chrome) (?:par|pe|mein|me) )?(?:(?:ek )?(?:new tab|naya tab) (?:kholo|open karo) (?:aur|and) )?(?:google (?:par |pe )?)?(?:search(?: for| karo)? |google karo )"""),"")
                .replace(Regex("""(?i) (?:search karo|dhundo)$"""),"")
                .replace(Regex("""(?i)^(?:chrome|youtube) (?:par|pe|mein|me) """),"")
            if (query.isNotBlank() && words.contains("search",true)) return listOf(
                Parsed(if(words.startsWith("youtube",true)||app=="youtube"&&!words.startsWith("chrome",true)) Action.PLAY_MEDIA else Action.CHROME_TAB,query))
        }
        val pieces=text.replace(Regex("""(?i),\s*(?=(?:set |turn |brightness |volume |torch ))""")," and ").split(connector)
        if(pieces.size in 2..6) {
            val parsed=pieces.map { CommandRouter.match(it.trim().trimEnd(',')) }
            if(parsed.all { it.action in setOf(Action.FLASHLIGHT,Action.VOLUME_UP,Action.VOLUME_DOWN,Action.VOLUME_SET,
                Action.BRIGHTNESS_UP,Action.BRIGHTNESS_DOWN,Action.BRIGHTNESS_SET,Action.BATTERY,Action.TIME,Action.DATE) }) return parsed
            if (start!=null) return listOf(Parsed(Action.CLARIFY))
        }
        return listOf(CommandRouter.match(raw))
    }
}
