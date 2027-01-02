package com.skydive.assistant

import com.skydive.assistant.brain.*
import com.skydive.assistant.brain.TaskPlan.Kind
import com.skydive.assistant.brain.TaskPlan.Step
import org.junit.Assert.*
import org.junit.Test

class ScreenVoiceTest {
    @Test fun exactBeforePartial() {
        val labels=listOf("Settings","Account settings","Privacy settings","Send","Reset password","Delete account","Pay now")
        assertEquals(listOf(0),ScreenVoice.matches(labels,"settings"))
        assertEquals(listOf(0,1,2),ScreenVoice.matches(labels,"sett"))
        assertTrue(ScreenVoice.matches(labels,"delete").isEmpty())
        assertEquals(listOf(0,1),ScreenVoice.matches(listOf("Next","Next"),"next"))
    }
    @Test fun stablePages() {
        val v=ScreenVoice.View("app",5,7,(1..12).toList())
        val a=ScreenVoice.Listing(v,(0..11).toList(),0,30000)
        assertEquals(5,a.moved(1).pick(1))
        assertEquals(11,a.moved(2).pick(2))
        assertNull(a.moved(2).pick(3))
        assertNull(a.pick(0))
        assertEquals(4,a.copy(targets=listOf(4)).pick(0))
        assertTrue(a.current(29999,v))
        assertFalse(a.current(30000,v))
        assertFalse(a.current(100,v.copy(pkg="other")))
        assertFalse(a.current(100,v.copy(window=8)))
        assertFalse(a.current(100,v.copy(ids=v.ids.reversed())))
    }
    @Test fun choices() {
        for(s in listOf("choose two","दूसरा बटन दबाओ","dusra wala kholo","tap the second button"))
            assertEquals(s,Step(Kind.PICK,"2"),ScreenVoice.parse(s,"chrome",true)?.single())
        assertEquals(Step(Kind.PICK,"2"),ScreenVoice.parse("Choose 2","",false)?.single())
        assertEquals(Step(Kind.OPTIONS,"find","Downloads"),TaskPlan.parse("Find button Downloads")?.single())
        assertEquals(Step(Kind.OPTIONS),TaskPlan.parse("स्क्रीन पर क्या है")?.single())
        assertEquals(Step(Kind.PICK,"0"),TaskPlan.parse("tap that one")?.single())
        assertEquals(Step(Kind.LINK,"1"),TaskPlan.parse("click on the first link","chrome")?.single())
    }
    @Test fun paths() {
        assertEquals(listOf(Step(Kind.NAMED,"Library"),Step(Kind.NAMED,"Downloads"),Step(Kind.OPTIONS)),TaskPlan.parse("Tap Library then tap Downloads then describe screen"))
        assertEquals(Kind.ERROR,TaskPlan.parse(List(7){"tap next"}.joinToString(" then "))?.single()?.kind)
        assertNull(TaskPlan.parse("note karo tap settings then tap display"))
        assertEquals("tap Library then tap Downloads",TaskPlan.parse("Send a WhatsApp message to Rahul saying tap Library then tap Downloads")?.single()?.body)
    }
    @Test fun context() {
        assertEquals("Rahul",FollowUp.from("Read the latest WhatsApp message from Rahul"))
        assertEquals("Ritika",FollowUp.from("Ritika ka last message padho"))
        assertNull(FollowUp.from("Note karo Ritika ka last message padho"))
        assertEquals("Call Rahul",FollowUp.resolve("Call him","Rahul"))
        assertEquals("Call him",FollowUp.resolve("Call him",""))
        assertEquals("Reply hello",FollowUp.resolve("isko reply karo: hello","Ritika"))
        assertEquals("Go back",FollowUp.speech("वापस जाओ"))
    }
    @Test fun previous() {
        val apps=FollowUp.Apps()
        apps.opened("Chrome")
        assertEquals("",apps.previous())
        apps.opened("YouTube")
        apps.opened("youtube")
        assertEquals("Chrome",apps.previous())
        apps.opened(apps.previous())
        assertEquals("YouTube",apps.previous())
        apps.clear()
        assertEquals("",apps.previous())
    }
}
