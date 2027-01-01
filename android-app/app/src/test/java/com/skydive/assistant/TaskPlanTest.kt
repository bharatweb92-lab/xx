package com.skydive.assistant

import com.skydive.assistant.brain.TaskPlan
import com.skydive.assistant.brain.TaskPlan.Kind
import com.skydive.assistant.brain.TaskPlan.Step
import org.junit.Assert.*
import org.junit.Test

class TaskPlanTest {
    @Test fun suggestionsOnly() {
        assertTrue(TaskPlan.nearName("Ritika","Rithika"))
        assertTrue(TaskPlan.nearName("Ritika","Ritika"))
        assertFalse(TaskPlan.nearName("Ritika","Rishika"))
        assertFalse(TaskPlan.nearName("Raj","Ram"))
    }
    @Test fun noPunctuation() {
        assertEquals(listOf(Step(Kind.CHROME,"BharatWeb"),Step(Kind.LINK,"1"),Step(Kind.FIND,"contact")),
            TaskPlan.parse("Open Chrome search for BharatWeb click the first link scroll to the contact section"))
        assertEquals("whatsapp",com.skydive.assistant.brain.NovaPlan.plan("WhatsApp chala de").single().arg)
    }
    @Test fun flagship() {
        val steps=TaskPlan.parse("Nova, open WhatsApp, search Ritika Chowdhury, prepare a message saying I'll reach in 15 minutes, then open MetroList, play my favourite song and set the volume to 60%.".substringAfter(", "))
        assertEquals(listOf(Step(Kind.CHAT,"Ritika Chowdhury","I'll reach in 15 minutes"), Step(Kind.PLAY,"my favourite song"),Step(Kind.VOLUME,"60")),steps)
    }
    @Test fun mixedLanguages(){
        assertEquals(listOf(Step(Kind.CHAT,"Ritika","main late hoon"),Step(Kind.PLAY,"Tum Hi Ho"),Step(Kind.VOLUME,"40")),
            TaskPlan.parse("WhatsApp kholo aur Ritika ki chat kholo aur usko message likho ki main late hoon phir MetroList par Tum Hi Ho bajao aur volume 40% karo"))
    }
    @Test fun preserveWords(){
        assertEquals("buy milk and bread then go home",TaskPlan.parse("Send a WhatsApp message to Rahul saying buy milk and bread then go home")!!.single().body)
        assertNull(TaskPlan.parse("note karo: play Tum Hi Ho on MetroList then set volume to 80%"))
        assertNull(TaskPlan.parse("type karo open WhatsApp and search Ritika"))
    }
    @Test fun browser(){
        assertEquals(listOf(Step(Kind.CHROME,"BharatWeb"),Step(Kind.LINK,"1"),Step(Kind.FIND,"contact"),Step(Kind.PHONE)),
            TaskPlan.parse("Open Chrome, search for BharatWeb, click the first website and scroll down to the contact section and show me the phone number"))
        assertEquals(listOf(Step(Kind.YOUTUBE,"Hindi songs"),Step(Kind.VIDEO,"2")),TaskPlan.parse("Open YouTube and search for Hindi songs then play the second video"))
    }
    @Test fun revisions(){
        assertEquals("See you Sunday",TaskPlan.edit("See you tomorrow","Change tomorrow to Sunday"))
        assertNull(TaskPlan.edit("go go","change go to run"))
        assertNull(TaskPlan.edit("yes","change no to maybe"))
        assertEquals("I'll be there",TaskPlan.edit("yes","Change message to I'll be there"))
    }
    @Test fun followups(){
        assertEquals(Step(Kind.CHAT,"Ritika","I'm coming"),TaskPlan.parse("Tell her I'm coming","whatsapp","Ritika")!!.single())
        assertEquals(Step(Kind.VIDEO,"2"),TaskPlan.parse("play the second one","youtube")!!.single())
        assertEquals(Step(Kind.LINK,"1"),TaskPlan.parse("click on the first link","chrome")!!.single())
        assertEquals(Step(Kind.BUTTON,"3"),TaskPlan.parse("tap the third button")!!.single())
    }
    @Test fun player(){
        assertEquals(listOf(Step(Kind.PLAY,"Tum Hi Ho"),Step(Kind.VOLUME,"70")),TaskPlan.parse("Play Tum Hi Ho on MetroList then set volume to 70 percent"))
        assertEquals(Kind.ERROR,TaskPlan.parse("Play Tum Hi Ho on MetroList then set volume to 170 percent")!!.single().kind)
        assertEquals(Kind.MEDIA,TaskPlan.parse("rewind 15 seconds")!!.single().kind)
        assertNull(TaskPlan.parse("open metrolist"))
    }
}
