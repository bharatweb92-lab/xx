package com.skydive.assistant

import com.skydive.assistant.brain.CommandRouter
import com.skydive.assistant.brain.WakeWords
import com.skydive.assistant.brain.NovaPlan
import com.skydive.assistant.brain.LiteCommands
import org.junit.Test
import org.junit.Assert.*

class AssistantTest {
    @Test fun nova() {
        for (n in listOf("Hey Nova","Hello Nova","Sun Nova","Listen Nova","नोवा","N-O-V-A"))
            assertEquals(true to "WhatsApp kholo", WakeWords.splitWake("$n, WhatsApp kholo","Nova"))
        assertFalse(WakeWords.containsWakeWord("the nova star is bright","Nova"))
        assertFalse(WakeWords.containsWakeWord("Novak","Nova"))
    }
    @Test fun completeSpeech() {
        for (cmd in listOf("Open WhatsApp and open the chat of Ritika Chowdhury",
           "WhatsApp kholo aur Ritika Chowdhury ki chat kholo",
           "Open WhatsApp and chat, open the chat of Ritika Chowdhury",
           "Open WhatsApp open the chat of Ritika Chowdhury",
           "Ritika Chowdhury ki chat kholo")) {
            assertEquals(cmd, CommandRouter.Parsed(CommandRouter.Action.WHATSAPP,"Ritika Chowdhury"),NovaPlan.plan(cmd).single())
        }
        for(cmd in listOf("open Chrome and open new tab","Chrome kholo aur new tab kholo",
            "Chrome mein ek naya tab kholo","open a new tab"))
            assertEquals(cmd,CommandRouter.Action.CHROME_TAB,NovaPlan.plan(cmd).single().action)
        assertEquals("Jamshedpur weather",NovaPlan.plan("Chrome mein ek naya tab kholo aur Google par Jamshedpur weather search karo").single().arg)
        assertEquals("guitar lessons",NovaPlan.plan("Open YouTube and search for guitar lessons").single().arg)
        assertEquals("Ritika",NovaPlan.plan("Tell her I am coming","whatsapp","Ritika").single().arg)
        assertEquals(3,NovaPlan.plan("Turn on the torch, set brightness to 80% and set volume to 40%").size)
        assertEquals("Buy milk and bread",NovaPlan.plan("Note karo: Buy milk and bread").single().arg)
    }
    @Test fun separateDraftFromBrowser() {
        val pair = NovaPlan.chatThenBrowser("WhatsApp kholo, Ritika Chowdhury ki chat kholo aur usko message likho ki main 10 minute late aaunga. Uske baad Chrome mein ek naya tab kholo aur Google par Jamshedpur weather search karo")!!
        assertEquals("main 10 minute late aaunga",pair.first.arg2)
        assertEquals("Jamshedpur weather",pair.second.arg)
        assertNull(NovaPlan.chatThenBrowser("Note karo: WhatsApp kholo then open Chrome"))
    }
    @Test fun novaVoiceControls() {
        for(cmd in listOf("Nova, open WhatsApp","Hey Nova open what's app","Nova open WhatsApp.")) {
            val command=WakeWords.splitWake(cmd,"Nova")
            assertTrue(command.first)
            assertEquals(CommandRouter.Parsed(CommandRouter.Action.OPEN_APP,"whatsapp"),NovaPlan.plan(command.second).single())
        }
        for(cmd in listOf("Nova off yourself", "Nova go to rest mode", "Nova band ho jao"))
            assertEquals("off",NovaPlan.power(WakeWords.splitWake(cmd,"Nova").second))
        assertEquals("standby",NovaPlan.power("go to standby"))
        assertEquals("",NovaPlan.power("note karo go to rest mode"))
        for(cmd in listOf("click on the first link","open first result","pehle link par click karo"))
            assertEquals(CommandRouter.Parsed(CommandRouter.Action.TAP_TEXT,"@visible-link","1"),NovaPlan.plan(cmd,"chrome").single())
        assertEquals("2",NovaPlan.plan("tap second result").single().arg2)
        assertEquals("Settings",NovaPlan.plan("click on Settings").single().arg)
    }
    @Test fun liteCommands() {
        fun p(s:String)=NovaPlan.plan(s).single()
        assertEquals("9876543210",p("Call on this number nine eight seven six five four three two one zero").arg)
        assertEquals("@visible-phone",p("Call on this number").arg)
        assertEquals("Ritika",p("Open WhatsApp and search Ritika").arg)
        assertEquals("9876543210",p("Open WhatsApp and search this number 98765 43210 and open the chat").arg)
        assertEquals("I am coming",NovaPlan.plan("Tell her I am coming","whatsapp","Ritika").single().arg2)
        assertEquals("Tum Hi Ho",p("Play Tum Hi Ho on MetroList").arg)
        assertEquals("Tum Hi Ho",p("MetroList par Tum Hi Ho bajao").arg)
        assertEquals("next",p("next song").arg)
        assertEquals(CommandRouter.Action.PLAY_MEDIA,p("Open YouTube and search for guitar lessons").action)
        assertTrue(LiteCommands.confirm("Confirm"))
        assertFalse(LiteCommands.confirm("do not confirm"))
        assertFalse(LiteCommands.confirm("yes"))
    }
    @Test fun routines() {
        val saved=LiteCommands.routine("Learn routine study means brightness 45% then volume 20%")!!
        assertEquals("study",saved.first)
        assertEquals(2,LiteCommands.routinePlan(saved.second)!!.size)
        assertNull(LiteCommands.routinePlan("call Rahul"))
        assertNull(LiteCommands.routinePlan("open whatsapp then call Rahul"))
    }
    @Test fun localCommands() {
        val cases = """
tumhara naam kya hai?|ASSISTANT_NAME
तुम्हारा नाम क्या है|ASSISTANT_NAME
what's your name?|ASSISTANT_NAME
time kya hai|TIME
Battery kitni hai?|BATTERY
बैटरी कितनी है|BATTERY
Torch on karo|FLASHLIGHT|on
Flashlight jalao|FLASHLIGHT|on
टॉर्च बंद करो|FLASHLIGHT|off
Open YouTube|OPEN_APP
Open Play Store|OPEN_APP
WhatsApp kholo|OPEN_APP
Camera kholo|CAMERA
Instagram kholo|OPEN_APP
Wi-Fi band karo|WIFI_OFF
Bluetooth on|BLUETOOTH_ON
brightness 40% karo|BRIGHTNESS_SET|40
Volume badhao|VOLUME_UP
Mummy ko call karo|CALL
Rahul ko WhatsApp par message karo: kal milte hain|WHATSAPP|Rahul
7 baje alarm lagao|ALARM|7:0
shaam 7 baje alarm lagao|ALARM|19:0
5 minute ka timer lagao|TIMER|300
पाँच मिनट का टाइमर लगाओ|TIMER|300
Note karo: 7 baje alarm lagao|NOTE_SAVE|7 baje alarm lagao
Mere notes batao|NOTE_SHOW
Screenshot lo|SCREENSHOT
Home jao|HOME
Wapas jao|BACK
Recent apps kholo|RECENTS
Meri notifications padho|READ_NOTIFICATIONS
Notifications clear karo|CLEAR_NOTIFICATIONS
Google karo IPL score|WEB_SEARCH
Patna station par navigate karo|MAPS|Patna station
Arijit Singh ke gaane bajao|PLAY_MEDIA
Settings par tap karo|TAP_TEXT|Settings
type karo Hello AVI|TYPE_TEXT|Hello AVI
scroll up|SCROLL
tum kya-kya kar sakte ho?|HELP
ek joke sunao|UNKNOWN
show me a joke|UNKNOWN
Rahul ka last message padho|LAST_CHAT|Rahul
isko reply karo: Kal milte hain|DRAFT_REPLY|Kal milte hain
volume down|VOLUME_DOWN
set volume to 35 percent|VOLUME_SET|35
go to Instagram|OPEN_APP|instagram
play store kholo|OPEN_APP|play store
वाईफाई|WIFI_ON
यूट्यूब खोलो|OPEN_APP|youtube
आज की तारीख|DATE
time|TIME
volume up|VOLUME_UP
open notifications|OPEN_NOTIFICATIONS
open camera|CAMERA
Do Not Disturb off|DND_OFF
screen lock karo|LOCK_SCREEN
scroll down|SCROLL
Battery level|BATTERY
show my notes|NOTE_SHOW
open settings|OPEN_SETTINGS
phone silent karo|RINGER_MODE
mobile data|MOBILE_DATA_SETTINGS
hotspot kholo|HOTSPOT_SETTINGS
flight mode|AIRPLANE_SETTINGS
7:30 pm alarm|ALARM|19:30
wifi settings|WIFI_SETTINGS
Bluetooth settings|BLUETOOTH_SETTINGS
Remind me at 7:30 pm to call Sagar|ALARM|19:30
ब्लूटूथ बंद करो|BLUETOOTH_OFF
Settings kholo|OPEN_SETTINGS
""".trim().lines()
        for (line in cases) {
            val c = line.split('|')
            val result = CommandRouter.match(c[0])
            assertEquals(c[0], c[1], result.action.name)
            if (c.size > 2) assertEquals(c[0], c[2], result.arg)
        }
    }
    @Test fun wakeVariants() {
        for (word in listOf("Avi","Hey Avi","Sun Avi","A-V-I","A‑V‑I","Hello Avy","Listen Avi","हे अवि","A V I")) {
            assertEquals(word, true to "Torch on", WakeWords.splitWake("$word, Torch on", "Avi"))
        }
        for (phrase in listOf("Ravi","Avinash","I was with Avi yesterday","navigation")) {
            assertFalse(phrase, WakeWords.containsWakeWord(phrase, "Avi"))
        }
    }
    @Test fun preservePayload() {
        assertEquals("Kal Milte Hain!", CommandRouter.match("Rahul ko WhatsApp par message karo: Kal Milte Hain!").arg2)
        assertEquals("Reminder · call Sagar", CommandRouter.match("Remind me at 7:30 pm to call Sagar").arg2)
        assertEquals("take the bus", CommandRouter.match("Note karo: take the bus").arg)
    }
}
