package com.skydive.assistant.brain

import android.Manifest
import android.app.NotificationManager
import android.bluetooth.BluetoothAdapter
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.hardware.camera2.CameraCharacteristics
import android.hardware.camera2.CameraManager
import android.media.AudioManager
import android.net.Uri
import android.os.BatteryManager
import android.os.Build
import android.os.Environment
import android.provider.AlarmClock
import android.provider.ContactsContract
import android.provider.MediaStore
import android.provider.Settings
import android.telephony.SmsManager
import android.widget.Toast
import androidx.core.content.ContextCompat
import com.skydive.assistant.accessibility.MyAccessibilityService
import com.skydive.assistant.data.SettingsStore
import com.skydive.assistant.notifications.NotificationCache
import com.skydive.assistant.notifications.NotificationsListener
import com.skydive.assistant.state.AssistantBus
import java.io.File
import java.io.FileOutputStream
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/**
 * Actually *does* the phone actions. Every function returns the exact text
 * that Skydive "writes on screen" as its reply. This class never speaks —
 * replies are text-only by design.
 *
 * Most actions run on the calling (main) thread since they are fast Intent /
 * system-service calls. Screenshot is the exception: it completes async and
 * writes its reply straight into [AssistantBus].
 */
object ToolExecutor {

    @Volatile
    private var torchOn = false

    private var lastChat: Pair<String, Long>? = null
    fun clearChat() { lastChat = null }
    fun previewTarget()=lastChat?.first

    fun execute(context: Context, parsed: CommandRouter.Parsed, utterance: String = ""): String {
        val settings = SettingsStore.load(context)
        val name = settings.assistantName
        val hindi = utterance.any { it in 'ऀ'..'ॿ' }
        val english = !hindi && Regex("""(?i)\b(what|your|tell|is|how|current|today|level|who|please|show|check)\b""").containsMatchIn(utterance)
        fun local(en: String, hi: String, mix: String) = if (hindi) hi else if (english) en else mix
        val app = context.applicationContext
        return try {
            when (parsed.action) {
                CommandRouter.Action.ASSISTANT_NAME ->
                    local("My name is $name.", "मेरा नाम $name है।", "Mera naam $name hai.")

                CommandRouter.Action.WHO_ARE_YOU ->
                    "Main $name hoon — tumhara personal assistant. Main tumhari awaaz sunta hoon, phone ke kaam karta hoon, aur jawab screen par text me likhta hoon. Kuch poochna hai?"

                CommandRouter.Action.HOW_ARE_YOU ->
                    "Main bilkul badhiya hoon! Tum kaise ho? Koi kaam hai to bolo — jaise \"Hey $name, torch on karo\"."

                CommandRouter.Action.TIME -> {
                    val fmt = SimpleDateFormat("h:mm a", settingsLocale(settings.languageTag))
                    val clock = fmt.format(Date())
                    local("It’s $clock.", "अभी $clock बजे हैं।", "Abhi $clock hai.")
                }

                CommandRouter.Action.DATE -> {
                    val fmt = SimpleDateFormat(
                        "EEEE, d MMMM yyyy", settingsLocale(settings.languageTag)
                    )
                    val day = fmt.format(Date())
                    local("Today is $day.", "आज $day है।", "Aaj $day hai.")
                }

                CommandRouter.Action.BATTERY -> {
                    val level = (app.getSystemService(Context.BATTERY_SERVICE) as BatteryManager)
                        .getIntProperty(BatteryManager.BATTERY_PROPERTY_CAPACITY)
                    local("Battery is at $level%.", "बैटरी $level% है।", batteryText(app))
                }

                CommandRouter.Action.CLARIFY -> "Please repeat one complete action at a time."
                CommandRouter.Action.CHROME_TAB -> {
                    val url = if(parsed.arg.isBlank()) "https://www.google.com/" else "https://www.google.com/search?q=" + Uri.encode(parsed.arg)
                    val intent = Intent(Intent.ACTION_VIEW, Uri.parse(url)).setPackage("com.android.chrome")
                        .putExtra(android.provider.Browser.EXTRA_CREATE_NEW_TAB, true).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                    try { app.startActivity(intent); "Requested a new Chrome tab" + if(parsed.arg.isBlank()) "." else " for " + parsed.arg }
                    catch (_: Exception) { "Chrome could not open a tab. Check that Chrome is installed and enabled." }
                }
                CommandRouter.Action.OPEN_APP -> openApp(app, parsed.arg)

                CommandRouter.Action.FLASHLIGHT -> setTorch(app, parsed.arg)

                CommandRouter.Action.WIFI_ON -> setWifi(app, true)
                CommandRouter.Action.WIFI_OFF -> setWifi(app, false)

                CommandRouter.Action.BLUETOOTH_ON -> setBluetooth(app, true)
                CommandRouter.Action.BLUETOOTH_OFF -> setBluetooth(app, false)

                CommandRouter.Action.VOLUME_UP -> adjustVolume(app, AudioManager.ADJUST_RAISE, "Volume badha diya 🔊")
                CommandRouter.Action.VOLUME_DOWN -> adjustVolume(app, AudioManager.ADJUST_LOWER, "Volume kam kar diya 🔊")
                CommandRouter.Action.VOLUME_MUTE -> {
                    setVolumePercent(app,0)
                    "Volume mute kar diya 🔇"
                }
                CommandRouter.Action.VOLUME_MAX -> setVolumePercent(app, 100)
                CommandRouter.Action.VOLUME_MIN -> setVolumePercent(app, 0)
                CommandRouter.Action.VOLUME_SET ->
                    setVolumePercent(app, parsed.arg.toIntOrNull() ?: 50)

                CommandRouter.Action.BRIGHTNESS_UP -> adjustBrightness(app, 20)
                CommandRouter.Action.BRIGHTNESS_DOWN -> adjustBrightness(app, -20)
                CommandRouter.Action.BRIGHTNESS_SET ->
                    setBrightnessPercent(app, parsed.arg.toIntOrNull() ?: 50)

                CommandRouter.Action.RINGER_MODE -> setRingerMode(app, parsed.arg)
                CommandRouter.Action.DND_ON -> setDnd(app, true)
                CommandRouter.Action.DND_OFF -> setDnd(app, false)

                CommandRouter.Action.CALL -> callContact(app, parsed.arg)
                CommandRouter.Action.SMS -> sendSms(app, parsed.arg, parsed.arg2)
                CommandRouter.Action.LAST_CHAT -> {
                    clearChat()
                    val locked = app.getSystemService(android.app.KeyguardManager::class.java)?.isDeviceLocked != false
                    val entry = com.skydive.assistant.notifications.NotificationCache.recent()
                        .filter { it.packageName == VoiceExtras.whatsapp(app) && it.title.trim().equals(parsed.arg, true) }
                        .maxByOrNull { it.atMillis }
                    when {
                        locked -> "Unlock your phone to view messages."
                        com.skydive.assistant.notifications.NotificationsListener.instance == null -> "Enable notification access in Permissions."
                        entry == null -> "No recent WhatsApp preview for ${parsed.arg}."
                        else -> {
                            lastChat = entry.title to android.os.SystemClock.elapsedRealtime()
                            "${entry.title} · WhatsApp preview\n${entry.text}\nSay ‘isko reply karo’ and your message within 60 seconds."
                        }
                    }
                }
                CommandRouter.Action.DRAFT_REPLY -> {
                    val target = lastChat
                    clearChat()
                    if (target == null || android.os.SystemClock.elapsedRealtime() - target.second > 60000)
                        "First ask for a contact’s last message."
                    else if (app.getSystemService(android.app.KeyguardManager::class.java)?.isDeviceLocked != false)
                        "Unlock your phone before replying."
                    else sendWhatsApp(app, target.first, parsed.arg, settings.defaultCountryCode)
                }
                CommandRouter.Action.WHATSAPP -> sendWhatsApp(app, parsed.arg, parsed.arg2, settings.defaultCountryCode)

                CommandRouter.Action.ALARM -> setAlarm(app, parsed.arg, parsed.arg2)
                CommandRouter.Action.TIMER -> setTimer(app, parsed.arg, parsed.arg2)

                CommandRouter.Action.NOTE_SAVE -> {
                    if (parsed.arg.isBlank()) "Kya note karu? Bolo: \"note karo <text>\""
                    else {
                        SettingsStore.addNote(app, parsed.arg)
                        "Note save kar liya 📝 \"${parsed.arg}\""
                    }
                }
                CommandRouter.Action.NOTE_SHOW -> SettingsStore.notesText(app)

                CommandRouter.Action.SCREENSHOT -> takeScreenshot(app)
                CommandRouter.Action.CAMERA -> openCamera(app)

                CommandRouter.Action.METRO -> Metro.search(app,parsed.arg,parsed.arg2=="play")
                CommandRouter.Action.MEDIA_KEY -> Metro.control(app,parsed.arg)
                CommandRouter.Action.PLAY_MEDIA -> playMedia(app, parsed.arg)
                CommandRouter.Action.WEB_SEARCH -> webSearch(app, parsed.arg)
                CommandRouter.Action.OPEN_URL -> openUrl(app, parsed.arg)
                CommandRouter.Action.MAPS -> openMaps(app, parsed.arg)

                CommandRouter.Action.HOME -> accessibility(app, "Home screen par le gaya 🏠") {
                    it.performGlobal(com.skydive.assistant.accessibility.MyAccessibilityService.GLOBAL_HOME)
                }
                CommandRouter.Action.BACK -> accessibility(app, "Wapas gaya ⬅️") {
                    it.performGlobal(com.skydive.assistant.accessibility.MyAccessibilityService.GLOBAL_BACK)
                }
                CommandRouter.Action.RECENTS -> accessibility(app, "Recent apps khol diye 📱") {
                    it.performGlobal(com.skydive.assistant.accessibility.MyAccessibilityService.GLOBAL_RECENTS)
                }
                CommandRouter.Action.OPEN_NOTIFICATIONS -> accessibility(app, "Notifications khol raha hoon 🔔") {
                    it.performGlobal(com.skydive.assistant.accessibility.MyAccessibilityService.GLOBAL_NOTIFICATIONS)
                }
                CommandRouter.Action.LOCK_SCREEN -> accessibility(app, "Screen lock kar di 🔒 (sone ja rahe ho? 😴)") {
                    it.performGlobal(com.skydive.assistant.accessibility.MyAccessibilityService.GLOBAL_LOCK_SCREEN)
                }

                CommandRouter.Action.READ_NOTIFICATIONS ->
                    if (app.getSystemService(android.app.KeyguardManager::class.java)?.isDeviceLocked != false)
                        "Unlock your phone to view notifications."
                    else if (NotificationsListener.instance == null) "Enable notification access in Permissions."
                    else NotificationCache.recentText()
                CommandRouter.Action.CLEAR_NOTIFICATIONS -> {
                    val listener = NotificationsListener.instance
                    if (listener == null) {
                        "Notification access on nahi hai. App kholo → Notification access Allow karo."
                    } else {
                        listener.clearAllPublic()
                        "Saari notifications clear kar di 🧹"
                    }
                }

                CommandRouter.Action.TAP_TEXT -> {
                    val svc = MyAccessibilityService.instance
                    if (svc == null) accessibilityOffHint()
                    else if (parsed.arg == "@visible-link") svc.openVisibleLink(parsed.arg2.toIntOrNull() ?: 1)
                    else if (svc.clickByText(parsed.arg)) "\"${parsed.arg}\" par tap kar diya 👆"
                    else "Screen par \"${parsed.arg}\" nahi mila. Ho sakta hai woh abhi dikh nahi raha ho."
                }
                CommandRouter.Action.TYPE_TEXT -> {
                    val svc = MyAccessibilityService.instance
                    if (svc == null) accessibilityOffHint()
                    else if (svc.typeText(parsed.arg)) "Type kar diya: \"${parsed.arg}\" ⌨️"
                    else "Koi text field focused nahi hai. Pehle kisi box par tap karo, phir bolo \"type karo <text>\"."
                }
                CommandRouter.Action.SCROLL -> {
                    val svc = MyAccessibilityService.instance
                    if (svc == null) accessibilityOffHint()
                    else if (svc.scroll(parsed.arg == "down")) {
                        if (parsed.arg == "up") "Upar scroll kiya ⬆️" else "Neeche scroll kiya ⬇️"
                    } else "Is screen par scroll nahi ho raha."
                }

                CommandRouter.Action.AIRPLANE_SETTINGS ->
                    openSettings(app, Intent(Settings.ACTION_AIRPLANE_MODE_SETTINGS), "Airplane mode settings khol raha hoon ✈️ Wahan se on/off kar sakte ho (Android apps ko direct toggle allow nahi karta).")
                CommandRouter.Action.HOTSPOT_SETTINGS ->
                    openSettings(
                        app,
                        Intent("android.settings.TETHERING_SETTINGS"),
                        "Hotspot settings khol raha hoon 📶"
                    )
                CommandRouter.Action.MOBILE_DATA_SETTINGS ->
                    openSettings(
                        app,
                        Intent("android.settings.WIRELESS_SETTINGS"),
                        "Mobile data ke liye wireless settings khol raha hoon 📶"
                    )
                CommandRouter.Action.WIFI_SETTINGS ->
                    openSettings(app, Intent("android.settings.WIFI_SETTINGS"), "Wi-Fi settings khol raha hoon 📶")
                CommandRouter.Action.BLUETOOTH_SETTINGS ->
                    openSettings(app, Intent("android.settings.BLUETOOTH_SETTINGS"), "Bluetooth settings khol raha hoon 📶")
                CommandRouter.Action.OPEN_SETTINGS ->
                    openSettings(app, Intent(Settings.ACTION_SETTINGS), "Phone settings khol raha hoon ⚙️")

                CommandRouter.Action.HELP -> helpText(name)

                CommandRouter.Action.GREETING ->
                    "Hello! 👋 Main $name hoon. Bolo, kya kaam hai? Jaise: \"Hey $name, WhatsApp kholo\"."

                CommandRouter.Action.THANKS ->
                    "Koi baat nahi! 😊 Aur kuch kaam hai to bolo."

                CommandRouter.Action.SLEEP ->
                    "Theek hai, main chup ho gaya 😴 \"Hey $name\" bolke kabhi bhi utha sakte ho."

                CommandRouter.Action.UNKNOWN ->
                    "Ye main abhi samajh nahi paya. \"Help\" bolke pooch sakte ho kya-kya kar sakta hoon."
            }
        } catch (e: Exception) {
            "Ek error aaya: ${e.message ?: e.javaClass.simpleName}. Dobara try karo ya Help bolke dekho."
        }
    }

    // ---- Identity / device info ------------------------------------------------

    private fun settingsLocale(tag: String): Locale = when {
        tag.startsWith("hi") -> Locale("hi", "IN")
        tag.contains("US") -> Locale.US
        else -> Locale("en", "IN")
    }

    private fun batteryText(context: Context): String {
        val bm = context.getSystemService(Context.BATTERY_SERVICE) as BatteryManager
        val level = bm.getIntProperty(BatteryManager.BATTERY_PROPERTY_CAPACITY)
        val charging = bm.isCharging
        val status = when {
            charging && level >= 100 -> " (full charge hai 🔋)"
            charging -> " (charging par hai 🔌)"
            level <= 15 -> " (battery kam hai, charge lagana mat bhoolna ⚠️)"
            else -> ""
        }
        return "Battery ${level}% hai${status}."
    }

    // ---- Apps -------------------------------------------------------------------

    private data class LaunchableApp(val label: String, val packageName: String)

    // Cached installed-apps list. Querying PackageManager on EVERY "open X"
    // command could take several hundred ms on phones with many apps and
    // made launching feel laggy — we now warm this cache in the background
    // at service start and reuse it (refreshed at most every 10 minutes).
    @Volatile
    private var cachedApps: List<LaunchableApp>? = null

    @Volatile
    private var cachedAppsAtMs: Long = 0
    fun releaseCache(){cachedApps=null;cachedAppsAtMs=0}

    private const val APP_CACHE_TTL_MS = 10 * 60 * 1000L

    /**
     * Immediate package shortcuts for the apps the owner opens most.
     * getLaunchIntentForPackage() + startActivity is near-instant, so these
     * never wait for the full app-list query. Values are standard Android
     * package names; if one isn't installed we fall through to fuzzy search.
     */
    private val knownPackages: Map<String, Pair<String, String>> = mapOf(
        // spoken name -> (display label, package)
        "youtube" to ("YouTube" to "com.google.android.youtube"),
        "play store" to ("Play Store" to "com.android.vending"),
        "metrolist" to ("MetroList" to "com.metrolist.music"),
        "whatsapp" to ("WhatsApp" to "com.whatsapp"),
        "whats app" to ("WhatsApp" to "com.whatsapp"),
        "instagram" to ("Instagram" to "com.instagram.android"),
        "facebook" to ("Facebook" to "com.facebook.katana"),
        "telegram" to ("Telegram" to "org.telegram.messenger"),
        "spotify" to ("Spotify" to "com.spotify.music"),
        "chrome" to ("Chrome" to "com.android.chrome"),
        "gmail" to ("Gmail" to "com.google.android.gm"),
        "maps" to ("Maps" to "com.google.android.apps.maps"),
        "google maps" to ("Maps" to "com.google.android.apps.maps"),
        "camera" to ("Camera" to "com.android.camera2"),
        "settings" to ("Settings" to "com.android.settings"),
        "phone" to ("Phone" to "com.google.android.dialer"),
        "dialer" to ("Phone" to "com.google.android.dialer"),
        "messages" to ("Messages" to "com.google.android.apps.messaging"),
        "calculator" to ("Calculator" to "com.google.android.calculator"),
        "clock" to ("Clock" to "com.google.android.deskclock"),
        "files" to ("Files" to "com.google.android.documentsui"),
        "photos" to ("Photos" to "com.google.android.apps.photos"),
        "gallery" to ("Gallery" to "com.google.android.apps.photos"),
        "snapchat" to ("Snapchat" to "com.snapchat.android"),
        "twitter" to ("X" to "com.twitter.android"),
        "x" to ("X" to "com.twitter.android"),
        "linkedin" to ("LinkedIn" to "com.linkedin.android"),
        "netflix" to ("Netflix" to "com.netflix.mediaclient"),
        "amazon" to ("Amazon" to "com.amazon.mShop.android.shopping"),
        "flipkart" to ("Flipkart" to "com.flipkart.android"),
        "swiggy" to ("Swiggy" to "in.swiggy.android"),
        "zomato" to ("Zomato" to "com.application.zomato"),
        "paytm" to ("Paytm" to "net.one97.paytm"),
        "phonepe" to ("PhonePe" to "com.phonepe.app"),
        "gpay" to ("Google Pay" to "com.google.android.apps.nbu.paisa.user"),
        "google pay" to ("Google Pay" to "com.google.android.apps.nbu.paisa.user"),
        "truecaller" to ("Truecaller" to "com.truecaller"),
        "vlc" to ("VLC" to "org.videolan.vlc"),
        "discord" to ("Discord" to "com.discord"),
        "chatgpt" to ("ChatGPT" to "com.openai.chatgpt"),
        "gemini" to ("Gemini" to "com.google.android.apps.bard"),
        "hotstar" to ("Disney+ Hotstar" to "in.startv.hotstar"),
        "jiocinema" to ("JioCinema" to "com.jio.media.www")
    )

    /** Pre-load the launchable-apps list off the main thread (service start). */
    fun warmAppCache(context: Context) {
        val now = System.currentTimeMillis()
        if (cachedApps != null && now - cachedAppsAtMs < APP_CACHE_TTL_MS) return
        Thread {
            try {
                cachedApps = queryLaunchableApps(context)
                cachedAppsAtMs = System.currentTimeMillis()
            } catch (_: Exception) {
            }
        }.start()
    }

    private fun launchableApps(context: Context): List<LaunchableApp> {
        val cached = cachedApps
        val now = System.currentTimeMillis()
        if (cached != null && now - cachedAppsAtMs < APP_CACHE_TTL_MS) return cached
        val queried = queryLaunchableApps(context)
        cachedApps = queried
        cachedAppsAtMs = now
        return queried
    }

    private fun queryLaunchableApps(context: Context): List<LaunchableApp> {
        val intent = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER)
        val resolved = try {
            context.packageManager.queryIntentActivities(intent, PackageManager.MATCH_ALL)
        } catch (_: Exception) {
            emptyList()
        }
        return resolved.mapNotNull { ri ->
            val pkg = ri.activityInfo?.packageName ?: return@mapNotNull null
            val label = ri.loadLabel(context.packageManager).toString()
            LaunchableApp(label, pkg)
        }.distinctBy { it.packageName }
    }

    private fun tryLaunchPackage(context: Context, packageName: String, displayLabel: String): Boolean {
        val launchIntent = context.packageManager.getLaunchIntentForPackage(packageName)
            ?: return false
        launchIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        return try {
            context.startActivity(launchIntent)
            true
        } catch (_: Exception) {
            false
        }
    }

    fun openApp(context: Context, rawName: String): String {
        val name = rawName.trim()
        if (name.isBlank()) return "Kaunsi app kholu? Naam bolo, jaise \"WhatsApp kholo\"."
        val q = name.lowercase()

        // Fast path: well-known packages launch instantly without any list scan.
        val known = if(q in setOf("whatsapp","whats app")) "WhatsApp" to VoiceExtras.whatsapp(context) else knownPackages[q]
        if (known != null && tryLaunchPackage(context, known.second, known.first)) {
            return "${known.first} khol diya 📱"
        }

        val apps = launchableApps(context)
        val match = apps.firstOrNull { it.label.equals(name, ignoreCase = true) }
            ?: apps.firstOrNull { it.packageName.equals(name, ignoreCase = true) }
            ?: apps.firstOrNull { it.label.lowercase() == q }
            ?: apps.firstOrNull { it.label.lowercase().contains(q) }
            ?: apps.firstOrNull { it.label.length >= 3 && q.contains(it.label.lowercase()) }
            ?: apps.firstOrNull { it.packageName.lowercase().contains(q.replace(" ", "")) }
        if (match == null) {
            val suggestions = apps
                .filter { it.label.lowercase().startsWith(q.take(2)) }
                .take(3)
                .joinToString(", ") { it.label }
            val hint = if (suggestions.isNotBlank()) " Shayad tum ye bolna chahte the: $suggestions." else ""
            return "\"$name\" naam ki app nahi mili. Naam thoda sahi bolke dekho.$hint"
        }
        val launchIntent = context.packageManager.getLaunchIntentForPackage(match.packageName)
            ?: return "${match.label} khol nahi paya."
        launchIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        context.startActivity(launchIntent)
        return "${match.label} khol diya 📱"
    }

    private fun openSettings(context: Context, intent: Intent, successText: String): String {
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        return try {
            context.startActivity(intent)
            successText
        } catch (_: Exception) {
            try {
                context.startActivity(
                    Intent(Settings.ACTION_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                )
                "Settings khol raha hoon ⚙️ Wahan se ye wala option dhundh lena."
            } catch (_: Exception) {
                "Settings khol nahi paya."
            }
        }
    }

    // ---- Torch -------------------------------------------------------------------

    private fun setTorch(context: Context, state: String): String {
        val cm = context.getSystemService(Context.CAMERA_SERVICE) as CameraManager
        var cameraId: String? = null
        for (id in cm.cameraIdList) {
            val chars = cm.getCameraCharacteristics(id)
            val flash = chars.get(CameraCharacteristics.FLASH_INFO_AVAILABLE) ?: false
            if (flash) {
                cameraId = id
                break
            }
        }
        if (cameraId == null) return "Is phone me flash/torch nahi mila."
        val target = when (state) {
            "on" -> true
            "off" -> false
            else -> !torchOn
        }
        return try {
            cm.setTorchMode(cameraId, target)
            torchOn = target
            if (target) "Torch on kar diya 🔦" else "Torch off kar diya."
        } catch (e: Exception) {
            "Torch on nahi ho paya: ${e.message}"
        }
    }

    // ---- Radios ---------------------------------------------------------------------

    @Suppress("DEPRECATION")
    private fun setWifi(context: Context, on: Boolean): String {
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            // Android 10+: apps can't toggle Wi-Fi directly; show the system panel.
            try {
                val panel = Intent("android.settings.panel.WIFI").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                context.startActivity(panel)
                if (on) "Wi-Fi panel khol raha hoon 📶 Wahan se on kar lena (Android ab apps ko direct Wi-Fi toggle nahi deta)."
                else "Wi-Fi panel khol raha hoon 📶 Wahan se off kar lena."
            } catch (_: Exception) {
                "Wi-Fi settings se on/off karo — Settings app khol raha hoon."
                    .also { openSettingsTextOnly(context) }
            }
        } else {
            val wm = context.applicationContext
                .getSystemService(Context.WIFI_SERVICE) as android.net.wifi.WifiManager
            val ok = wm.setWifiEnabled(on)
            if (ok) (if (on) "Wi-Fi on kar diya 📶" else "Wi-Fi off kar diya. ")
            else "Wi-Fi toggle nahi ho paya. Settings se try karo."
        }
    }

    private fun openSettingsTextOnly(context: Context) {
        try {
            context.startActivity(
                Intent(Settings.ACTION_WIFI_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            )
        } catch (_: Exception) {
        }
    }

    @Suppress("DEPRECATION")
    private fun setBluetooth(context: Context, on: Boolean): String {
        val adapter = BluetoothAdapter.getDefaultAdapter() ?: return "Is phone me Bluetooth nahi hai."
        return try {
            when {
                on && !adapter.isEnabled -> {
                    // Android 13+: enable() is blocked; this intent asks the user.
                    val intent = Intent(BluetoothAdapter.ACTION_REQUEST_ENABLE)
                        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                    context.startActivity(intent)
                    "Bluetooth on karne ki permission mang raha hoon 📶 Allow kar dena."
                }
                !on && adapter.isEnabled -> {
                    @Suppress("DEPRECATION")
                    adapter.disable()
                    "Bluetooth settings khol raha hoon 📶 Android 13+ par apps direct off nahi kar sakte — wahan se band kar lena."
                        .also {
                            openSettings(
                                context,
                                Intent("android.settings.BLUETOOTH_SETTINGS"),
                                ""
                            )
                        }
                }
                on -> "Bluetooth pehle se on hai 📶"
                else -> "Bluetooth pehle se off hai."
            }
        } catch (_: Exception) {
            openSettings(context, Intent("android.settings.BLUETOOTH_SETTINGS"), "Bluetooth settings khol raha hoon 📶")
        }
    }

    // ---- Audio / brightness / DND -----------------------------------------------------

    private fun audio(context: Context): AudioManager =
        context.applicationContext.getSystemService(Context.AUDIO_SERVICE) as AudioManager

    private data class Level(val value:Int,val mode:Int=0)
    private data class Change(val before:Level,val after:Level,val expires:Long)
    private val undo=mutableMapOf<String,Change>()
    private fun level(c:Context,key:String):Level = if(key=="volume")
        Level(audio(c).getStreamVolume(AudioManager.STREAM_MUSIC))
    else Level(Settings.System.getInt(c.contentResolver,Settings.System.SCREEN_BRIGHTNESS,128),
        Settings.System.getInt(c.contentResolver,Settings.System.SCREEN_BRIGHTNESS_MODE,0))
    private fun rememberLevel(c:Context,key:String,before:Level) {
        val after=level(c,key)
        if(before!=after) undo[key]=Change(before,after,android.os.SystemClock.elapsedRealtime()+120000)
    }
    fun restoreLevel(c:Context,key:String):String {
        val change=undo.remove(key) ?: return "No recent $key change."
        if(android.os.SystemClock.elapsedRealtime()>change.expires || level(c,key)!=change.after)
            return "The change expired or $key changed again. Left it as is."
        if(key=="volume") audio(c).setStreamVolume(AudioManager.STREAM_MUSIC,change.before.value,AudioManager.FLAG_SHOW_UI)
        else {
            if(!Settings.System.canWrite(c)) return brightnessPermissionHint()
            if(!Settings.System.putInt(c.contentResolver,Settings.System.SCREEN_BRIGHTNESS,change.before.value) ||
                !Settings.System.putInt(c.contentResolver,Settings.System.SCREEN_BRIGHTNESS_MODE,change.before.mode))
                return "Could not fully restore brightness."
        }
        return "Requested previous $key."
    }

    private fun adjustVolume(context: Context, direction: Int, text: String): String {
        val am = audio(context)
        val prior=this.level(context,"volume")
        am.adjustStreamVolume(AudioManager.STREAM_MUSIC, direction, AudioManager.FLAG_SHOW_UI)
        rememberLevel(context,"volume",prior)
        val pct = volumePercent(am)
        return "$text (abhi ${pct}%)"
    }

    private fun volumePercent(am: AudioManager): Int {
        val max = am.getStreamMaxVolume(AudioManager.STREAM_MUSIC)
        if (max <= 0) return 0
        return (am.getStreamVolume(AudioManager.STREAM_MUSIC) * 100 / max)
    }

    private fun setVolumePercent(context: Context, percent: Int): String {
        val am = audio(context)
        val max = am.getStreamMaxVolume(AudioManager.STREAM_MUSIC)
        val level = (percent.coerceIn(0, 100) * max / 100)
        val prior=this.level(context,"volume")
        am.setStreamVolume(AudioManager.STREAM_MUSIC, level, AudioManager.FLAG_SHOW_UI)
        rememberLevel(context,"volume",prior)
        return "Volume ${percent.coerceIn(0, 100)}% kar diya 🔊"
    }

    private fun setRingerMode(context: Context, mode: String): String {
        val am = audio(context)
        val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        val target = when (mode) {
            "silent" -> AudioManager.RINGER_MODE_SILENT
            "vibrate" -> AudioManager.RINGER_MODE_VIBRATE
            else -> AudioManager.RINGER_MODE_NORMAL
        }
        if (target == AudioManager.RINGER_MODE_SILENT && !nm.isNotificationPolicyAccessGranted) {
            return "Silent mode ke liye \"Do Not Disturb access\" allow karo — App kholo → Permissions → Do Not Disturb access."
        }
        am.ringerMode = target
        return when (mode) {
            "silent" -> "Phone silent kar diya 🤫"
            "vibrate" -> "Vibrate mode on kar diya 📳"
            else -> "Ringtone normal kar diya 🔔"
        }
    }

    private fun setDnd(context: Context, on: Boolean): String {
        val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        if (!nm.isNotificationPolicyAccessGranted) {
            return "Do Not Disturb access allow karo pehle: App kholo → Permissions → Do Not Disturb access. Phir dobara bolo."
        }
        nm.setInterruptionFilter(
            if (on) NotificationManager.INTERRUPTION_FILTER_NONE
            else NotificationManager.INTERRUPTION_FILTER_ALL
        )
        return if (on) "Do Not Disturb on kar diya 🌙" else "Do Not Disturb off kar diya 🔔"
    }

    private fun adjustBrightness(context: Context, deltaPercent: Int): String {
        if (!Settings.System.canWrite(context)) return brightnessPermissionHint()
        val current = Settings.System.getInt(
            context.contentResolver, Settings.System.SCREEN_BRIGHTNESS, 128
        )
        val percent = (current * 100 / 255) + deltaPercent
        return setBrightnessPercent(context, percent.coerceIn(5, 100))
    }

    private fun setBrightnessPercent(context: Context, percent: Int): String {
        if (!Settings.System.canWrite(context)) return brightnessPermissionHint()
        val p = percent.coerceIn(5, 100)
        val prior=level(context,"brightness")
        try {
            Settings.System.putInt(
                context.contentResolver,
                Settings.System.SCREEN_BRIGHTNESS_MODE,
                Settings.System.SCREEN_BRIGHTNESS_MODE_MANUAL
            )
            Settings.System.putInt(
                context.contentResolver,
                Settings.System.SCREEN_BRIGHTNESS,
                (p * 255 / 100).coerceIn(10, 255)
            )
        } catch (e: Exception) {
            return "Brightness set nahi ho paya: ${e.message}"
        }
        rememberLevel(context,"brightness",prior)
        return "Brightness ${p}% kar diya 🔆"
    }

    private fun brightnessPermissionHint(): String =
        "\"Change system settings\" permission nahi hai. App kholo → Permissions → Brightness control Allow karo, phir dobara try karo."

    // ---- Contacts: call / SMS / WhatsApp ------------------------------------------------

    data class ContactHit(val name: String, val phone: String)

    fun findContact(context: Context, query: String, aliases:Boolean=true): ContactHit? {
        val q = if(aliases) VoiceExtras.alias(context,query.trim()) else query.trim()
        if (q.isBlank()) return null
        // Direct number?

        if (LiteCommands.phone(q) != null) {
            return ContactHit(q, LiteCommands.phone(q)!!)
        }
        if (ContextCompat.checkSelfPermission(context, Manifest.permission.READ_CONTACTS)
            != PackageManager.PERMISSION_GRANTED
        ) {
            return null
        }
        val projection = arrayOf(
            ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME,
            ContactsContract.CommonDataKinds.Phone.NUMBER
        )
        val selection = "${ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME} LIKE ?"
        val like = "%${q.split(" ").first()}%"
        context.contentResolver.query(
            ContactsContract.CommonDataKinds.Phone.CONTENT_URI,
            projection, selection, arrayOf(like), null
        )?.use { cursor ->
            val hits = mutableListOf<ContactHit>()
            while (cursor.moveToNext()) {
                val name = cursor.getString(0) ?: continue
                val number = cursor.getString(1) ?: continue
                if (name.contains(q, true)) hits.add(ContactHit(name, number))
            }
            val exact = hits.filter { it.name.equals(q,true) }
            val best = exact.ifEmpty { hits }.distinctBy { it.phone.filter(Char::isDigit) }
            if (best.size > 1) return null
            return best.singleOrNull()
        }
        return null
    }

    fun suggestContact(context:Context,raw:String):String {
        if(raw.length !in 3..48 || raw.any(Char::isDigit) ||
            context.getSystemService(android.app.KeyguardManager::class.java)?.isDeviceLocked!=false ||
            ContextCompat.checkSelfPermission(context,Manifest.permission.READ_CONTACTS)!=PackageManager.PERMISSION_GRANTED)
            return "Use a full saved name or number and check Contacts access."
        val names=linkedSetOf<String>()
        val column=ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME
        runCatching {
            context.contentResolver.query(ContactsContract.CommonDataKinds.Phone.CONTENT_URI,arrayOf(column),
                "$column LIKE ?",arrayOf(raw.take(1)+"%"),null)?.use { c ->
                while(c.position<250 && names.size<3 && c.moveToNext()) {
                    val s=c.getString(0) ?: continue
                    if(s.startsWith(raw,true) || TaskPlan.nearName(raw,s) || TaskPlan.nearName(raw,s.substringBefore(" "))) names.add(s)
                }
            }
        }
        if(names.isEmpty()) return "I couldn't find a unique match. Say the full name or number."
        return "Possible matches · "+names.joinToString(" / ")+". Repeat the request with a full name or number."
    }

    private fun contactsPermissionHint(): String =
        "Contacts permission nahi hai. App kholo → Permissions → Contacts/Call/SMS Allow karo, phir dobara try karo."

    private fun callContact(context: Context, who: String): String {
        if (who.isBlank()) return "Kisko call karu? Naam bolo, jaise \"Mummy ko call karo\"."
        val hit = findContact(context, who) ?: return if (
            ContextCompat.checkSelfPermission(context, Manifest.permission.READ_CONTACTS)
            != PackageManager.PERMISSION_GRANTED
        ) contactsPermissionHint()
        else "\"$who\" contacts me nahi mila. Poora naam bolke dekho."
        if (ContextCompat.checkSelfPermission(context, Manifest.permission.CALL_PHONE)
            != PackageManager.PERMISSION_GRANTED
        ) {
            return "Call karne ki permission nahi hai. App kholo → Permissions → Contacts/Call/SMS Allow karo."
        }
        val intent = Intent(Intent.ACTION_CALL, Uri.parse("tel:${hit.phone}"))
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        context.startActivity(intent)
        return "${hit.name} (${hit.phone}) ko call laga raha hoon 📞"
    }

    @Suppress("DEPRECATION")
    private fun sendSms(context: Context, who: String, message: String): String {
        if (who.isBlank() || message.isBlank()) {
            return "SMS ke liye bolo: \"<naam> ko message karo <tumhara message>\""
        }
        if (ContextCompat.checkSelfPermission(context, Manifest.permission.SEND_SMS)
            != PackageManager.PERMISSION_GRANTED
        ) {
            return "SMS bhejne ki permission nahi hai. App kholo → Permissions → Contacts/Call/SMS Allow karo."
        }
        val hit = findContact(context, who) ?: return "\"$who\" contacts me nahi mila."
        val sm = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            context.getSystemService(SmsManager::class.java) ?: SmsManager.getDefault()
        } else {
            SmsManager.getDefault()
        }
        sm.sendTextMessage(hit.phone, null, message, null, null)
        return "${hit.name} ko SMS bhej diya 💬 \"${message}\""
    }

    private fun sendWhatsApp(
        context: Context,
        who: String,
        message: String,
        countryCode: String
    ): String {
        if (who.isBlank()) return "Kisko WhatsApp karu? Naam bolo, jaise \"Mummy ko WhatsApp par message karo hello\"."
        val hit = findContact(context, who) ?: return suggestContact(context,who)
        var digits = hit.phone.filter { it.isDigit() }
        if (digits.startsWith("0")) digits = digits.drop(1)
        if (digits.length == 10) digits = countryCode + digits
        if (digits.isBlank()) return "\"$who\" ka sahi number nahi mila."
        val url = "https://wa.me/$digits" + if (message.isNotBlank()) "?text=${Uri.encode(message)}" else ""
        val intent = Intent(Intent.ACTION_VIEW, Uri.parse(url)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        try {
            intent.setPackage(VoiceExtras.whatsapp(context))
            context.startActivity(intent)
        } catch (_: Exception) {
            return "Could not open WhatsApp. Check that it is installed."
        }
        return if (message.isBlank()) {
            "WhatsApp par ${hit.name} ki chat khol raha hoon 💬"
        } else {
            "WhatsApp par ${hit.name} ko message likh raha hoon 💬 \"${message}\" — bhej dena wahin se."
        }
    }

    // ---- Alarm / timer ----------------------------------------------------------------------

    private fun setAlarm(context: Context, spec: String, labelArg: String): String {
        val parts = spec.split(":")
        val hour = parts.getOrNull(0)?.toIntOrNull() ?: return "Alarm ka time samajh nahi aaya. Bolo jaise: \"Subah 7 baje ka alarm lagao\"."
        val minute = parts.getOrNull(1)?.toIntOrNull() ?: 0
        val intent = Intent(AlarmClock.ACTION_SET_ALARM).apply {
            putExtra(AlarmClock.EXTRA_HOUR, hour)
            putExtra(AlarmClock.EXTRA_MINUTES, minute)
            putExtra(AlarmClock.EXTRA_MESSAGE, if (labelArg.startsWith("Reminder · ")) labelArg else "NOVA alarm")
            putExtra(AlarmClock.EXTRA_SKIP_UI, true)
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        return try {
            context.startActivity(intent)
            val display = if (labelArg.isNotBlank()) labelArg else String.format("%d:%02d", hour, minute)
            if (display.startsWith("Reminder · ")) "Sent to Clock for " + String.format("%02d:%02d", hour, minute) + " · " + display
            else "Alarm laga diya ⏰ $display par baje ga."
        } catch (_: Exception) {
            "Alarm app nahi mila is phone me."
        }
    }

    private fun setTimer(context: Context, secondsSpec: String, human: String): String {
        val secs = secondsSpec.toIntOrNull() ?: return "Timer samajh nahi aaya. Bolo jaise: \"5 minute ka timer lagao\"."
        val intent = Intent(AlarmClock.ACTION_SET_TIMER).apply {
            putExtra(AlarmClock.EXTRA_LENGTH, secs)
            putExtra(AlarmClock.EXTRA_MESSAGE, "NOVA timer")
            putExtra(AlarmClock.EXTRA_SKIP_UI, true)
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        return try {
            context.startActivity(intent)
            "Timer laga diya ⏱️ $human baad baje ga."
        } catch (_: Exception) {
            "Timer app nahi mila is phone me."
        }
    }

    // ---- Screenshot / camera ------------------------------------------------------------------

    private fun takeScreenshot(context: Context): String {
        val svc = MyAccessibilityService.instance
            ?: return "Screenshot ke liye Accessibility on karo: App kholo → Permissions → Accessibility service ON. (Android iske bina screenshot allow nahi karta.)"
        AssistantBus.status.value = AssistantBus.Status.THINKING
        AssistantBus.replyText.value = "Screenshot le raha hoon… 📸"
        svc.takeScreenshot { bitmap ->
            if (bitmap == null) {
                AssistantBus.replyText.value = "Screenshot nahi ho paya. Screen dobara try karo."
                AssistantBus.pushAssistant("Screenshot nahi ho paya.")
            } else {
                val saved = saveBitmapToPictures(context, bitmap)
                val text = if (saved != null) "Screenshot save kar liya 📸 Photos me \"Skydive\" folder me milega."
                else "Screenshot le liya, lekin save nahi ho paya."
                AssistantBus.replyText.value = text
                AssistantBus.pushAssistant(text)
                AssistantBus.status.value = AssistantBus.Status.LISTENING
            }
        }
        return "Screenshot le raha hoon… 📸"
    }

    private fun saveBitmapToPictures(context: Context, bitmap: Bitmap): Uri? {
        val name = "Skydive_${SimpleDateFormat("yyyyMMdd_HHmmss", Locale.US).format(Date())}.png"
        return try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                val values = ContentValues().apply {
                    put(MediaStore.Images.Media.DISPLAY_NAME, name)
                    put(MediaStore.Images.Media.MIME_TYPE, "image/png")
                    put(
                        MediaStore.Images.Media.RELATIVE_PATH,
                        Environment.DIRECTORY_PICTURES + "/Skydive"
                    )
                }
                val uri = context.contentResolver.insert(
                    MediaStore.Images.Media.EXTERNAL_CONTENT_URI, values
                ) ?: return null
                context.contentResolver.openOutputStream(uri)?.use { out ->
                    bitmap.compress(Bitmap.CompressFormat.PNG, 100, out)
                }
                uri
            } else {
                @Suppress("DEPRECATION")
                val dir = File(
                    context.getExternalFilesDir(Environment.DIRECTORY_PICTURES), "Skydive"
                ).apply { mkdirs() }
                val file = File(dir, name)
                FileOutputStream(file).use { out -> bitmap.compress(Bitmap.CompressFormat.PNG, 100, out) }
                Uri.fromFile(file)
            }
        } catch (_: Exception) {
            null
        }
    }

    private fun openCamera(context: Context): String {
        val intent = Intent(MediaStore.ACTION_IMAGE_CAPTURE).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        return try {
            context.startActivity(intent)
            "Camera khol raha hoon 📷"
        } catch (_: Exception) {
            openApp(context, "camera")
        }
    }

    // ---- Media / web / maps -----------------------------------------------------------------------

    private fun playMedia(context: Context, query: String): String {
        if (query.isBlank()) {
            // Try YouTube, then Spotify, then generic music app.
            for (pkg in listOf("com.google.android.youtube", "com.spotify.music")) {
                val li = context.packageManager.getLaunchIntentForPackage(pkg)
                if (li != null) {
                    li.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                    context.startActivity(li)
                    val label = if (pkg.contains("youtube")) "YouTube" else "Spotify"
                    return "$label khol raha hoon 🎵 Wahan gaana chala lena — ya seedha bolo \"<gaane ka naam> bajao\" to main YouTube search khol dunga."
                }
            }
            return openApp(context, "music")
        }
        val url = "https://www.youtube.com/results?search_query=${Uri.encode(query)}"
        val intent = Intent(Intent.ACTION_VIEW, Uri.parse(url)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        try {
            intent.setPackage("com.google.android.youtube")
            context.startActivity(intent)
        } catch (_: Exception) {
            intent.setPackage(null)
            try {
                context.startActivity(intent)
            } catch (_: Exception) {
                return "YouTube khol nahi paya. Internet on karke dobara try karo."
            }
        }
        return "YouTube par \"${query}\" search kar raha hoon 🎵"
    }

    private fun webSearch(context: Context, query: String): String {
        if (query.isBlank()) return "Kya search karu? Bolo: \"Google karo <sawaal>\""
        val url = "https://www.google.com/search?q=${Uri.encode(query)}"
        val intent = Intent(Intent.ACTION_VIEW, Uri.parse(url)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        return try {
            context.startActivity(intent)
            "Google par \"${query}\" search kar raha hoon 🔍"
        } catch (_: Exception) {
            "Browser nahi mila search ke liye."
        }
    }

    private fun openUrl(context: Context, raw: String): String {
        var url = raw.trim()
        if (url.isBlank()) return "Kaunsi website kholu? Naam bolo, jaise \"open youtube.com\""
        if (!url.startsWith("http://") && !url.startsWith("https://")) url = "https://$url"
        val intent = Intent(Intent.ACTION_VIEW, Uri.parse(url)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        return try {
            context.startActivity(intent)
            "Website khol raha hoon 🌐 $url"
        } catch (_: Exception) {
            "Website nahi khul payi. URL dobara bolo."
        }
    }

    private fun openMaps(context: Context, place: String): String {
        if (place.isBlank()) return "Kahan jaana hai? Bolo: \"<jagah> par navigate karo\"."
        val url = "geo:0,0?q=${Uri.encode(place)}"
        val intent = Intent(Intent.ACTION_VIEW, Uri.parse(url)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        try {
            intent.setPackage("com.google.android.apps.maps")
            context.startActivity(intent)
        } catch (_: Exception) {
            intent.setPackage(null)
            try {
                context.startActivity(
                    Intent(
                        Intent.ACTION_VIEW,
                        Uri.parse("https://www.google.com/maps/search/${Uri.encode(place)}")
                    ).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                )
            } catch (_: Exception) {
                return "Maps nahi khul paya."
            }
        }
        return "\"$place\" ke liye Maps khol raha hoon 🗺️"
    }

    // ---- Accessibility-dependent actions ------------------------------------------------------------

    private fun accessibilityOffHint(): String =
        "Ye kaam Accessibility service mangta hai. App kholo → Permissions → Accessibility service ON karo (1 baar, Settings me)."

    private fun accessibility(context: Context, success: String, block: (MyAccessibilityService) -> Boolean): String {
        val svc = MyAccessibilityService.instance ?: return accessibilityOffHint()
        return if (block(svc)) success else "Ye action is screen par nahi ho paya."
    }

    // ---- Help ------------------------------------------------------------------------------------------

    fun helpText(name: String): String {
        return """
“Schedule daily briefing at 8 AM” · “Next reminder” · “Suggest a routine”
“Set reply style to Coach” · “Save conversation as revision” · “Recall chat revision”
“Learn routine study means brightness 45% then volume 20%”
“Run routine study” · “Show routines” · “Forget routine study”
“Ask Gemini” followed by a question uses the optional AI key.
“Open WhatsApp, search Ritika, prepare a message saying I am coming, then open MetroList, play my favourite song and set volume to 60%”
“Remember nickname best friend for Ritika Chowdhury” · “Show nicknames” · “Forget nickname best friend”
“Stop music after 20 minutes” · “Cancel music timer”
“Change tomorrow to Sunday” · “Wait” · “Continue” · “Stop”
“Open Chrome, search for Android, click the first website and scroll to the contact section”
“Describe screen” · “More options” · “Choose 2” · “Find button Downloads” · “Tap that one”
“Tap Library then tap Downloads” · “Previous app” · “Read the latest WhatsApp message from Rahul”
“Show visible buttons” · “Tap the second button” · “Long press Downloads”
“What song is playing” · “Forward 30 seconds” · “Rewind 10 seconds”
“Remember my city is Jamshedpur” · “What is my city?” · “Show memories” · “Forget my city”
“Remind me tomorrow at 5 PM to call Rahul” · “Roz subah 8 baje yaad dilana ki study” · “Show reminders”
“Teach routine focus” · “Add step volume 20%” · “Save routine” · “Run routine focus”
“Good morning” shows battery and today's reminders.
Lite mode · Say Nova, wait for Speak now, then give your command.
“Play Tum Hi Ho on MetroList” · “Next song” · “Pause music”
“Call this number” on a supported screen · “Call on this number 9876543210” · “Open WhatsApp and search Ritika” · “Tell her I am coming”
Say “Confirm” within 20 seconds or “Cancel”. Check the WhatsApp draft before saying “Send it”.
Say “Daily commands” for the personal shortcut list.
Try “Open WhatsApp and open the chat of Ritika Chowdhury”, “Open Chrome and open a new tab”, or “Torch on karo aur volume 40% karo”.
Main $name hoon. Tum mujhe awaaz se phone control kar sakte ho — main jawab screen par text me likhunga, bolunga nahi. ⚡ Local commands turant (milliseconds me) hote hain.

📱 Apps: "WhatsApp kholo", "YouTube kholo"
🔦 Torch/Wi-Fi/Bluetooth: "Torch on karo", "Wi-Fi band karo"
🔊 Volume/brightness: "Volume badhao", "Volume 40% karo", "Brightness kam karo"
📞 Call/SMS/WhatsApp: "Mummy ko call karo", "Rahul ko WhatsApp par message karo hello"
⏰ Clock reminder: "Remind me at 7:30 pm to call Sagar"
⏰ Alarm/timer: "7 baje alarm lagao", "5 minute ka timer"
📝 Notes: "Note karo: doodh lana hai", "Mere notes batao"
📸 Screenshot/camera: "Screenshot lo", "Camera kholo"
🧭 Navigation: "Home jao", "Wapas jao", "Notifications kholo", "Screen lock karo" (Accessibility on chahiye)
🔍 Search/maps/music: "Google karo IPL score", "Patna station par navigate karo", "Arijit Singh ke gaane bajao"
💬 WhatsApp preview: "Rahul ka last message padho" → "isko reply karo: kal milte hain" (review and send in WhatsApp)
🔔 Notifications: "Meri notifications padho", "Notifications clear karo"
🖱️ Screen automation: "Settings par tap karo" (tap by text), "type karo hello" — Accessibility on karke

Inke alawa kuch bhi pooch sakte ho — main AI se jawab dunga (Settings me free Gemini key daalo).
""".trim()
    }

    /** Small toast helper (used by service for quick feedback). */
    fun toast(context: Context, text: String) {
        Toast.makeText(context.applicationContext, text, Toast.LENGTH_SHORT).show()
    }
}
