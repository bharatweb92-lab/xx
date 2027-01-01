package com.skydive.assistant.brain

/**
 * Instant, on-phone command matching. This runs BEFORE any AI call, which is
 * what makes name/time/torch/open-app etc. reply in milliseconds instead of
 * waiting for a network round trip. Anything unmatched falls through to the
 * AI (see AiClient), which can also answer with an ACTION: line that maps
 * back into the same [Action] set.
 *
 * Matching is phrase/regex based and understands a bit of Hinglish
 * ("torch on karo", "whatsapp kholo", "battery kitni hai", …) because the
 * owner speaks Hinglish. The AI fallback covers everything else.
 */
object CommandRouter {

    enum class Action {
        ASSISTANT_NAME,
        WHO_ARE_YOU,
        HOW_ARE_YOU,
        TIME,
        DATE,
        BATTERY,
        OPEN_APP,
        CHROME_TAB,
        CLARIFY,
        FLASHLIGHT,
        WIFI_ON,
        WIFI_OFF,
        BLUETOOTH_ON,
        BLUETOOTH_OFF,
        VOLUME_UP,
        VOLUME_DOWN,
        VOLUME_MUTE,
        VOLUME_MAX,
        VOLUME_MIN,
        VOLUME_SET,
        BRIGHTNESS_UP,
        BRIGHTNESS_DOWN,
        BRIGHTNESS_SET,
        RINGER_MODE,
        DND_ON,
        DND_OFF,
        CALL,
        SMS,
        WHATSAPP,
        LAST_CHAT,
        DRAFT_REPLY,
        ALARM,
        TIMER,
        NOTE_SAVE,
        NOTE_SHOW,
        SCREENSHOT,
        CAMERA,
        PLAY_MEDIA,
        METRO, MEDIA_KEY,
        WEB_SEARCH,
        OPEN_URL,
        MAPS,
        HOME,
        BACK,
        RECENTS,
        OPEN_NOTIFICATIONS,
        LOCK_SCREEN,
        READ_NOTIFICATIONS,
        CLEAR_NOTIFICATIONS,
        TAP_TEXT,
        TYPE_TEXT,
        SCROLL,
        AIRPLANE_SETTINGS,
        HOTSPOT_SETTINGS,
        MOBILE_DATA_SETTINGS,
        WIFI_SETTINGS,
        BLUETOOTH_SETTINGS,
        OPEN_SETTINGS,
        HELP,
        GREETING,
        THANKS,
        SLEEP,
        UNKNOWN
    }

    data class Parsed(
        val action: Action,
        /** Main argument (app name, contact, query, text…). */
        val arg: String = "",
        /** Secondary argument (message body for SMS/WhatsApp, "on"/"off"…). */
        val arg2: String = ""
    )

    private fun norm(raw: String): String =
        raw.trim().lowercase().trimEnd('.', '!', '?').replace(Regex("\\s+"), " ")

    fun match(rawInput: String): Parsed {
        val raw = rawInput.trim()
        Regex("""(?i)^(?:set |adjust )?(brightness|volume)(?: to)?\s+(\d{1,3})(?:\s*%| percent)?(?: karo)?$""").matchEntire(raw)?.let {
            return Parsed(if (it.groupValues[1].equals("volume",true)) Action.VOLUME_SET else Action.BRIGHTNESS_SET,
                it.groupValues[2].toInt().coerceAtMost(100).toString())
        }
        // Preserve capitalization and punctuation in free-form payloads.
        Regex("""^(?:note karo|note kar lo|save note|note down|नोट करो|नोट लिखो)[:\s]+(.+)$""", RegexOption.IGNORE_CASE)
            .matchEntire(raw)?.let { return Parsed(Action.NOTE_SAVE, it.groupValues[1].trim()) }
        Regex("""^(?:type karo|type|टाइप करो)[:\s]+(.+)$""", RegexOption.IGNORE_CASE)
            .matchEntire(raw)?.let { return Parsed(Action.TYPE_TEXT, it.groupValues[1].trim()) }
        Regex("""^(.+?)\s+(?:par|pe)\s+tap karo$""", RegexOption.IGNORE_CASE)
            .matchEntire(raw)?.let { return Parsed(Action.TAP_TEXT, it.groupValues[1]) }
        Regex("""^(.+?)\s+(?:par|pe)\s+navigate karo$""", RegexOption.IGNORE_CASE)
            .matchEntire(raw)?.let { return Parsed(Action.MAPS, it.groupValues[1]) }
        Regex("""^(.+?)\s+ko\s+whatsapp\s+(?:par|pe)\s+(?:message|msg)\s+karo[:\s]+(.+)$""", RegexOption.IGNORE_CASE)
            .matchEntire(raw)?.let { return Parsed(Action.WHATSAPP, it.groupValues[1], it.groupValues[2]) }
        Regex("""^(.+?)\s+(?:ka|ke)\s+(?:last|latest)\s+(?:whatsapp\s+)?message\s+padho[?.!]*$""",RegexOption.IGNORE_CASE)
            .matchEntire(raw)?.let { return Parsed(Action.LAST_CHAT, it.groupValues[1].trim()) }
        Regex("""^(?:isko reply karo|reply to that)[:\s]+(.+)$""",RegexOption.IGNORE_CASE)
            .matchEntire(raw)?.let { return Parsed(Action.DRAFT_REPLY, it.groupValues[1].trim()) }
        Regex("""^(.+?)\s+ke\s+(?:gaane|gane|songs)\s+bajao[!.?]*$""",RegexOption.IGNORE_CASE)
            .matchEntire(raw)?.let { return Parsed(Action.PLAY_MEDIA, it.groupValues[1] + " songs") }
        Regex("""^(?:remind me at|reminder)\s+(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\s+(?:to\s+)?(.+)$""", RegexOption.IGNORE_CASE)
            .matchEntire(raw)?.let { m ->
                val alarm = parseAlarm("alarm " + m.groupValues[1] + ":" +
                    m.groupValues[2].ifBlank { "00" } + m.groupValues[3].lowercase())
                if (alarm != null) return alarm.copy(arg2 = "Reminder · " + m.groupValues[4])
            }
        val text = norm(rawInput).trimEnd('।')
            .replace(Regex("""wi[-‑ ]fi"""), "wifi")
            .replace("तुम्हारा नाम", "tumhara naam").replace("आपका नाम", "aapka naam")
            .replace("समय क्या", "samay kya").replace("कितने बजे", "kitne baje")
            .replace("आज की तारीख", "aaj ki date").replace("बैटरी", "battery")
            .replace("वाईफाई", "wifi").replace("ब्लूटूथ", "bluetooth")
            .replace("मेरे नोट्स", "mere notes").replace("टॉर्च", "torch")
            .replace("फ्लैशलाइट", "flashlight").replace("जलाओ", "jalao")
            .replace("यूट्यूब", "youtube").replace("व्हाट्सएप", "whatsapp")
            .replace("व्हाट्सऐप", "whatsapp").replace("कैमरा", "camera")
            .replace("प्ले स्टोर", "play store").replace("खोलो", "kholo")
            .replace("चालू", "on").replace("ऑन", "on").replace("बंद", "off")
            .replace("करो", "karo").replace("मिनट", "minute").replace("टाइमर", "timer")
            .replace("अलार्म", "alarm").replace("बजे", "baje")
            .replace("पाँच", "5").replace("पांच", "5").replace("सात", "7")
            .replace(Regex("[०-९]")) { (it.value.first() - '०').toString() }
        if (text in setOf("help", "मदद", "tum kya-kya kar sakte ho", "tum kya kya kar sakte ho")) return Parsed(Action.HELP)
        if (text in setOf("open settings", "settings kholo", "phone settings", "open phone settings"))
            return Parsed(Action.OPEN_SETTINGS)
        if (text == "time") return Parsed(Action.TIME)
        if (text in setOf("open play store", "play store kholo", "open google play store", "google play store kholo"))
            return Parsed(Action.OPEN_APP, "play store")
        if (text == "date") return Parsed(Action.DATE)
        if (text.isEmpty()) return Parsed(Action.UNKNOWN)

        // -- Identity first: name questions must answer instantly --------------
        if (Regex("(tumhara naam|aapka naam|apka naam|your name|tera naam)").containsMatchIn(text)) {
            return Parsed(Action.ASSISTANT_NAME)
        }
        if (Regex("(tum kaun|tum kon|aap kaun|who are you|yourself|introduce)").containsMatchIn(text)) {
            return Parsed(Action.WHO_ARE_YOU)
        }
        if (Regex("(how are you|tum kaise ho|kaisa hai|kya haal)").containsMatchIn(text)) {
            return Parsed(Action.HOW_ARE_YOU)
        }

        // -- Timer / alarm (before generic "time") ------------------------------
        parseTimer(text)?.let { return it }
        parseAlarm(text)?.let { return it }

        // -- Clock -------------------------------------------------------------
        if (Regex("(time kya|samay kya|kitne baje|what.*time|current time|batao time|time batao)")
                .containsMatchIn(text) && !text.contains("timer")) {
            return Parsed(Action.TIME)
        }
        if (Regex("(aaj ki date|today.*date|date kya|din kya|what.*day|kaunsa din|tareekh)")
                .containsMatchIn(text)) {
            return Parsed(Action.DATE)
        }
        if (text.contains("battery")) return Parsed(Action.BATTERY)

        // -- Notes -------------------------------------------------------------
        Regex("(?:note karo|note kar lo|note likho|yaad rakho|save note|note down)[:\\s]*(.+)$")
            .find(text)?.let { return Parsed(Action.NOTE_SAVE, cleanArg(it.groupValues[1])) }
        if (Regex("(show.*notes|mere notes|notes dikhao|notes batao|padho notes)").containsMatchIn(text)) {
            return Parsed(Action.NOTE_SHOW)
        }

        // -- App/system settings screens (before generic "open app") -----------
        if (Regex("(airplane mode|flight mode|aeroplane mode)").containsMatchIn(text)) {
            return Parsed(Action.AIRPLANE_SETTINGS)
        }
        if (Regex("(hotspot)").containsMatchIn(text)) return Parsed(Action.HOTSPOT_SETTINGS)
        if (Regex("(mobile data|data on karo|data band)").containsMatchIn(text) &&
            !Regex("(wifi|bluetooth)").containsMatchIn(text)
        ) {
            return Parsed(Action.MOBILE_DATA_SETTINGS)
        }
        if (Regex("(wifi settings|wifi ki settings)").containsMatchIn(text)) {
            return Parsed(Action.WIFI_SETTINGS)
        }
        if (Regex("(bluetooth settings)").containsMatchIn(text)) {
            return Parsed(Action.BLUETOOTH_SETTINGS)
        }

        // -- WhatsApp message (before generic open/message) --------------------
        parseWhatsApp(text)?.let { return it }

        // -- Call ---------------------------------------------------------------
        parseCall(text)?.let { return it }

        // -- SMS / message --------------------------------------------------------
        parseSms(text)?.let { return it }

        // -- Torch ----------------------------------------------------------------
        if (Regex("(torch|flashlight|flash light)").containsMatchIn(text)) {
            val state = when {
                Regex("(band|off|buja|band karo|off karo)").containsMatchIn(text) -> "off"
                Regex("(\\bon\\b|jalao|chalu|khol)").containsMatchIn(text) -> "on"
                else -> "toggle"
            }
            return Parsed(Action.FLASHLIGHT, state)
        }

        // -- Wi-Fi / Bluetooth toggles -------------------------------------------
        if (text.contains("wifi")) {
            return when {
                Regex("(band|off|disconnect)").containsMatchIn(text) -> Parsed(Action.WIFI_OFF)
                else -> Parsed(Action.WIFI_ON)
            }
        }
        if (text.contains("bluetooth")) {
            return when {
                Regex("(band|off|disconnect)").containsMatchIn(text) -> Parsed(Action.BLUETOOTH_OFF)
                else -> Parsed(Action.BLUETOOTH_ON)
            }
        }

        // -- Volume ---------------------------------------------------------------
        parseVolume(text)?.let { return it }
        parseBrightness(text)?.let { return it }
        if (Regex("(do not disturb|\\bdnd\\b)").containsMatchIn(text)) {
            return Parsed(
                if (Regex("(band|off|hatao|nikalo)").containsMatchIn(text)) Action.DND_OFF
                else Action.DND_ON
            )
        }
        if (Regex("(silent|vibrate|ringtone normal|normal mode|awaaz on|sound on)").containsMatchIn(text)) {
            val mode = when {
                text.contains("silent") || text.contains("bilkul band") -> "silent"
                text.contains("vibrate") -> "vibrate"
                else -> "normal"
            }
            return Parsed(Action.RINGER_MODE, mode)
        }

        // -- Navigation -------------------------------------------------------------
        if (Regex("(go home|home jao|home screen|home par jao|home par le jao|take me home|^home$)").containsMatchIn(text)) {
            return Parsed(Action.HOME)
        }
        if (Regex("(go back|peeche jao|wapas jao|back karo|^back$)").containsMatchIn(text)) {
            return Parsed(Action.BACK)
        }
        if (Regex("(recent apps|recents|app switcher|multitasking)").containsMatchIn(text)) {
            return Parsed(Action.RECENTS)
        }
        if (Regex("(open notifications|notification kholo|notifications kholo|neeche swipe)").containsMatchIn(text)) {
            return Parsed(Action.OPEN_NOTIFICATIONS)
        }
        if (Regex("(lock karo|lock the|lock screen|screen lock|phone lock|screen band karo)").containsMatchIn(text)) {
            return Parsed(Action.LOCK_SCREEN)
        }

        // -- Notifications read/clear ----------------------------------------------
        if (Regex("(read.*notifications|notifications padho|notification batao|kaun.?si notification)").containsMatchIn(text)) {
            return Parsed(Action.READ_NOTIFICATIONS)
        }
        if (Regex("(notifications clear karo|clear.*notifications|saare notification hatao|notifications saaf)").containsMatchIn(text)) {
            return Parsed(Action.CLEAR_NOTIFICATIONS)
        }

        // -- Screenshot / camera ------------------------------------------------------
        if (Regex("(screenshot|screen shot|screen ki tasveer|screen capture)").containsMatchIn(text)) {
            return Parsed(Action.SCREENSHOT)
        }
        if (Regex("(camera kholo|open camera|photo lo|tasveer lo|selfie lo)").containsMatchIn(text)) {
            return Parsed(Action.CAMERA)
        }

        // -- Tap / type / scroll (accessibility automation) ----------------------------
        Regex("(?:tap|click)(?: on)?\\s+(.+)$").find(text)?.let {
            return Parsed(Action.TAP_TEXT, cleanArg(it.groupValues[1]))
        }
        Regex("(?:type karo|type|likho)\\s+(.+)$").find(text)?.let {
            // "likho" alone is ambiguous, but typing into the focused field is
            // the useful default for an automation assistant.
            return Parsed(Action.TYPE_TEXT, cleanArg(it.groupValues[1]))
        }
        if (Regex("(scroll down|neeche scroll|scroll karo neeche)").containsMatchIn(text)) {
            return Parsed(Action.SCROLL, "down")
        }
        if (Regex("(scroll up|upar scroll|scroll karo upar)").containsMatchIn(text)) {
            return Parsed(Action.SCROLL, "up")
        }

        // -- Maps ---------------------------------------------------------------------
        Regex("(?:navigate to|directions to|maps par|rashta batao to|le jao)[:\\s]*(.+)$").find(text)?.let {
            return Parsed(Action.MAPS, cleanArg(it.groupValues[1]))
        }
        Regex("(.+)\\s*(?:kaise jaye|kaise jayen|nahi pata|kahan hai|kidhar hai)$").find(text)?.let {
            val place = cleanArg(it.groupValues[1])
            if (place.length > 2 && !place.contains("time") && !place.contains("naam")) {
                return Parsed(Action.MAPS, place)
            }
        }

        // -- Play music / video ----------------------------------------------------------
        Regex("(?:play|bajao|sunao)\\s+(.+?)\\s*(?:on youtube|youtube par|song|music|video)?$")
            .find(text)?.let { m ->
            val query = cleanArg(m.groupValues[1])
            if (query.isNotBlank() && !query.startsWith("music") ) {
                // "play music" also lands here with query="music" — handled below.
                if (query != "music") return Parsed(Action.PLAY_MEDIA, query)
            }
        }
        if (Regex("(play music|music bajao|koi gaana|gaana bajao|music sunao)").containsMatchIn(text)) {
            return Parsed(Action.PLAY_MEDIA, "")
        }

        // -- Web search ---------------------------------------------------------------------
        Regex("(?:google karo|google par|google pe|search karo|search for|dhundo)[:\\s]*(.+)$")
            .find(text)?.let { return Parsed(Action.WEB_SEARCH, cleanArg(it.groupValues[1])) }
        Regex("(?:search|dhundho|khojo)\\s+(.+)$").find(text)?.let {
            return Parsed(Action.WEB_SEARCH, cleanArg(it.groupValues[1]))
        }

        // -- Open a website -------------------------------------------------------------------
        Regex("(?:open|kholo|visit|javo|jao)\\s+(\\S+\\.(?:com|in|org|net|io|co)(?:\\S*)?)$")
            .find(text)?.let { return Parsed(Action.OPEN_URL, cleanArg(it.groupValues[1])) }
        Regex("(https?://\\S+)").find(text)?.let {
            return Parsed(Action.OPEN_URL, it.groupValues[1])
        }

        // -- Open an app (generic, after the specific ones above) -------------------------------
        parseOpenApp(text)?.let { return it }

        // -- Small talk ----------------------------------------------------------------------------
        if (Regex("^(hi+|hello|hey|namaste|namaskar|hola)(\\s+.*)?$").containsMatchIn(text) &&
            text.split(" ").size <= 3
        ) {
            return Parsed(Action.GREETING)
        }
        if (Regex("(thank|shukriya|dhanyavad|dhanyabaad)").containsMatchIn(text)) {
            return Parsed(Action.THANKS)
        }
        if (Regex("(chup ho jao|chup ho|stop listening|band ho jao|so jao|good night|tasveer.*band|bas karo)").containsMatchIn(text)) {
            return Parsed(Action.SLEEP)
        }
        if (Regex("(what can you do|tum kya kar sakte|tum kya kya karte|madad karo|help karo|^help$)").containsMatchIn(text)) {
            return Parsed(Action.HELP)
        }

        return Parsed(Action.UNKNOWN)
    }

    // ---- Sub-parsers -------------------------------------------------------------------

    /** Strip trailing hinglish filler verbs from a captured argument. */
    private fun cleanArg(s: String): String {
        var out = s.trim().trimEnd('.', '!', '?', ':').trim()
        out = out.replace(Regex("\\s+(bhejo|bhej do|karo|kar do|ko|par|pe|please)$"), "").trim()
        out = out.trimEnd('.', '!', '?')
        return out
    }

    private fun parseTimer(text: String): Parsed? {
        // "timer lagao 5 minute", "set timer for 10 minutes", "5 minute ka timer"
        Regex("(\\d+)\\s*(second|sec|minute|min|hour|hrs?)").find(text)?.let { m ->
            val n = m.groupValues[1].toIntOrNull() ?: return null
            if (!Regex("(timer|ring|alarm ghadi|chalu karo|lagao)").containsMatchIn(text) &&
                !text.startsWith("timer")
            ) {
                // bare "5 minute" without timer word could be anything; only
                // treat as timer when the word timer/ring is present.
                if (!text.contains("timer")) return null
            }
            if (n !in 1..86400) return null
            val secs = when (m.groupValues[2]) {
                "second", "sec" -> n
                "hour", "hr", "hrs" -> n * 3600
                else -> n * 60
            }
            if (secs !in 1..86400) return null
            return Parsed(Action.TIMER, secs.toString(), "$n ${m.groupValues[2]}")
        }
        return null
    }

    private fun parseAlarm(text: String): Parsed? {
        if (!Regex("(alarm|utha dena|utha do|jaga dena|remind.*baje|baje.*utha)").containsMatchIn(text)) {
            return null
        }
        val m = Regex("(\\d{1,2})(?::(\\d{2}))?\\s*(am|pm)?").find(text) ?: return null
        var hour = m.groupValues[1].toIntOrNull() ?: return null
        val minute = m.groupValues[2].toIntOrNull() ?: 0
        if (hour !in 0..23 || minute !in 0..59) return null
        val meridiem = m.groupValues[3].ifEmpty {
            if (Regex("(shaam|sham|evening|raat|शाम|रात)").containsMatchIn(text)) "pm" else ""
        }
        if (meridiem.isNotEmpty() && hour !in 1..12) return null
        if (meridiem == "pm" && hour < 12) hour += 12
        if (meridiem == "am" && hour == 12) hour = 0
        // "7 baje alarm laga do" with no am/pm: assume morning for <=7 else as-is(24h).
        if (meridiem.isEmpty() && hour in 1..7) {
            // keep as morning hour — AlarmClock uses 24h
        }
        val label = String.format("%d:%02d", hour, minute)
        return Parsed(Action.ALARM, "$hour:$minute", label)
    }

    private fun parseWhatsApp(text: String): Parsed? {
        if (!text.contains("whatsapp") && !Regex("\\bwa\\b").containsMatchIn(text)) return null
        // "whatsapp kholo" / "whatsapp open" with no recipient → just open the app.
        if (Regex("(whatsapp|wa)\\s*(kholo|open|chalu karo|khol do)\\s*$").containsMatchIn(text) ||
            Regex("^(kholo|open)\\s+(whatsapp|wa)$").containsMatchIn(text)
        ) {
            return Parsed(Action.OPEN_APP, "WhatsApp")
        }
        val patterns = listOf(
            // "mummy ko whatsapp par message karo hello" / "... ko whatsapp bhejo hi"
            Regex("(.+?)\\s+ko\\s+whatsapp(?:\\s+par|\\s+pe)?\\s*(?:message|msg)?\\s*(?:karo|bhejo|bhej do)?\\s*[:]?\\s*(.+)$"),
            // "whatsapp par mummy ko hello bhejo"
            Regex("whatsapp\\s+(?:par\\s+|pe\\s+)?(.+?)\\s+ko\\s+(.+)$"),
            // "whatsapp mummy hello" / "whatsapp message mummy hello"
            Regex("whatsapp\\s+(?:message\\s+|msg\\s+)?(.+?)\\s+(.+)$")
        )
        for (rx in patterns) {
            val m = rx.find(text) ?: continue
            val to = cleanArg(m.groupValues[1])
            var msg = cleanArg(m.groupValues[2])
            msg = msg.replace(Regex("\\s+(bhejo|bhej do)$"), "").trim()
            if (to.isNotBlank() && msg.isNotBlank() && to.length < 40) {
                return Parsed(Action.WHATSAPP, to, msg)
            }
        }
        // "whatsapp karo mummy ko" style without message body → open chat
        Regex("whatsapp.*?(?:karo|pe|par)\\s+(.+?)\\s+ko\\s*$").find(text)?.let {
            return Parsed(Action.WHATSAPP, cleanArg(it.groupValues[1]), "")
        }
        return null
    }

    private fun parseCall(text: String): Parsed? {
        if (!Regex("(call|dial|phone karo|phone lagao|phone kar)").containsMatchIn(text)) return null
        val patterns = listOf(
            Regex("(.+?)\\s+ko\\s+(?:call karo|phone karo|call kar|phone lagao)\\s*$"),
            Regex("(?:call karo|call kar|call|dial karo|dial|phone karo)\\s+(.+)$")
        )
        for (rx in patterns) {
            val m = rx.find(text) ?: continue
            val who = cleanArg(m.groupValues[1])
            // Avoid swallowing "call karo" with empty who, and avoid false hits
            // like "volume call ..."—already handled earlier anyway.
            if (who.isNotBlank() && who != "karo" && who.length >= 2) {
                return Parsed(Action.CALL, who)
            }
        }
        return null
    }

    private fun parseSms(text: String): Parsed? {
        val patterns = listOf(
            // "mummy ko message karo hello kaisi ho"
            Regex("(.+?)\\s+ko\\s+(?:message|sms|text)(?:\\s+karo|\\s+kar)?\\s*[:]?\\s*(.+)$"),
            // "message karo mummy ko hello"
            Regex("(?:message karo|sms karo|message|text karo)\\s+(.+?)\\s+ko\\s+(.+)$"),
            // "sms mummy hello"
            Regex("(?:sms|text)\\s+(.+?)\\s+(.+)$")
        )
        for (rx in patterns) {
            val m = rx.find(text) ?: continue
            val to = cleanArg(m.groupValues[1])
            val msg = cleanArg(m.groupValues[2])
            if (to.isNotBlank() && msg.isNotBlank() && to.length < 40 &&
                !to.contains("karo") && msg.length > 1
            ) {
                return Parsed(Action.SMS, to, msg)
            }
        }
        return null
    }

    private fun parseVolume(text: String): Parsed? {
        Regex("""^(?:set )?volume(?: to)?\s+(\d{1,3})(?:%| percent)?(?: karo)?$""")
            .matchEntire(text)?.let { return Parsed(Action.VOLUME_SET, it.groupValues[1].toInt().coerceIn(0,100).toString()) }
        if (text in setOf("volume up","increase volume")) return Parsed(Action.VOLUME_UP)
        if (text in setOf("volume down","decrease volume")) return Parsed(Action.VOLUME_DOWN)
        if (!Regex("(volume|awaaz|sound)\\s*(badhao|kam karo|upar|neeche|mt|zyada|kam|mute|band|full|maximum|minimum|\\d+\\s*%?)")
                .containsMatchIn(text) &&
            !Regex("(volume badhao|volume kam|awaz badhao|awaz kam)").containsMatchIn(text)
        ) {
            return null
        }
        Regex("(\\d+)\\s*%").find(text)?.let { return Parsed(Action.VOLUME_SET, it.groupValues[1]) }
        return when {
            Regex("(mute|bilkul band|zero|band karo volume|volume band)").containsMatchIn(text) ->
                Parsed(Action.VOLUME_MUTE)
            Regex("(full|maximum|max|sabse zyada|poora)").containsMatchIn(text) ->
                Parsed(Action.VOLUME_MAX)
            Regex("(minimum|min|sabse kam|bahut kam)").containsMatchIn(text) ->
                Parsed(Action.VOLUME_MIN)
            Regex("(kam|neeche|down|ghatao|halka)").containsMatchIn(text) ->
                Parsed(Action.VOLUME_DOWN)
            else -> Parsed(Action.VOLUME_UP)
        }
    }

    private fun parseBrightness(text: String): Parsed? {
        if (!text.contains("brightness") && !text.contains("roshni") && !text.contains("ujala")) {
            return null
        }
        Regex("(\\d+)\\s*%").find(text)?.let { return Parsed(Action.BRIGHTNESS_SET, it.groupValues[1]) }
        return when {
            Regex("(kam|neeche|down|ghatao)").containsMatchIn(text) -> Parsed(Action.BRIGHTNESS_DOWN)
            Regex("(zyada|upar|badhao|up|full)").containsMatchIn(text) -> Parsed(Action.BRIGHTNESS_UP)
            else -> Parsed(Action.BRIGHTNESS_SET, "50")
        }
    }

    private fun parseOpenApp(text: String): Parsed? {
        val patterns = listOf(
            Regex("^(?:open|kholo|khol do|launch|chalu karo|shuru karo)\\s+(.+)$"),
            Regex("^(?:go to|take me to|javo|jao)\\s+(.+)$")
        )
        for (rx in patterns) {
            val m = rx.find(text) ?: continue
            val app = cleanArg(m.groupValues[1])
            if (app.isBlank()) continue
            // Guard rails: these were meant for the dedicated actions above.
            if (app in listOf("camera", "settings", "wifi settings", "bluetooth settings")) continue
            if (app == "notifications" || app == "notification panel") continue
            return Parsed(Action.OPEN_APP, app)
        }
        // "<thing> kholo" at the end, e.g. "whatsapp kholo" handled earlier,
        // "youtube kholo", "instagram kholo".
        Regex("^([a-z][a-z0-9 ]{1,30})\\s+(kholo|khol do|open karo)\\s*$").find(text)?.let { m ->
            val app = cleanArg(m.groupValues[1])
            if (app.isNotBlank() && app.length >= 3 &&
                !app.contains("time") && !app.contains("battery") && !app.contains("torch")
            ) {
                return Parsed(Action.OPEN_APP, app)
            }
        }
        return null
    }

    /** Map an AI ACTION: token (e.g. "open_app") to a router Action. */
    fun actionFromToken(token: String): Action? {
        val t = token.trim().lowercase()
        return Action.values().firstOrNull { it.name.lowercase() == t }
    }

    /** Local commands offered as quick chips in the UI. */
    fun teachExamples(): List<String> = listOf(
        "Hey Avi, what's your name?",
        "Open WhatsApp",
        "Torch on karo",
        "Battery kitni hai?",
        "Mummy ko call karo",
        "Volume 40% karo",
        "Screenshot lo",
        "5 minute ka timer lagao",
        "Koi joke sunao"
    )
}
