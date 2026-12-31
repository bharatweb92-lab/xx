package com.skydive.assistant

import com.skydive.assistant.brain.CommandRouter
import com.skydive.assistant.brain.WakeWords
import org.junit.Test
import org.junit.Assert.*

class AssistantTest {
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
