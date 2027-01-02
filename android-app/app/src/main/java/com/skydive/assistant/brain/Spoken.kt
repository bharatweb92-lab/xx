package com.skydive.assistant.brain

object Spoken {
    private val prefix=Regex("""(?i)^(?:(?:please |could you |can you |zara )?(?:open |launch |start )?(?:my )?(?:what['’]?s?\s*app|व्हाट्सऐप|व्हाट्सएप|वॉट्सऐप)(?=[ ,.!?।]|$))""")
    private val browser=Regex("""(?i)^(?:(?:please |could you |can you )?(?:open |launch )?(?:google )?(chrome|youtube|क्रोम|यूट्यूब)(?=[ ,.!?।]|$))""")
    private val protected=Regex("""(?i)^(?:note|type|copy|ask|remember|message|send|remind|tell|reply|email|learn|save|teach|add step|run routine)\b""")
    fun normalize(raw:String,last:String=""):String {
        val s=raw.trim()
        if(protected.containsMatchIn(s)) return s
        val wa=prefix.find(s)
        if(wa!=null) {
            val rest=s.drop(wa.value.length).trim().trimEnd('.','!','?','।')
            if(rest.lowercase() in setOf("business","business kholo")) return s
            if(rest.isBlank() && !s.contains("open ",true) && !s.contains("launch ",true) && !s.contains("start ",true)) return s
            if(rest.lowercase() in listOf("","open","kholo","khol do","open karo","खोलो","please","chala de","chalao")) return "Open WhatsApp"
            val after=rest.replace(Regex("""(?i)^(?:kholo|खोलो|khol do|open karo)?[, ]*(?:(?:and then|and|aur|then|phir|और|फिर|par|pe|mein|me|पर|में) )?"""),"")
            val chat=Regex("""(?i)^(.+?)(?:'s|’s| ki| ka| की| का) (?:chat|चैट)(?: kholo| khol do| खोलो| open karo)?$""").matchEntire(after.removePrefix("open "))
            if(chat!=null && !chat.groupValues[1].contains("message",true)) return "Open WhatsApp and open the chat of "+chat.groupValues[1]
            if(Regex("""(?i)^(?:search|find|open |chat |send |prepare )""").containsMatchIn(after)) return "Open WhatsApp and "+after.replaceFirst(Regex("""(?i)^search (?:for )?(?:this )?number (?=[+\d])"""),"search ")
            return s
        }
        val b=browser.find(s)
        val app=if(b==null) last else if(b.groupValues[1].lowercase() in listOf("chrome","क्रोम")) "chrome" else "youtube"
        if(b!=null || app=="chrome" || app=="youtube") {
            val t=if(b==null) s else s.drop(b.value.length).trim().replace(Regex("""(?i)^(?:kholo|खोलो|khol do|open karo)?[, ]*(?:(?:and then|then|and|aur|phir|और|फिर|par|pe|mein|me|पर|में) )?"""),"")
            if(b!=null && t.trimEnd('.','!','?','।').isBlank()) return "Open $app"
            val withoutTab=t.replace(Regex("""(?i)^(?:open )?(?:a |ek |एक )?(?:new tab|naya tab|नया टैब)(?: kholo| खोलो| open karo)?[, ]+(?:and then|and|aur|then|phir|और|फिर) """),"")
            if(app=="chrome" && Regex("""(?i)^(?:open )?(?:a |ek |एक )?(?:new tab|naya tab|नया टैब)(?: kholo| खोलो| open karo)?[.?!।]?$""").matches(t)) return "Open Chrome and open a new tab"
            val query=Regex("""(?i)^(?:search(?: for| karo)?|सर्च करो) (.+)$""").matchEntire(withoutTab)
                ?: Regex("""(?i)^(.+?) (?:search karo|dhundo|सर्च करो)[.?!।]?$""").matchEntire(withoutTab)
            if(query!=null && !withoutTab.startsWith("search on ",true) && !Regex("""(?i)^search (?:chrome|youtube) for """).containsMatchIn(withoutTab)) {
                val what=query.groupValues[1].replaceFirst(Regex("""(?i)^google (?:par|pe) """),"").replace(Regex("""(?i) (?:aur|phir|और|फिर) (?:pehla|pehle|पहला|पहले) (?:link|result|लिंक|रिजल्ट) (?:par |pe |पर )?(?:kholo|click karo|खोलो|क्लिक करो)[.!।]?$""")," then click the first link")
                return "Open $app and search for $what"
            }
        }
        return s
    }
}
