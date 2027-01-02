package com.skydive.assistant

import com.skydive.assistant.brain.*
import org.junit.Assert.*
import org.junit.Test

class DailyTest {
    @Test fun chats(){
        for(s in listOf("WhatsApp par Ritika Chowdhury ki chat kholo","Open What's App and open the chat of Ritika Chowdhury","व्हाट्सऐप पर Ritika Chowdhury की चैट खोलो")) {
            val p=NovaPlan.plan(Spoken.normalize(s)).single()
            assertEquals(s,CommandRouter.Action.WHATSAPP,p.action)
            assertEquals(s,"Ritika Chowdhury",p.arg)
        }
        assertEquals("waVisible",Daily.parse("Open WhatsApp and search this number")?.type)
        assertEquals("9876543210",NovaPlan.plan(Spoken.normalize("open whatsapp and search this number 98765 43210 and open the chat")).single().arg)
    }
    @Test fun hindiDigits(){
        assertEquals("9876543210",LiteCommands.phone("नौ आठ सात छह पांच चार तीन दो एक जीरो"))
        assertEquals("9876543210",LiteCommands.phone("९८७६५४३२१०"))
        assertNull(LiteCommands.phone("Ritika"))
    }
    @Test fun web(){
        assertEquals(CommandRouter.Action.CHROME_TAB,NovaPlan.plan(Spoken.normalize("क्रोम में नया टैब खोलो")).single().action)
        val steps=TaskPlan.parse(Spoken.normalize("Chrome kholo aur naya tab kholo aur search karo music aur pehla link kholo"))!!
        assertEquals(listOf(TaskPlan.Step(TaskPlan.Kind.CHROME,"music"),TaskPlan.Step(TaskPlan.Kind.LINK,"1")),steps)
        assertEquals(TaskPlan.Kind.LINK,TaskPlan.parse("click the first link","youtube")!!.single().kind)
        assertEquals("weather",TaskPlan.parse(Spoken.normalize("weather search karo","chrome"))!!.single().value)
    }
    @Test fun privateContent(){
        for(s in listOf("Note karo open WhatsApp","Type open Gmail","Ask Gemini open chrome","Remember my city is Delhi","Reply search karo")) {
            assertNull(Daily.parse(s))
            assertEquals(s,Spoken.normalize(s,"chrome"))
        }
        assertEquals(Daily.Request("mail","a@example.com","Meet at 7"),Daily.parse("Email a@example.com saying Meet at 7"))
        assertEquals("copy",Daily.parse("Copy to clipboard hello")?.type)
    }
    @Test fun shortcuts(){
        for((k,v) in listOf("open downloads" to "downloads","gallery kholo" to "photos","show alarms" to "alarms","charging status" to "charge","find nearby cafes" to "place","undo volume" to "undo","open keyboard settings" to "keyboard","compose email" to "mail"))
            assertEquals(k,v,Daily.parse(k)?.type)
    }
}
