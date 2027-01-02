package com.skydive.assistant.brain

/** A closed set of typed steps. No side effects or model-generated instructions. */
object TaskPlan {
    enum class Kind { CHAT, PLAY, VOLUME, CHROME, LINK, FIND, PHONE, YOUTUBE, VIDEO, BUTTON, OPTIONS, PICK, NAMED, HOLD, MEDIA, ERROR }
    data class Step(val kind:Kind,val value:String="",val body:String="")
    val favorite=Regex("""(?i)^(?:my )?(?:favourite|favorite|fav) (?:song|track)$""")
    private val separator=Regex("""(?i)(?:\s*[,;.]\s*(?:(?:and then|then|and|aur phir|phir|aur|uske baad)\s+)?|\s+(?:and then|then|and|aur phir|phir|aur|uske baad)\s+|\s+(?=(?:click |scroll |set (?:the )?volume |play the |show me the )))(?=(?:(?:open |launch )?metro\s*list\b|(?:set |adjust )?(?:the )?(?:music |media )?volume\b|(?:click|tap|open|play|select) (?:on )?(?:the )?(?:first|second|third|fourth|fifth|1st|2nd|3rd|4th|5th) (?:search )?(?:website|result|link|video)\b|scroll (?:down |up )?(?:until|to) |(?:show|find|extract) (?:me )?(?:the )?(?:phone|contact) number))""")
    private val afterDraft=Regex("""(?i)(?:[.,;]?\s+)(?:and then|then|aur phir|phir|uske baad)\s*,?\s*(?=(?:open |launch )?(?:metro\s*list|chrome|youtube)\b|play .+ on metro\s*list|set (?:the )?volume )""")
    private val wa=Regex("""(?i)^(?:(?:open |launch )?whats\s*app(?: kholo)?[, ]+(?:(?:and|aur) )?(?:search(?: for)?|find|open (?:the )?chat (?:of|with)) |(?:send |prepare )(?:a )?whatsapp message to )(.+?)(?:\s*[,;]\s*|\s+)(?:(?:and|aur) )?(?:open (?:the |her |his )?chat[, ]+(?:and )?)?(?:(?:prepare|draft|send|write) (?:(?:her|him) )?(?:a )?(?:message|reply)(?: saying| that)?|tell (?:him|her)(?: that)?|saying|(?:usko |usse )?message (?:karo|likho|bhejo)(?: ki)?)[\s:]+(.+)$""")
    private val hindi=Regex("""(?i)^(?:whatsapp kholo[, ]+(?:aur )?)?(.+?)\s+(?:ko whatsapp (?:par |pe )?|ki chat kholo aur (?:usko )?)message (?:karo|bhejo|likho)(?: ki)?[: ]+(.+)$""")
    private val volume=Regex("""(?i)^(?:set |adjust )?(?:the )?(?:music |media )?volume(?: to)? (\d{1,3})(?:\s*%| percent)?(?: karo)?$""")
    internal val index=Regex("""(?i)^(?:(?:click|tap|play|select|open)(?: on)? )?(?:the )?(first|second|third|fourth|fifth|1st|2nd|3rd|4th|5th|pehla|dusra|teesra)(?: (?:search )?(website|link|result|video|button|one|wala))?(?: kholo| play karo)?$""")
    private val num=listOf("first","second","third","fourth","fifth")
    /** At most one insertion, deletion or substitution. Only used for suggestions. */
    fun nearName(a:String,b:String):Boolean {
        val left=a.trim().lowercase()
        val right=b.trim().lowercase()
        if(left.length<4 || kotlin.math.abs(left.length-right.length)>1 || left.length>48) return false
        var i=0
        var j=0
        var changes=0
        while(i<left.length && j<right.length) {
            if(left[i]==right[j]) { i++;j++;continue }
            if(++changes>1) return false
            if(left.length>=right.length) i++
            if(right.length>=left.length) j++
        }
        return changes+(left.length-i)+(right.length-j)<=1
    }
    fun edit(body:String,spoken:String):String? {
        Regex("""(?i)^(?:change (?:the )?message to|replace (?:the )?message with|make it say|message badlo)[: ]+(.+)$""")
            .matchEntire(spoken)?.let{return it.groupValues[1].trim().takeIf(String::isNotBlank)}
        val m=Regex("""(?i)^(?:change|replace) (.+?) (?:to|with) (.+)$""").matchEntire(spoken) ?: return null
        val old=m.groupValues[1]
        val pos=body.indexOf(old,ignoreCase=true)
        if(pos<0 || body.indexOf(old,pos+1,true)>=0) return null
        return body.replaceRange(pos,pos+old.length,m.groupValues[2])
    }
    fun parse(raw:String,last:String="",person:String=""):List<Step>? {
        val text=raw.trim().replace(Regex("""(?i)^(?:please |can you |could you |zara )"""),"")
        if(text.isBlank() || Regex("""(?i)^(?:note |type |ask gemini |save |learn |run routine |remind |google karo |नोट |टाइप )""").containsMatchIn(text)) return null
        val low=text.lowercase().trimEnd('.','?','!')
        ScreenVoice.parse(text,last,ScreenVoice.active())?.let { return it }
        if(Regex("""(?i)^(?:whats ?app|chrome|youtube|metro ?list) (?:chala de|chalao|open kar do|khol|khol do)$""").matches(low)) return null
        if(low in setOf("what can i tap","what can i tap here","show visible buttons","show screen controls","screen par kya hai","what is on my screen","what's on my screen")) return listOf(Step(Kind.OPTIONS))
        if(low.startsWith("long press ")) return listOf(Step(Kind.HOLD,text.drop(11)))
        if(low in setOf("what song is playing","what's playing","what is playing","restart this song","restart song","shuffle","repeat song") ||
            Regex("""(?:forward|rewind|skip forward|go back) \d{1,3} seconds?""").matches(low)) return listOf(Step(Kind.MEDIA,low))
        if(low.contains("whatsapp business") && low!="open whatsapp business") return listOf(Step(Kind.ERROR,"Use Open WhatsApp Business and choose the chat manually."))
        val cut=afterDraft.find(text)
        val head=if(cut==null) text else text.take(cut.range.first)
        val match=wa.matchEntire(head) ?: hindi.matchEntire(head)
        val reply=if(last=="whatsapp" && person.isNotBlank()) Regex("""(?i)^(?:tell (?:her|him)(?: that)?|reply(?: to (?:him|her))?|usko message karo(?: ki)?|send (?:him|her) (?:a )?message(?: saying)?)[: ]+(.+)$""").matchEntire(head) else null
        val steps=mutableListOf<Step>()
        if(match!=null || reply!=null) {
            val who=match?.groupValues?.get(1)?.trim()?.trimEnd(',') ?: person
            val body=(match?.groupValues?.get(2) ?: reply!!.groupValues[1]).trim().trim('"','“','”')
            if(who.isBlank() || body.isBlank() || who.length>85) return listOf(Step(Kind.ERROR,"Say the full contact name and message."))
            steps.add(Step(Kind.CHAT,LiteCommands.phone(who) ?: who,body))
            if(cut==null) return steps
        }
        val rest=if(steps.isEmpty()) text else text.drop(cut!!.range.last+1)
        if(steps.isNotEmpty() && rest.startsWith("chrome",true)) {
            val tab=NovaPlan.plan(rest).singleOrNull()
            if(tab?.action==CommandRouter.Action.CHROME_TAB) return steps + Step(Kind.CHROME,tab.arg)
        }
        val cleaned=rest.trimEnd('.','!','?').replace(Regex("""(?i)metro\s+list"""),"MetroList")
        val pieces=cleaned.split(separator).filter(String::isNotBlank)
        if(pieces.size>6) return listOf(Step(Kind.ERROR,"Please split this into shorter tasks."))
        var app=last
        for(piece in pieces) {
            val part=piece.trim().trimEnd(',')
            val l=part.lowercase()
            val v=volume.matchEntire(part)
            val ix=index.matchEntire(part)
            val browser=Regex("""(?i)^(?:(?:open |launch )?(chrome|youtube)(?: kholo)?[, ]+(?:(?:and|aur|then) )?(?:(?:open )?(?:a )?new tab[, ]+(?:and )?)?search(?: for)? |search (?:on )?(chrome|youtube) for )(.+)$""").matchEntire(part)
            val metro=Regex("""(?i)^(?:(?:open |launch )?metrolist(?: kholo)?(?: par| pe| mein)?[, ]+(?:(?:and|aur|then) )?(?:(?:play|search for) )?)(.+?)(?: bajao| play karo| chalao)?$""").matchEntire(part)
            val song=Regex("""(?i)^play (.+?) on (?:my )?metrolist(?: app)?$""").matchEntire(part)
            val find=Regex("""(?i)^scroll (?:down )?(?:until (?:you see )?|to )(?:the )?(.+?)(?: section| appears)?$""").matchEntire(part)
            val step=when {
                v!=null -> Step(Kind.VOLUME,v.groupValues[1])
                browser!=null -> {
                    app=(browser.groupValues[1]+browser.groupValues[2]).lowercase()
                    Step(if(app=="chrome") Kind.CHROME else Kind.YOUTUBE,browser.groupValues[3])
                }
                l.startsWith("search ") && app in setOf("chrome","youtube") -> Step(if(app=="chrome") Kind.CHROME else Kind.YOUTUBE,part.drop(7).removePrefix("for "))
                song!=null || metro!=null && !l.contains("search") && !l.endsWith("kholo") -> Step(Kind.PLAY,(song ?: metro!!).groupValues[1])
                l.startsWith("play ") && (app=="metrolist" || favorite.matches(part.drop(5))) && ix==null -> Step(Kind.PLAY,part.drop(5))
                find!=null -> Step(Kind.FIND,find.groupValues[1])
                Regex("""(?:show|find|extract) (?:me )?(?:the )?(?:phone|contact) number""").matches(l) -> Step(Kind.PHONE)
                ix!=null && ix.groupValues[2].isNotBlank() -> {
                    val digit=ix.groupValues[1].lowercase()
                    val n=digit.first().digitToIntOrNull() ?: when(digit) { "pehla"->1;"dusra"->2;"teesra"->3;else->num.indexOf(digit)+1 }
                    val type=ix.groupValues[2].lowercase()
                    Step(when { type=="button"->Kind.BUTTON
                        type=="video" || app=="youtube" && type !in setOf("link","website")->Kind.VIDEO
                        else->Kind.LINK },n.toString())
                }
                else -> if(steps.isNotEmpty() && (steps.first().kind in listOf(Kind.CHAT,Kind.CHROME,Kind.YOUTUBE,Kind.PLAY))) return listOf(Step(Kind.ERROR,"Please give the steps separately.")) else return null
            }
            if(step.kind==Kind.VOLUME && step.value.toInt() !in 0..100) return listOf(Step(Kind.ERROR,"Volume must be 0–100%."))
            steps.add(step)
        }
        return steps.takeIf { it.isNotEmpty() && !(it.size==1 && it.first().kind==Kind.VOLUME) }
    }
}
