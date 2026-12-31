package com.skydive.assistant.service

import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat
import com.skydive.assistant.MainActivity
import com.skydive.assistant.R
import com.skydive.assistant.brain.AiClient
import com.skydive.assistant.brain.CommandRouter
import com.skydive.assistant.brain.ToolExecutor
import com.skydive.assistant.data.SettingsStore
import com.skydive.assistant.overlay.OverlayController
import com.skydive.assistant.speech.SpeechEngine
import com.skydive.assistant.state.AssistantBus
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.launch

/**
 * The always-on brain.
 *
 * Flow for every utterance:
 *  1. Wake check — was the assistant's name said, are we inside the
 *     follow-up window, did the user push-to-talk, or is wake-word off?
 *  2. Local router — phone commands execute instantly on-device.
 *  3. AI fallback — streamed tokens appear on screen as they arrive.
 *
 * Runs as a microphone foreground service so Android keeps listening while
 * the user is in any other app.
 */
class AssistantService : Service(), SpeechEngine.Listener {

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main)
    private lateinit var speechEngine: SpeechEngine
    private lateinit var overlay: OverlayController

    @Volatile
    private var armedUntilMs: Long = 0

    @Volatile
    private var wakeBypassNext: Boolean = false

    @Volatile
    private var lastWakeAckAt: Long = 0

    @Volatile
    private var destroyed = false

    // ---- Fast partial-result execution -------------------------------------
    // The recognizer's *final* result waits for its silence endpoint, which
    // felt laggy for short commands ("open YouTube"). Instead, when the
    // partial transcript has been stable for a short debounce and already
    // forms a complete short command, we execute it right away and then
    // ignore the matching final result when it arrives a moment later.
    private val mainHandler = Handler(Looper.getMainLooper())

    @Volatile
    private var pendingPartialCommand: String? = null

    @Volatile
    private var lastFastExecutedText: String = ""

    @Volatile
    private var lastFastExecutedAtMs: Long = 0

    private val fastPartialRunnable = Runnable { flushPendingPartial() }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        instance = this
        destroyed = false

        // Must call startForeground quickly when started via startForegroundService.
        startForegroundWithNotification()

        val settings = SettingsStore.load(this)
        overlay = OverlayController(
            context = this,
            onPushToTalk = { pushToTalk() },
            onOpenApp = {
                val intent = Intent(this, MainActivity::class.java)
                    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP)
                startActivity(intent)
            }
        )
        speechEngine = SpeechEngine(this, this)
        speechEngine.languageTag = settings.languageTag

        bindBusToOverlay()

        AssistantBus.serviceRunning.value = true
        AssistantBus.setStatus(AssistantBus.Status.LISTENING)

        val micGranted = ContextCompat.checkSelfPermission(
            this, Manifest.permission.RECORD_AUDIO
        ) == PackageManager.PERMISSION_GRANTED
        if (!micGranted) {
            AssistantBus.heardText.value = "Microphone permission nahi hai — app kholo aur Allow karo."
            AssistantBus.setStatus(AssistantBus.Status.ERROR)
            stopSelf()
            return
        }
        // Warm the installed-apps cache in the background so the first
        // "open <app>" command afterwards launches instantly.
        ToolExecutor.warmAppCache(applicationContext)
        speechEngine.start()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        when (intent?.action) {
            ACTION_STOP -> {
                SettingsStore.setAutoListenOnOpen(this, false)
                stopSelf()
            }
            ACTION_PUSH_TO_TALK -> pushToTalk()
            ACTION_UPDATE_SETTINGS -> {
                val settings = SettingsStore.load(this)
                speechEngine.languageTag = settings.languageTag
                if (settings.overlayEnabled) overlay.start() else overlay.stop()
                refreshNotification()
                speechEngine.forceRestart()
            }
            ACTION_START, null -> {
                refreshNotification()
                if (::speechEngine.isInitialized) speechEngine.forceRestart()
            }
        }
        return START_STICKY
    }

    override fun onDestroy() {
        destroyed = true
        mainHandler.removeCallbacks(fastPartialRunnable)
        pendingPartialCommand = null
        if (::speechEngine.isInitialized) speechEngine.destroy()
        if (::overlay.isInitialized) overlay.stop()
        scope.cancel()
        AssistantBus.serviceRunning.value = false
        AssistantBus.isStreaming.value = false
        AssistantBus.setStatus(AssistantBus.Status.IDLE)
        if (instance === this) instance = null
        super.onDestroy()
    }

    // ---- Public controls (UI + overlay + notification buttons) ----------------

    /** Push-to-talk: next utterance is accepted without the wake word. */
    fun pushToTalk() {
        wakeBypassNext = true
        armedUntilMs = System.currentTimeMillis() + 20_000
        AssistantBus.heardText.value = "🎙️ Sun raha hoon… bolo"
        AssistantBus.setStatus(AssistantBus.Status.LISTENING)
        if (::speechEngine.isInitialized && !destroyed) speechEngine.forceRestart()
        overlayExpand()
    }

    /** Typed command from the app UI — acts exactly like a voice command. */
    fun processTypedCommand(text: String) {
        val clean = text.trim()
        if (clean.isEmpty()) return
        wakeBypassNext = true
        executeCommand(clean)
    }

    /**
     * Re-check the "draw over apps" permission and start the bubble/panel
     * if the user just granted it (e.g. after returning from Settings).
     * Called from the UI whenever the app resumes.
     */
    fun retryOverlay() {
        if (destroyed || !::overlay.isInitialized) return
        val settings = SettingsStore.load(this)
        if (settings.overlayEnabled && overlay.canDraw()) {
            if (!overlay.running) overlay.start()
        }
    }

    // ---- SpeechEngine.Listener ---------------------------------------------------

    override fun onPartial(text: String) {
        if (destroyed) return
        AssistantBus.heardText.value = text
        val settings = SettingsStore.load(this)
        val lower = text.trim().lowercase().trimEnd('.', '!', '?')
        val base = settings.assistantName.trim().lowercase()
        val names = mutableListOf(
            base,
            "hey $base",
            "hello $base",
            "hi $base",
            "ok $base",
            "okay $base",
            "listen $base",
            "sun $base",
            "suno $base",
            "yo $base"
        )
        if (base == "avi") {
            // Letter-by-letter and common mis-hearings of "Avi".
            names += listOf("avy", "a v i", "a-v-i", "hey avy", "hello avy", "listen avy", "hey a v i", "listen a v i")
        }
        // Instant ack when only the wake word has been said so far — this is
        // what makes it *feel* like it replies in milliseconds.
        if (lower in names) {
            val now = System.currentTimeMillis()
            if (now - lastWakeAckAt > 4_000) {
                lastWakeAckAt = now
                armedUntilMs = now + settings.followUpSeconds.coerceAtLeast(6) * 1000L
                AssistantBus.replyText.value =
                    "Yes? Sun raha hoon — bolo 😊"
                AssistantBus.pushAssistant("Yes? Sun raha hoon — bolo 😊")
                AssistantBus.lastLatencyMs.value = 12
                overlayExpand()
            }
        }
        val now = System.currentTimeMillis()
        val addressed = !settings.wakeWordRequired || now <= armedUntilMs || wakeBypassNext ||
            containsWakeWord(text, settings.assistantName)
        AssistantBus.setStatus(
            if (addressed) AssistantBus.Status.HEARD else AssistantBus.Status.LISTENING
        )
        if (addressed) maybeScheduleFastPartial(text, settings)
    }

    /**
     * If the partial transcript already forms a *complete short command*
     * (e.g. "open YouTube", "torch on karo", "tumhara naam kya hai"), wait a
     * short debounce for more speech; if nothing new arrives, execute now
     * instead of waiting for the recognizer's final result. The matching
     * final result is de-duplicated in [handleFinalUtterance].
     */
    private fun maybeScheduleFastPartial(
        rawPartial: String,
        settings: com.skydive.assistant.data.AssistantSettings
    ) {
        val (_, command) = splitWake(rawPartial, settings.assistantName)
        if (command.isBlank()) return
        val parsed = CommandRouter.match(command)
        if (parsed.action == CommandRouter.Action.UNKNOWN) return
        if (!isCompleteShortCommand(command, parsed)) return
        pendingPartialCommand = command
        mainHandler.removeCallbacks(fastPartialRunnable)
        mainHandler.postDelayed(fastPartialRunnable, FAST_PARTIAL_DEBOUNCE_MS)
    }

    private fun flushPendingPartial() {
        if (destroyed) return
        val command = pendingPartialCommand ?: return
        pendingPartialCommand = null
        // Re-validate at flush time (router is pure/local, so this is cheap).
        val parsed = CommandRouter.match(command)
        if (parsed.action == CommandRouter.Action.UNKNOWN) return
        if (!isCompleteShortCommand(command, parsed)) return
        lastFastExecutedText = normalizeForCompare(command)
        lastFastExecutedAtMs = System.currentTimeMillis()
        wakeBypassNext = false
        executeCommand(command)
    }

    /**
     * Conservative completeness check for partial execution. Only short,
     * syntactically finished commands qualify — longer/free-form requests
     * (messages, calls with names, searches) wait for the final result so
     * arguments are never cut off mid-sentence.
     */
    private fun isCompleteShortCommand(
        command: String,
        parsed: CommandRouter.Parsed
    ): Boolean {
        val text = command.trim().lowercase().trimEnd('.', '!', '?')
        val words = text.split(Regex("\\s+")).filter { it.isNotBlank() }
        if (words.isEmpty() || words.size > 6) return false
        val last = words.last().trimEnd('.', '!', '?', ',')
        // Trailing filler/continuation words mean the user is probably
        // still speaking ("…open YouTube and…", "…call karo mummy ko…").
        if (last in setOf(
                "and", "or", "to", "for", "ko", "par", "pe", "ka", "ki", "ke",
                "aur", "phir", "bhi", "wala", "wali", "search", "message"
            )
        ) {
            return false
        }
        return when (parsed.action) {
            // "open YouTube" / "WhatsApp kholo" / "Play Store kholo"
            CommandRouter.Action.OPEN_APP ->
                Regex("^(open|kholo|launch)\\s+.+$").containsMatchIn(text) ||
                    Regex("^.+\\s+(kholo|khol do|open karo)$").containsMatchIn(text)
            // "torch on karo" / "flashlight off" — state word already spoken
            CommandRouter.Action.FLASHLIGHT ->
                Regex("(\\bon\\b|\\boff\\b|jalao|band karo|chalu)").containsMatchIn(text)
            CommandRouter.Action.ASSISTANT_NAME,
            CommandRouter.Action.WHO_ARE_YOU,
            CommandRouter.Action.HOW_ARE_YOU,
            CommandRouter.Action.TIME,
            CommandRouter.Action.DATE,
            CommandRouter.Action.BATTERY ->
                last in setOf("hai", "name", "naam", "ho", "time", "date", "battery", "baje", "taareekh", "tareekh")
            CommandRouter.Action.HOME ->
                text in setOf("home", "go home", "home screen", "ghar jao")
            CommandRouter.Action.BACK ->
                text in setOf("back", "go back", "wapas jao", "peeche jao")
            CommandRouter.Action.RECENTS,
            CommandRouter.Action.SCREENSHOT,
            CommandRouter.Action.CAMERA,
            CommandRouter.Action.LOCK_SCREEN ->
                // Single-purpose commands: the keyword itself completes them.
                words.size <= 4
            CommandRouter.Action.VOLUME_UP,
            CommandRouter.Action.VOLUME_DOWN,
            CommandRouter.Action.VOLUME_MUTE,
            CommandRouter.Action.VOLUME_MAX,
            CommandRouter.Action.VOLUME_MIN,
            CommandRouter.Action.BRIGHTNESS_UP,
            CommandRouter.Action.BRIGHTNESS_DOWN ->
                last in setOf("badhao", "karo", "up", "down", "neeche", "upar", "kam", "zyada", "mute", "full", "max", "min")
            CommandRouter.Action.WIFI_ON,
            CommandRouter.Action.WIFI_OFF,
            CommandRouter.Action.BLUETOOTH_ON,
            CommandRouter.Action.BLUETOOTH_OFF ->
                text.contains("wifi") || text.contains("bluetooth")
            else -> false
        }
    }

    private fun normalizeForCompare(s: String): String =
        s.trim().lowercase().trimEnd('.', '!', '?').replace(Regex("\\s+"), " ")

    override fun onFinal(text: String) {
        if (destroyed) return
        handleFinalUtterance(text)
    }

    override fun onSpeechActive(active: Boolean) {
        if (!active) return
        val cur = AssistantBus.status.value
        if (cur == AssistantBus.Status.IDLE || cur == AssistantBus.Status.ERROR) {
            AssistantBus.setStatus(AssistantBus.Status.LISTENING)
        }
    }

    override fun onEngineError(code: Int) {
        if (destroyed) return
        // Most errors (no-match, timeout) are normal in an always-on loop and
        // the engine restarts itself. Only surface persistent trouble.
        if (code == SpeechEngineErrorHint.CLIENT) {
            AssistantBus.heardText.value =
                "Speech recognition is phone me available nahi hai lagta hai. Google app update karo, ya neeche type karke command bhejo."
        }
        if (AssistantBus.status.value == AssistantBus.Status.ERROR) {
            AssistantBus.setStatus(AssistantBus.Status.LISTENING)
        }
    }

    // ---- Wake word ----------------------------------------------------------------

    /**
     * Wake-word regex for [name]. For "Avi" it also accepts the forms people
     * actually say / the recognizer produces: "A-V-I", "A V I", "Avy".
     * ("Listen Avi", "hello Avi" etc. are handled by greeting stripping in
     * [splitWake] plus the instant-ack list in [onPartial].)
     */
    private fun wakeRegex(name: String): Regex {
        val escaped = Regex.escape(name.trim().lowercase())
        val alternatives = if (name.equals("avi", ignoreCase = true)) {
            "avi|avy|a\\s+v\\s+i|a-v-i"
        } else {
            escaped
        }
        return Regex("\\b(?:" + alternatives + ")\\b")
    }

    private fun containsWakeWord(text: String, name: String): Boolean {
        if (name.isBlank()) return false
        return wakeRegex(name).containsMatchIn(text.lowercase())
    }

    /**
     * Split "Hey Avi, torch on karo" into (wakeFound=true, "torch on karo").
     * Also handles greetings before the name ("listen Avi, …", "hello Avi, …")
     * and the name at the end: "tumhara naam kya hai Avi".
     */
    private fun splitWake(raw: String, name: String): Pair<Boolean, String> {
        val lower = raw.lowercase()
        val match = if (name.isBlank()) null else wakeRegex(name).find(lower)
        if (match == null) return false to raw.trim()

        val after = raw.substring(match.range.last + 1)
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

    private fun handleFinalUtterance(raw: String) {
        // A final result supersedes any pending fast-partial execution.
        mainHandler.removeCallbacks(fastPartialRunnable)
        pendingPartialCommand = null
        val settings = SettingsStore.load(this)
        val (wakeFound, command) = splitWake(raw, settings.assistantName)
        val now = System.currentTimeMillis()
        val bypass = wakeBypassNext
        wakeBypassNext = false

        val addressed = !settings.wakeWordRequired || wakeFound || bypass ||
            now <= armedUntilMs
        if (!addressed) {
            // Not for us (TV, other people…). Show what was heard, do nothing.
            AssistantBus.heardText.value = raw
            AssistantBus.setStatus(AssistantBus.Status.LISTENING)
            return
        }
        if (command.isBlank()) {
            // Only the wake word was said ("Hey Nova").
            val ack = "Yes? Sun raha hoon — bolo 😊"
            AssistantBus.replyText.value = ack
            AssistantBus.pushAssistant(ack)
            AssistantBus.lastLatencyMs.value = 8
            armedUntilMs = now + settings.followUpSeconds.coerceAtLeast(6) * 1000L
            AssistantBus.setStatus(AssistantBus.Status.LISTENING)
            overlayExpand()
            return
        }
        // De-duplicate: this exact command already fired from a partial
        // result a moment ago (fast path). Don't run it twice.
        val normalized = normalizeForCompare(command)
        if (normalized == lastFastExecutedText &&
            now - lastFastExecutedAtMs < 5_000
        ) {
            armedUntilMs = now + settings.followUpSeconds.coerceAtLeast(4) * 1000L
            AssistantBus.setStatus(AssistantBus.Status.LISTENING)
            return
        }
        executeCommand(command)
    }

    // ---- Command execution -------------------------------------------------------------

    private fun executeCommand(command: String) {
        val startedAt = System.nanoTime()
        // Capture AI history BEFORE pushing this turn (AiClient appends it).
        val aiHistory = AssistantBus.recentTurns(10)

        AssistantBus.pushUser(command)
        AssistantBus.heardText.value = command
        AssistantBus.resetReply()
        AssistantBus.setStatus(AssistantBus.Status.THINKING)

        val parsed = CommandRouter.match(command)
        if (parsed.action != CommandRouter.Action.UNKNOWN) {
            val result = ToolExecutor.execute(applicationContext, parsed)
            val elapsedMs = (System.nanoTime() - startedAt) / 1_000_000
            finishWithReply(result, elapsedMs)
            refreshFollowUpWindow(parsed.action)
            return
        }

        // Unknown locally → AI (if configured).
        val fresh = SettingsStore.load(this)
        if (!fresh.hasAnyAiKey()) {
            val elapsedMs = (System.nanoTime() - startedAt) / 1_000_000
            finishWithReply(
                "Ye phone command maine pehchana nahi. \"Help\" bolke dekho kya-kya kar sakta hoon, " +
                    "ya Settings me Priority‑1 OpenAI ya Priority‑2 Gemini API key daal do to main padhe-likhe sawalon ke jawab bhi dunga. " +
                    "(Bina key ke bhi saare phone commands chalte hain ⚡)",
                elapsedMs
            )
            refreshFollowUpWindow(CommandRouter.Action.UNKNOWN)
            return
        }
        streamAiAnswer(command, aiHistory, fresh, startedAt)
    }

    private fun refreshFollowUpWindow(action: CommandRouter.Action) {
        val settings = SettingsStore.load(this)
        armedUntilMs = if (action == CommandRouter.Action.SLEEP) 0L
        else System.currentTimeMillis() + settings.followUpSeconds.coerceAtLeast(4) * 1000L
    }

    private fun finishWithReply(text: String, latencyMs: Long) {
        AssistantBus.replyText.value = text
        AssistantBus.pushAssistant(text)
        AssistantBus.lastLatencyMs.value = latencyMs.coerceAtLeast(1)
        AssistantBus.isStreaming.value = false
        AssistantBus.setStatus(AssistantBus.Status.LISTENING)
        overlayExpand()
    }

    private fun streamAiAnswer(
        command: String,
        history: List<Pair<String, String>>,
        settings: com.skydive.assistant.data.AssistantSettings,
        startedAtNanos: Long
    ) {
        val full = StringBuilder()
        var firstTokenMs = -1L
        var completed = false

        AiClient(settings).streamChat(history, command, object : AiClient.StreamCallback {
            override fun onToken(token: String) {
                if (destroyed) return
                synchronized(full) { full.append(token) }
                if (firstTokenMs < 0L) {
                    firstTokenMs = (System.nanoTime() - startedAtNanos) / 1_000_000
                    AssistantBus.lastLatencyMs.value = firstTokenMs.coerceAtLeast(1)
                }
                val current = synchronized(full) { full.toString() }
                AssistantBus.isStreaming.value = true
                AssistantBus.setStatus(AssistantBus.Status.REPLYING)
                // Hide the ACTION: protocol line from the screen while it streams.
                AssistantBus.replyText.value =
                    if (current.trimStart().startsWith("ACTION:")) "" else current
                overlayExpand()
            }

            override fun onComplete(fullText: String) {
                if (destroyed || completed) return
                completed = true
                val totalMs = (System.nanoTime() - startedAtNanos) / 1_000_000
                val trimmed = fullText.trim()
                if (trimmed.startsWith("ACTION:")) {
                    val result = executeAiAction(trimmed)
                    // Show the action result (and tiny latency note handled by UI).
                    AssistantBus.lastLatencyMs.value =
                        (if (firstTokenMs >= 0) firstTokenMs else totalMs).coerceAtLeast(1)
                    finishWithReply(result, AssistantBus.lastLatencyMs.value)
                } else {
                    finishWithReply(
                        fullText.trim(),
                        if (firstTokenMs >= 0) firstTokenMs else totalMs
                    )
                }
                refreshFollowUpWindow(CommandRouter.Action.UNKNOWN)
            }

            override fun onError(message: String) {
                if (destroyed || completed) return
                completed = true
                val totalMs = (System.nanoTime() - startedAtNanos) / 1_000_000
                finishWithReply(message, totalMs)
                refreshFollowUpWindow(CommandRouter.Action.UNKNOWN)
            }
        })
    }

    /** Parse `ACTION:<token>:<arg>:<arg2>` from the model and run it locally. */
    private fun executeAiAction(line: String): String {
        val body = line.removePrefix("ACTION:").trim()
        val firstColon = body.indexOf(':')
        if (firstColon <= 0) return "AI ne kuch karne ko kaha, lekin main samajh nahi paya. Dobara bolo."
        val token = body.substring(0, firstColon).trim()
        val rest = body.substring(firstColon + 1).trim()
        val action = CommandRouter.actionFromToken(token)
            ?: return "AI wala action ($token) main abhi nahi kar sakta. \"Help\" bolke dekho."
        val (arg, arg2) = when (token.lowercase()) {
            "alarm" -> rest to ""                       // keep "7:30" intact
            "sms", "whatsapp" -> {
                val c = rest.indexOf(':')
                if (c > 0) rest.substring(0, c).trim() to rest.substring(c + 1).trim()
                else rest to ""
            }
            else -> rest to ""
        }
        return ToolExecutor.execute(
            applicationContext,
            CommandRouter.Parsed(action, arg, arg2)
        )
    }

    // ---- Bus → overlay plumbing -----------------------------------------------------------

    private fun bindBusToOverlay() {
        scope.launch {
            AssistantBus.status.collectLatest { status ->
                val settings = SettingsStore.load(applicationContext)
                if (settings.overlayEnabled && ::overlay.isInitialized) {
                    if (!overlay.running) overlay.start()
                    overlay.updateStatus(status, settings.assistantName)
                }
            }
        }
        scope.launch {
            AssistantBus.heardText.collectLatest { text ->
                if (::overlay.isInitialized && overlay.running) overlay.updateHeard(text)
            }
        }
        scope.launch {
            AssistantBus.replyText.collectLatest { text ->
                if (::overlay.isInitialized && overlay.running) {
                    overlay.updateReply(text)
                    if (text.isNotBlank()) overlay.expandPanel()
                }
            }
        }
    }

    private fun overlayExpand() {
        if (!::overlay.isInitialized) return
        val settings = SettingsStore.load(this)
        if (settings.overlayEnabled) {
            if (!overlay.running) overlay.start()
            overlay.expandPanel()
        }
    }

    // ---- Foreground notification ---------------------------------------------------------------

    private fun startForegroundWithNotification() {
        createChannel()
        val notification = buildNotification()
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                startForeground(
                    NOTIFICATION_ID, notification,
                    ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE
                )
            } else {
                startForeground(NOTIFICATION_ID, notification)
            }
        } catch (_: Exception) {
            try {
                startForeground(NOTIFICATION_ID, notification)
            } catch (_: Exception) {
            }
        }
    }

    private fun refreshNotification() {
        try {
            val nm = getSystemService(NotificationManager::class.java)
            nm?.notify(NOTIFICATION_ID, buildNotification())
        } catch (_: Exception) {
        }
    }

    private fun createChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val channel = NotificationChannel(
                CHANNEL_ID,
                getString(R.string.assistant_service_channel),
                NotificationManager.IMPORTANCE_LOW
            ).apply {
                description = "Skydive ke sunne ki sthiti"
                setShowBadge(false)
            }
            val nm = getSystemService(NotificationManager::class.java)
            nm?.createNotificationChannel(channel)
        }
    }

    private fun buildNotification(): android.app.Notification {
        val settings = SettingsStore.load(this)
        val name = settings.assistantName
        val openIntent = PendingIntent.getActivity(
            this, 100,
            Intent(this, MainActivity::class.java)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        val talkIntent = PendingIntent.getService(
            this, 101,
            Intent(this, AssistantService::class.java).setAction(ACTION_PUSH_TO_TALK),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        val stopIntent = PendingIntent.getService(
            this, 102,
            Intent(this, AssistantService::class.java).setAction(ACTION_STOP),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        return NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_stat_mic)
            .setContentTitle(getString(R.string.assistant_service_title))
            .setContentText("\"Hey $name\" bolo, ya Push-to-talk dabao")
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setContentIntent(openIntent)
            .addAction(0, "🎙️ Bolna hai", talkIntent)
            .addAction(0, "Band karo", stopIntent)
            .build()
    }

    /** Error code constants mirrored here to avoid import confusion. */
    private object SpeechEngineErrorHint {
        const val CLIENT = 1 // SpeechRecognizer.ERROR_CLIENT
    }

    companion object {
        const val ACTION_START = "com.skydive.assistant.START"
        const val ACTION_STOP = "com.skydive.assistant.STOP"
        const val ACTION_PUSH_TO_TALK = "com.skydive.assistant.PUSH_TO_TALK"
        const val ACTION_UPDATE_SETTINGS = "com.skydive.assistant.UPDATE_SETTINGS"

        private const val CHANNEL_ID = "skydive_assistant"
        private const val NOTIFICATION_ID = 42

        /** Silence after the last partial before a complete short command fires. */
        private const val FAST_PARTIAL_DEBOUNCE_MS = 180L

        @Volatile
        var instance: AssistantService? = null
            private set

        fun start(context: Context) {
            // Listening requested: stay enabled across app closes/reopens
            // until the user explicitly taps Stop.
            SettingsStore.setAutoListenOnOpen(context, true)
            val intent = Intent(context, AssistantService::class.java).setAction(ACTION_START)
            ContextCompat.startForegroundService(context, intent)
        }

        fun stop(context: Context) {
            SettingsStore.setAutoListenOnOpen(context, false)
            val intent = Intent(context, AssistantService::class.java).setAction(ACTION_STOP)
            try {
                context.startService(intent)
            } catch (_: Exception) {
            }
            context.stopService(Intent(context, AssistantService::class.java))
        }

        fun pushToTalk(context: Context) {
            val running = instance
            if (running != null) {
                running.pushToTalk()
            } else {
                start(context)
                // Service will start listening; the press also arms follow-up once up.
                instance?.pushToTalk()
            }
        }

        fun notifySettingsChanged(context: Context) {
            val intent = Intent(context, AssistantService::class.java)
                .setAction(ACTION_UPDATE_SETTINGS)
            try {
                context.startService(intent)
            } catch (_: Exception) {
                // Service not running — nothing to update.
            }
        }
    }
}
