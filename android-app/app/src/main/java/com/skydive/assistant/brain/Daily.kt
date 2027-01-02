package com.skydive.assistant.brain

import android.content.*
import android.net.Uri
import android.provider.Settings
import android.provider.CalendarContract
import android.os.StatFs
import android.os.Environment
import android.app.KeyguardManager
import android.text.format.Formatter

/** User-originated shortcuts only. Never accept commands from an AI response. */
object Daily {
    data class Request(val type:String,val value:String="",val body:String="")
    private val shortcuts=mapOf(
        "downloads" to "downloads|my downloads|download folder|डाउनलोड",
        "files" to "files|my files|file manager|फाइल्स",
        "photos" to "gallery|photos|my photos|गैलरी",
        "video" to "videos|my videos",
        "pdf" to "pdf files|my pdfs|pdfs",
        "mail" to "email composer|new email|compose email|compose an email|write an email",
        "event" to "new event|calendar event|add an event|create event|create a calendar event",
        "calendar" to "calendar|my calendar|कैलेंडर",
        "storage" to "storage settings",
        "power" to "battery saver|battery settings|battery saver settings",
        "location" to "location settings|gps settings",
        "sound" to "sound settings|audio settings",
        "display" to "display settings|screen settings",
        "apps" to "app settings|manage apps",
        "keyboard" to "keyboard settings",
        "cast" to "cast settings|screen cast",
        "alarms" to "alarms|my alarms",
        "dial" to "dialer|dial pad|phone dialer",
        "contacts" to "contacts|my contacts",
        "network" to "internet settings|network settings",
        "waVisible" to "whatsapp this number|whatsapp the number on screen|open whatsapp chat with this number|open whatsapp and search this number|is number ki whatsapp chat|is number par whatsapp chat"
    ).flatMap { (key,strings)->strings.split('|').map { it to key } }.toMap()
    fun parse(raw:String):Request? {
        val s=raw.trim().replace(Regex("""(?i)^(?:please |can you |could you |zara )"""),"")
        val low=s.lowercase().trimEnd('.','!','?','।')
        val key=low.removePrefix("open ").removePrefix("show ").removeSuffix(" kholo").removeSuffix(" खोलो").removeSuffix(" khol do")
        shortcuts[low]?.let{return Request(it)}
        shortcuts[key]?.let{return Request(it)}
        if(low in listOf("undo volume","restore volume","volume wapas karo")) return Request("undo","volume")
        if(low in listOf("undo brightness","restore brightness","brightness wapas karo")) return Request("undo","brightness")
        if(low in listOf("how much storage is left","free space","storage kitna hai","storage kitni hai","check storage","phone storage","storage status")) return Request("space")
        if(low in listOf("charging status","is my phone charging","battery status","phone charge ho raha hai")) return Request("charge")
        if(low in listOf("daily commands","show daily commands","daily help")) return Request("guide")
        fun groups(pattern:String)=Regex(pattern,RegexOption.IGNORE_CASE).matchEntire(s)?.groupValues
        groups("""(?:copy to clipboard|clipboard mein copy karo|copy this text)[: ]+(.+)""")?.let{return Request("copy",it[1])}
        groups("""(?:compose (?:an )?(?:email|mail) to|email|mail to|draft (?:an )?email to) ([\w.+-]+@[\w.-]+\.[a-z]{2,})(?: (?:saying|that|body|message)[: ]+(.+))?""")?.let{return Request("mail",it[1],it[2])}
        if(low.startsWith("compose email to ") || low.startsWith("email ") || low.startsWith("draft email to ")) return Request("mailHelp")
        groups("""(?:find nearby|nearby|search maps for|find on maps|maps par search karo|near me) (.+)""")?.let{
            return Request("place",it[1]+if(low.startsWith("find nearby ")||low.startsWith("near"))" near me" else "")
        }
        groups("""(?:find |show )?(.+?) near me[.?]?""")?.let{
            if(!low.startsWith("note ") && !low.startsWith("type ") && !low.startsWith("ask ") &&
                it[1].lowercase() in setOf("atm","atms","hospitals","hospital","restaurants","pharmacy","petrol pump","cafes","hotels","bus stop","train station"))
                return Request("place",it[1]+" near me")
        }
        groups("""(?:open |show )?instagram (?:profile|account)(?: of)? @?([a-z0-9_.]{1,30})""")?.let{return Request("instagram",it[1])}
        groups("""(?:search play store for|play store par search karo) (.+)""")?.let{return Request("store",it[1])}
        groups("""(?:search gmail for|gmail mein search karo) (.+)""")?.let{return Request("gmail",it[1])}
        return null
    }
    fun execute(c:Context,r:Request):String {
        if(r.type=="guide") return examples.joinToString("\n"){it.second}
        if(c.getSystemService(KeyguardManager::class.java)?.isDeviceLocked!=false) return "Unlock your phone first."
        val q=r.value
        fun view(uri:String)=Intent(Intent.ACTION_VIEW,Uri.parse(uri))
        fun files(mime:String)=Intent(Intent.ACTION_VIEW).setType(mime)
        val intent=when(r.type) {
            "undo" -> return ToolExecutor.restoreLevel(c,q)
            "charge" -> {
                val bm=c.getSystemService(android.os.BatteryManager::class.java) ?: return "Battery status unavailable."
                val n=bm.getIntProperty(android.os.BatteryManager.BATTERY_PROPERTY_CAPACITY)
                return (if(n in 0..100) "$n% · " else "") + if(bm.isCharging)"Charging" else "Not charging"
            }
            "space" -> {
                val stat=StatFs(Environment.getDataDirectory().absolutePath)
                return Formatter.formatFileSize(c,stat.availableBytes)+" free of "+Formatter.formatFileSize(c,stat.totalBytes)
            }
            "copy" -> {
                val clipboard=c.getSystemService(ClipboardManager::class.java) ?: return "Clipboard unavailable."
                clipboard.setPrimaryClip(ClipData.newPlainText("Nova",q))
                return "Copied to clipboard."
            }
            "mailHelp" -> return "Type Email name@example.com saying Hello, or say Compose email."
            "mail" -> Intent(Intent.ACTION_SENDTO,Uri.parse("mailto:"+Uri.encode(q,"@"))).apply {
                if(r.body.isNotBlank()) putExtra(Intent.EXTRA_TEXT,r.body)
            }
            "gmail" -> Intent(Intent.ACTION_SEARCH).setPackage("com.google.android.gm").putExtra(android.app.SearchManager.QUERY,q)
            "downloads" -> Intent(android.app.DownloadManager.ACTION_VIEW_DOWNLOADS)
            "files","pdf" -> Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType(if(r.type=="pdf") "application/pdf" else "*/*")
            "photos" -> Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_APP_GALLERY)
            "video" -> files("vnd.android.cursor.dir/video")
            "event" -> Intent(Intent.ACTION_INSERT,CalendarContract.Events.CONTENT_URI)
            "calendar" -> Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_APP_CALENDAR)
            "alarms" -> Intent(android.provider.AlarmClock.ACTION_SHOW_ALARMS)
            "dial" -> Intent(Intent.ACTION_DIAL)
            "contacts" -> Intent(Intent.ACTION_VIEW,android.provider.ContactsContract.Contacts.CONTENT_URI)
            "place" -> view("geo:0,0?q="+Uri.encode(q))
            "instagram" -> view("https://www.instagram.com/"+Uri.encode(q)+"/")
            "store" -> view("market://search?q="+Uri.encode(q))
            "storage" -> Intent(Settings.ACTION_INTERNAL_STORAGE_SETTINGS)
            "power" -> Intent(Settings.ACTION_BATTERY_SAVER_SETTINGS)
            "location" -> Intent(Settings.ACTION_LOCATION_SOURCE_SETTINGS)
            "sound" -> Intent(Settings.ACTION_SOUND_SETTINGS)
            "display" -> Intent(Settings.ACTION_DISPLAY_SETTINGS)
            "apps" -> Intent(Settings.ACTION_MANAGE_APPLICATIONS_SETTINGS)
            "keyboard" -> Intent(Settings.ACTION_INPUT_METHOD_SETTINGS)
            "cast" -> Intent(Settings.ACTION_CAST_SETTINGS)
            "network" -> Intent(Settings.ACTION_WIRELESS_SETTINGS)
            else -> return "Command unavailable."
        }
        return try {
            c.startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
            when(r.type) {
                "mail" -> "Check the recipient and draft in your email app before sending."
                "event" -> "Complete and save the event in Calendar."
                else -> "Requested · "+r.type
            }
        } catch(_:Exception) {
            when(r.type){
                "gmail" -> "Gmail search shortcut unavailable. Open Gmail and use Search."
                "photos","video" -> {
                    val p=Intent(Intent.ACTION_VIEW,if(r.type=="photos") android.provider.MediaStore.Images.Media.EXTERNAL_CONTENT_URI else android.provider.MediaStore.Video.Media.EXTERNAL_CONTENT_URI)
                    runCatching { c.startActivity(p.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));"Requested media library." }.getOrDefault("Open your gallery app by name.")
                }
                else -> "No compatible app opened for "+r.type+". Try the app name."
            }
        }
    }
    val examples=ToolsPlan.examples.map { it to it } + listOf(
        "Daily schedule" to "Schedule daily briefing at 8 AM","Upcoming" to "Next reminder",
        "Suggestions" to "Suggest a routine","Conversation" to "What were we discussing",
        "Bookmark" to "Save conversation as revision","Recall saved chat" to "Recall chat revision",
        "Reply style" to "Set reply style to Coach",
        "Describe screen" to "Describe screen","More controls" to "More options",
        "Find a control" to "Find button Downloads","Choose a match" to "Choose 2",
        "Navigation sequence" to "Tap Library then tap Downloads",
        "Previous app" to "Previous app","WhatsApp preview" to "Read the latest WhatsApp message from Rahul",
        "Restore volume" to "Undo volume","Restore display" to "Undo brightness",
        "Today" to "Daily briefing","Space left" to "Check storage","Charging" to "Charging status",
        "WhatsApp contact" to "Open WhatsApp and open the chat of Ritika Chowdhury",
        "Visible number" to "WhatsApp this number","Call visible number" to "Call this number",
        "New tab" to "Open Chrome and open a new tab",
        "Browser steps" to "Open Chrome and search for Android then click the first link",
        "Video steps" to "Open YouTube and search for Hindi songs then play the second video",
        "Music" to "Play my favourite song on MetroList","Sleep timer" to "Stop music in 20 minutes",
        "Screen controls" to "What can I tap here","Screen action" to "Tap the second button",
        "Personal reminders" to "Show reminders","My shortcuts" to "Show routines","Nicknames" to "Show nicknames",
        "Email draft" to "Compose email","Search mail" to "Search Gmail for tickets","New event" to "Create a calendar event",
        "Nearby places" to "Find nearby cafes","Copy text" to "Copy to clipboard Buy milk",
        "Social profile" to "Open Instagram profile instagram","Play Store" to "Search Play Store for Firefox",
        "Files" to "Open files","PDF picker" to "Open PDFs","Downloads" to "Open downloads","Photos" to "Gallery kholo",
        "Device" to "Open keyboard settings","Power" to "Open battery saver","Sound" to "Open sound settings",
        "Alarm list" to "Show alarms","Hands-free" to "Go to standby","Stop listening" to "Go to rest mode")
}
