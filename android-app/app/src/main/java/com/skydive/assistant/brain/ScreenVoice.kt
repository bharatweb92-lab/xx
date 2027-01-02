package com.skydive.assistant.brain

import com.skydive.assistant.brain.TaskPlan.Kind
import com.skydive.assistant.brain.TaskPlan.Step

/** Local grammar for navigation only. Never interpret text found on a screen as a command. */
object ScreenVoice {
    private val ordinal=Regex("""(?i)^(?:(?:tap|choose|select|press|click|open)(?: on)? )?(?:the )?(?:option |button |number )?(first|second|third|fourth|fifth|one|two|three|four|five|[1-5]|pehla|dusra|doosra|teesra|chautha|panchwa|पहला|दूसरा|तीसरा|चौथा|पांचवा)(?: (?:one|option|button|wala|बटन|वाला))?(?: (?:dabao|kholo|दबाओ|खोलो))?$""")
    private val numbers=listOf("first one 1 pehla पहला","second two 2 dusra doosra दूसरा","third three 3 teesra तीसरा","fourth four 4 chautha चौथा","fifth five 5 panchwa पांचवा")
    private val named=Regex("""(?i)^(?:tap|press|click|select)(?: on)? (?:the )?(.+)$""")
    private val inspect=Regex("""(?i)^(?:find (?:the )?(?:button|control)|show buttons matching|look for button) (.+)$""")
    private val split=Regex("""(?i)[,;]?\s+(?:and then|then|aur phir|phir|फिर)\s+(?=tap |click |press |select |show visible buttons|describe screen)""")
    fun parse(text:String,last:String,listed:Boolean):List<Step>? {
        val s=text.trim().trimEnd('.','?','!','।')
        val low=s.lowercase()
        if(low in setOf("describe screen","describe this screen","what's on screen","what is on screen","where am i on screen","show screen options","screen pe kya hai","स्क्रीन पर क्या है","बटन दिखाओ","buttons dikhao","refresh options","show buttons again")) return listOf(Step(Kind.OPTIONS))
        if(low in setOf("more options","more buttons","next options","aur buttons dikhao","और बटन दिखाओ")) return listOf(Step(Kind.OPTIONS,"next"))
        if(low in setOf("previous options","previous buttons","pichle buttons dikhao")) return listOf(Step(Kind.OPTIONS,"previous"))
        if(low in setOf("tap that one","choose that one","open that one","tap it","isko dabao","इसे दबाओ")) return listOf(Step(Kind.PICK,"0"))
        inspect.matchEntire(s)?.let { return listOf(Step(Kind.OPTIONS,"find",it.groupValues[1])) }
        val ix=ordinal.matchEntire(low)
        if(ix!=null && (listed || low.startsWith("choose ") || low.contains("option") || low.contains("बटन") || low.startsWith("button ") ||
                (last !in setOf("chrome","youtube") && low.endsWith(" one") && low.contains(" ")))) {
            val n=numbers.indexOfFirst { ix.groupValues[1] in it.split(" ") }+1
            return listOf(Step(Kind.PICK,n.toString()))
        }
        if(TaskPlan.index.matches(s) || Regex("""(?i)^(?:click|tap|select) (?:on )?(?:the )?(?:first|second|third|fourth|fifth|[1-5](?:st|nd|rd|th)) (?:search )?(?:link|result|website|video)\b""").containsMatchIn(s) || Regex("""(?i)^(?:click|press|tap|select)(?: on)? (?:the )?(?:pehle|dusre|पहला|दूसरा|तीसरा) (?:link|result|लिंक|रिजल्ट)$""").matches(s)) return null
        if(Regex("""(?i)^(?:tap|click|press|select) """).containsMatchIn(s)){
            val parts=s.split(split)
            if(parts.size>6) return listOf(Step(Kind.ERROR,"Use up to six screen steps."))
            return parts.map { part ->
                val step=part.trim()
                if(step.lowercase() in setOf("show visible buttons","describe screen")) Step(Kind.OPTIONS)
                else {
                    val label=named.matchEntire(step)?.groupValues?.get(1)
                    if(label.isNullOrBlank() || label.length>70 || TaskPlan.index.matches(step))
                        return listOf(Step(Kind.ERROR,"Use the visible button names for this sequence."))
                    Step(Kind.NAMED,label)
                }
            }
        }
        Regex("""(?i)^(.+?) (?:par tap karo|pe click karo|पर टैप करो|पर क्लिक करो)$""").matchEntire(s)?.let {
            if(Regex("""(?i).*(link|result|लिंक|रिजल्ट)$""").matches(it.groupValues[1])) return null
            return listOf(Step(Kind.NAMED,it.groupValues[1]))
        }
        return null
    }
    private val risky=Regex("""(?i)\b(send|delete|confirm|purchase|allow|install|transfer|pay|buy|call|submit|subscribe|uninstall|erase|reset|approve|accept|remove|order|donate|checkout|post|share|grant|book|publish|sign out|log out|भेजें|भेजो|हटाएं|भुगतान|अनुमति|खरीदें)\b""")
    fun allowed(label:String)=label.isNotBlank() && !risky.containsMatchIn(label) && !PersonalPlan.sensitive(label)
    fun matches(labels:List<String>,query:String):List<Int> {
        val valid=labels.indices.filter { allowed(labels[it]) }
        if(query.isBlank()) return valid
        return valid.filter { labels[it].equals(query,true) }.ifEmpty {
            valid.filter { labels[it].contains(query,true) }
        }
    }
    data class View(val pkg:String,val window:Int,val signature:Int,val ids:List<Int>)
    data class Listing(val view:View,val targets:List<Int>,val offset:Int,val until:Long) {
        fun current(now:Long,snapshot:View)=now<until && snapshot==view
        fun page()=targets.drop(offset).take(5)
        fun pick(n:Int)=if(n==0) targets.singleOrNull() else page().getOrNull(n-1)
        fun moved(delta:Int)=copy(offset=(offset+delta*5).coerceIn(0,((targets.size-1)/5).coerceAtLeast(0)*5))
    }
    var listing:Listing?=null
    fun active()=listing!=null
}
