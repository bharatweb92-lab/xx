package com.skydive.assistant.brain

import java.net.URI

object ToolsPlan {
    enum class Mode(val title:String) {
        RIDES("Rides"), FOOD("Food"), NEAR("Nearby"), PAY("UPI"), COMPARE("Prices"),
        SCAN("Scan"), TRANSLATE("Translate"), CAMERA("Identify"), SUMMARY("Summary"),
        RESEARCH("Research"), WRITE("Replies"), FORM("Forms")
    }
    data class Request(val mode:Mode,val value:String="",val provider:String="",val extra:String="",val capture:Boolean=false)
    data class Handoff(val pkg:String,val text:String,val ride:Boolean,val until:Long) {
        fun accepts(active:String?,destination:Boolean,now:Long)=now<until && ride==destination && active==pkg &&
            pkg in (if(ride) setOf("com.rapido.passenger","com.ubercab") else setOf("in.swiggy.android","com.application.zomato"))
    }
    fun fill(input:String):Boolean?=when(input.lowercase().trimEnd('.','!','?')){
        "paste destination","fill destination","destination paste karo" -> true
        "paste dish","fill food search","dish paste karo" -> false
        else -> null
    }
    val examples=listOf("Book a Rapido to Tatanagar station","Uber to Jubilee Park","Order dosa on Swiggy",
        "Find nearby pharmacies","Prepare UPI payment","Compare prices for wired earphones","Read this screen",
        "Translate this screen to Hindi","Summarize this screen","Identify an object","Summarize a document",
        "Research solar eclipses","Smart reply","Help me fill a form","Clipboard assistant")
    fun parse(input:String):Request? {
        val s=input.trim().replace(Regex("""(?i)^(?:please |can you |could you |zara )"""),"")
        val low=s.lowercase().trimEnd('.','!','?','।')
        fun parts(p:String)=Regex(p,RegexOption.IGNORE_CASE).matchEntire(s)?.groupValues
        if(Regex("""(?i)^(?:note|type|ask gemini|remember|remind|send (?:a )?(?:message|sms)|tell|reply to|learn|teach|add step|run routine|save note|copy to clipboard) """).containsMatchIn(s)) return null
        parts("""(?:rapido|uber) (?:book karo|bulao) (.+?)(?: ke liye)?""")?.let {
            return Request(Mode.RIDES,it[1],if(low.startsWith("uber"))"Uber" else "Rapido")
        }
        parts("""(swiggy|zomato) (?:par|se|pe) (.+?) (?:order karo|dhundo|search karo)""")?.let {
            return Request(Mode.FOOD,it[2],if(low.startsWith("swiggy"))"Swiggy" else "Zomato")
        }
        parts("""(?:mere paas|aas paas) (.+?) (?:dhundo|dikhao)""")?.let{return Request(Mode.NEAR,it[1])}
        parts("""(?:book |prepare |get |take )?(?:me )?(?:a |an )?(rapido|uber)(?: ride| bike| cab| auto)?(?: to (.+))?""")?.let {
            return Request(Mode.RIDES,it[2],if(it[1].equals("uber",true)) "Uber" else "Rapido")
        }
        parts("""(?:rapido|uber) (?:se )?(.+?) (?:chalo|le chalo|jana hai)""")?.let{
            return Request(Mode.RIDES,it[1],if(low.startsWith("uber")) "Uber" else "Rapido")
        }
        parts("""(?:order|find|search for) (.+?) (?:on|from|using) (swiggy|zomato)[.!]?""")?.let{
            return Request(Mode.FOOD,it[1],if(it[2].equals("swiggy",true))"Swiggy" else "Zomato")
        }
        parts("""(?:order food|order dinner|food delivery|khana order karo)(?: (.+))?""")?.let{return Request(Mode.FOOD,it[1])}
        parts("""(?:find services near me|nearby services|nearby help)(?: (.+))?""")?.let{return Request(Mode.NEAR,it[1])}
        parts("""(?:prepare (?:a )?(?:upi )?payment (?:of )?|pay |send ₹)(?:rs\.? ?|₹ ?)?([0-9.,]+)(?: rupees)? to ([^\s]+)""")?.let {
            return Request(Mode.PAY,it[2],"",it[1])
        }
        if(low in listOf("upi payment karo","payment taiyar karo","पेमेंट करो","यूपीआई पेमेंट करो")) return Request(Mode.PAY)
        if(Regex("""^(?:pay|upi|prepare (?:a )?(?:upi )?payment|send money|make (?:a )?(?:upi )?payment|payment karo|send (?:rs\.?|₹|\d+ rupees))\b.*""").matches(low)) return Request(Mode.PAY)
        if(low=="compare prices" || low=="compare products") return Request(Mode.COMPARE)
        parts("""(?:compare prices?(?: for| of)?|price check|compare products|compare) (.+)""")?.let{return Request(Mode.COMPARE,it[1])}
        parts("""(?:research online|research|look up online|web research) (.+)""")?.let{return Request(Mode.RESEARCH,it[1])}
        parts("""(?:summari[sz]e|explain) (https://\S+)""")?.let{return Request(Mode.SUMMARY,it[1])}
        parts("""(?:translate|convert) (.+?) (?:to|into) (hindi|english)[.!]?""")?.let {
            val screen=it[1].lowercase() in setOf("this screen","my screen","the screen","screen")
            return Request(Mode.TRANSLATE,if(screen) "" else it[1],if(it[2].equals("hindi",true)) "Hindi" else "English",capture=screen)
        }
        parts("""(?:draft a reply to|suggest a reply to|smart reply to|rewrite this)[: ]+(.+)""")?.let{return Request(Mode.WRITE,it[1])}
        return when(low) {
            "nova tools","open nova tools","open tools" -> Request(Mode.RIDES)
            "explain this form","is form ko samjhao" -> Request(Mode.FORM,capture=true)
            "screen ka summary do","स्क्रीन का सारांश दो" -> Request(Mode.SUMMARY,capture=true)
            "screen hindi mein translate karo","स्क्रीन हिंदी में ट्रांसलेट करो" -> Request(Mode.TRANSLATE,provider="Hindi",capture=true)
            "read this screen","read my screen","scan screen","read screen text","screen padho","स्क्रीन पढ़ो" -> Request(Mode.SCAN,capture=true)
            "translate screen","translate this screen","screen translate karo" -> Request(Mode.TRANSLATE,capture=true)
            "summarize screen","summarize this screen","summarise this screen","summarize this page" -> Request(Mode.SUMMARY,capture=true)
            "scan image","scan document","scan screenshot","extract text","ocr" -> Request(Mode.SCAN)
            "ye kya hai","identify object","identify an object","what is this object","camera assistant" -> Request(Mode.CAMERA)
            "summarize a document","summarize document","summarize website","summarize pdf","summarise pdf" -> Request(Mode.SUMMARY)
            "help me fill a form","help me fill this form","form assistant","fill a form" -> Request(Mode.FORM)
            "smart reply","clipboard assistant","ai keyboard","help me write","rewrite clipboard" -> Request(Mode.WRITE)
            "compare prices","compare products" -> Request(Mode.COMPARE)
            "research","web research" -> Request(Mode.RESEARCH)
            "translate","translate text" -> Request(Mode.TRANSLATE)
            else -> null
        }
    }
    fun amount(raw:String):String? {
        if(!Regex("""(?:0|[1-9]\d{0,6})(?:\.\d{1,2})?""").matches(raw.trim())) return null
        return raw.trim().toBigDecimal().takeIf{it.signum()>0}?.setScale(2)?.toPlainString()
    }
    fun vpa(s:String)=Regex("""[A-Za-z0-9][A-Za-z0-9._-]{1,127}@[a-zA-Z][a-zA-Z0-9.-]{1,63}""").matches(s.trim())
    fun publicUrl(s:String):Boolean=runCatching {
        val u=URI(s)
        val h=u.host?.lowercase() ?: return false
        u.scheme=="https" && u.userInfo==null && u.port==-1 && u.rawQuery==null && u.fragment==null &&
            Regex("""[a-z0-9.-]+\.[a-z]{2,}""").matches(h) && !h.endsWith(".local") && !h.endsWith(".internal")
    }.getOrDefault(false)
    fun localSummary(s:String):String {
        val sentences=s.split(Regex("""(?<=[.!?।])\s+|\n+""")).map{it.trim()}.filter{it.length>8}
        if(sentences.size<=3) return s.take(1000)
        val words=sentences.map { line->line.lowercase().split(Regex("""[^\p{L}\p{M}\d]+""")).filter{it.length>3}.distinct() }
        val freq=words.flatten().groupingBy{it}.eachCount()
        return sentences.indices.sortedByDescending { i->words[i].sumOf { freq[it] ?: 0 }.toDouble() /
            kotlin.math.sqrt(words[i].size.coerceAtLeast(1).toDouble()) }.take(3).sorted().joinToString("\n\n"){sentences[it].take(360)}
    }
}
