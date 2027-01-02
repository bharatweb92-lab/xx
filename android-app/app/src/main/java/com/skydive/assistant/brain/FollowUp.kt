package com.skydive.assistant.brain

object FollowUp {
    private val preview=Regex("""(?i)^(?:read|show)(?: me)? (?:the )?(?:last|latest) (?:whats ?app )?message from (.+?)[.!?]?$""")
    private val hindi=Regex("""(?i)^(.+?) (?:ka|ke|का) (?:last|latest|आखिरी) (?:whatsapp |व्हाट्सऐप )?(?:message|मैसेज) (?:padho|dikhao|पढ़ो|दिखाओ)[.!?।]?$""")
    private val previous=setOf("previous app","go to previous app","open previous app","go back to the previous app","switch to previous app","switch to the previous app","pichla app kholo","पिछला ऐप खोलो")
    fun previousApp(input:String)=input.lowercase().trimEnd('.','?','!','।') in previous
    fun from(input:String):String? {
        if(Regex("""(?i)^(?:note|type|reply|tell|remember|ask|send|copy|remind|message|save) """).containsMatchIn(input)) return null
        return (preview.matchEntire(input) ?: hindi.matchEntire(input))?.groupValues?.get(1)?.trim()
    }
    fun resolve(input:String,person:String):String {
        val s=input.trim()
        if(person.isBlank()) return s
        return when(s.lowercase().trimEnd('.','?','!','।')){
            "call him","call her","call them","usko call karo","उसे कॉल करो" -> "Call $person"
            "open their chat","uski chat kholo","उसकी चैट खोलो" -> "Open WhatsApp and open the chat of $person"
            else -> s.replaceFirst(Regex("""(?i)^(?:isko reply karo|reply to that|reply to them|उसे जवाब दो|जवाब दो|उसको मैसेज करो|usko reply karo)(?: ki)?[: ]+"""),"Reply ")
        }
    }
    fun speech(input:String):String {
        val s=input.trim().trimEnd('।')
        return when(s) {
            "पहला लिंक खोलो","पहले लिंक पर क्लिक करो" -> "click the first link"
            "दूसरा लिंक खोलो","दूसरे लिंक पर क्लिक करो" -> "click the second link"
            "पिछली स्क्रीन पर जाओ","वापस जाओ" -> "Go back"
            "होम स्क्रीन पर जाओ" -> "Go home"
            "नीचे स्क्रॉल करो" -> "Scroll down"
            "ऊपर स्क्रॉल करो" -> "Scroll up"
            "भेज दो","कन्फर्म" -> s
            "रद्द करो","कैंसल करो" -> "Cancel"
            "रुको" -> "Wait"
            "जारी रखो" -> "Continue"
            else -> input
        }
    }
    class Apps {
        private var current=""
        private var previous=""
        fun opened(label:String) {
            if(label.isNotBlank() && !label.equals(current,true)) {
                previous=current
                current=label
            }
        }
        fun previous()=previous
        fun clear(){previous="";current=""}
    }
}
