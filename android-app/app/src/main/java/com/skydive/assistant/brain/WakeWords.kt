package com.skydive.assistant.brain

object WakeWords {
    // ---- Wake word ----------------------------------------------------------------

    /**
     * Wake-word regex for [name]. For "Avi" it also accepts the forms people
     * actually say / the recognizer produces: "A-V-I", "A V I", "Avy".
     * ("Listen Avi", "hello Avi" etc. are handled by greeting stripping in
     * [splitWake] plus the instant-ack list in [onPartial].)
     */
    private fun wakeRegex(name: String): Regex {
        val escaped = Regex.escape(name.trim().lowercase())
        val alternatives = if (name.equals("nova", true)) {
            """nova|नोवा|नोवाा|no va|n[ .‑-]o[ .‑-]v[ .‑-]a"""
        } else if (name.equals("avi", ignoreCase = true)) {
            "अवी|अवि|एवी|a[‑–.]v[‑–.]i|avi|avy|a\\s+v\\s+i|a-v-i"
        } else {
            escaped
        }
        return Regex("""^(?:(?:हे|हेलो|सुनो|सुन|hey|hello|hi|ok|okay|suno|sun|listen|arre|yo)[, .]+)?(?:$alternatives)(?=$|[ ,.!?:–—-])|(?:^|[ ,])(?:$alternatives)[.!?]*$""")
    }

    fun containsWakeWord(text: String, name: String): Boolean {
        if (name.isBlank()) return false
        return wakeRegex(name).containsMatchIn(text.lowercase())
    }

    /**
     * Split "Hey Avi, torch on karo" into (wakeFound=true, "torch on karo").
     * Also handles greetings before the name ("listen Avi, …", "hello Avi, …")
     * and the name at the end: "tumhara naam kya hai Avi".
     */
    fun splitWake(raw: String, name: String): Pair<Boolean, String> {
        val lower = raw.lowercase()
        val match = if (name.isBlank()) null else wakeRegex(name).find(lower)
        if (match == null) return false to raw.trim()

        val after = raw.substring(match.range.last + 1).trimStart('.', '!', '?')
            .trim().trimStart(',', ':', '-', '–', '—', ' ')
        val beforeRaw = raw.substring(0, match.range.first).trim()
        val greetingWords = setOf(
            "hey", "hello", "hi", "ok", "okay", "suno", "sun", "listen", "arre", "yo"
        )
        val beforeWords = beforeRaw.lowercase().split(Regex("[\\s,.]+")).filter { it.isNotBlank() }
        val beforeIsGreetingOnly =
            beforeWords.isEmpty() || beforeWords.all { it in greetingWords }

        val command = when {
            after.isNotBlank() -> after
            !beforeIsGreetingOnly -> beforeRaw
            else -> ""
        }
        // Strip a leftover greeting opener, e.g. "hey torch on karo" after name removal.
        val cleaned = command.replace(
            Regex("^(hey|hello|hi|okay|ok|suno|sun|listen)[\\s,]+", RegexOption.IGNORE_CASE), ""
        ).trim()
        return true to cleaned
    }

}
