package com.skydive.assistant.service

import com.skydive.assistant.brain.WakeWords.containsWakeWord
import com.skydive.assistant.brain.WakeWords.splitWake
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
import com.skydive.assistant.brain.CommandSession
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
        speechEngine.configureOffline(settings.offlineOnly)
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
        if (!speechEngine.offlineOnly || Build.VERSION.SDK_INT >= 31) speechEngine.start()
        else onEngineError(13)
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
                speechEngine.configureOffline(settings.offlineOnly)
                speechEngine.languageTag = settings.languageTag
                if (settings.overlayEnabled) overlay.start() else overlay.stop()
                refreshNotification()
                speechEngine.forceRestart()
            }
            ACTION_START, null -> {
                refreshNotification()
                if (::speechEngine.isInitialized && !AssistantBus.serviceRunning.value) speechEngine.forceRestart()
            }
        }
        return if (intent?.action == ACTION_STOP) START_NOT_STICKY else START_STICKY
    }

    override fun onDestroy() {
        destroyed = true
        CommandSession.cancel()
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
        CommandSession.run(applicationContext, clean) { if (!destroyed) overlayExpand() }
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
        if (lower in names || (splitWake(text, settings.assistantName) == (true to ""))) {
            val now = System.currentTimeMillis()
            if (now - lastWakeAckAt > 4_000) {
                lastWakeAckAt = now
                armedUntilMs = now + settings.followUpSeconds.coerceAtLeast(6) * 1000L
                AssistantBus.replyText.value =
                    "Yes? Sun raha hoon — bolo 😊"
                AssistantBus.pushAssistant("Yes? Sun raha hoon — bolo 😊")
                AssistantBus.lastLatencyMs.value = 0L
                overlayExpand()
            }
        }
        val now = System.currentTimeMillis()
        val addressed = !settings.wakeWordRequired || now <= armedUntilMs ||
            containsWakeWord(text, settings.assistantName)
        if (addressed) AssistantBus.heardText.value = text
        if (!AssistantBus.isStreaming.value) AssistantBus.setStatus(
            if (addressed) AssistantBus.Status.HEARD else AssistantBus.Status.LISTENING
        )
        mainHandler.removeCallbacks(fastPartialRunnable)
        pendingPartialCommand = null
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
        if (normalizeForCompare(command) == lastFastExecutedText &&
            System.currentTimeMillis() - lastFastExecutedAtMs < 5000) return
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
        handleFinalUtterance(text.trim())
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
        mainHandler.removeCallbacks(fastPartialRunnable)
        pendingPartialCommand = null
        if (code in 12..13 && speechEngine.offlineOnly) {
            AssistantBus.replyText.value = "Offline speech unavailable. Install a language pack or disable On-device speech in Settings."
            SettingsStore.setAutoListenOnOpen(this, false)
            stopSelf()
            return
        }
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

    private fun handleFinalUtterance(raw: String) {
        // A final result supersedes any pending fast-partial execution.
        mainHandler.removeCallbacks(fastPartialRunnable)
        pendingPartialCommand = null
        val settings = SettingsStore.load(this)
        val (wakeFound, command) = splitWake(raw, settings.assistantName)
        val now = System.currentTimeMillis()
        val bypass = wakeBypassNext && now <= armedUntilMs
        wakeBypassNext = false

        val addressed = !settings.wakeWordRequired || wakeFound || bypass ||
            now <= armedUntilMs
        if (!addressed) {
            // Not for us (TV, other people…). Show what was heard, do nothing.
            if (!AssistantBus.isStreaming.value) AssistantBus.setStatus(AssistantBus.Status.LISTENING)
            return
        }
        if (command.isBlank()) {
            // Only the wake word was said ("Hey Nova").
            val ack = "Yes? Sun raha hoon — bolo 😊"
            AssistantBus.replyText.value = ack
            if (now - lastWakeAckAt > 4000) AssistantBus.pushAssistant(ack)
            lastWakeAckAt = now
            AssistantBus.lastLatencyMs.value = 0L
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
            lastFastExecutedText = ""
            armedUntilMs = now + settings.followUpSeconds.coerceAtLeast(4) * 1000L
            AssistantBus.setStatus(AssistantBus.Status.LISTENING)
            return
        }
        executeCommand(command)
    }

    // ---- Command execution -------------------------------------------------------------

    private fun executeCommand(command: String) {
        CommandSession.run(applicationContext, command) { action ->
            if (!destroyed) {
                refreshFollowUpWindow(action)
                overlayExpand()
            }
        }
    }

    private fun refreshFollowUpWindow(action: CommandRouter.Action) {
        val settings = SettingsStore.load(this)
        armedUntilMs = if (action == CommandRouter.Action.SLEEP) 0L
        else System.currentTimeMillis() + settings.followUpSeconds.coerceAtLeast(4) * 1000L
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
                description = "AVI ke sunne ki sthiti"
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
        const val CLIENT = android.speech.SpeechRecognizer.ERROR_CLIENT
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
            context.getSystemService(NotificationManager::class.java)?.cancel(7601)
            SettingsStore.setAutoListenOnOpen(context, true)
            val intent = Intent(context, AssistantService::class.java).setAction(ACTION_START)
            ContextCompat.startForegroundService(context, intent)
        }

        fun stop(context: Context) {
            SettingsStore.setAutoListenOnOpen(context, false)
            context.getSystemService(NotificationManager::class.java)?.cancel(7601)
            context.stopService(Intent(context, AssistantService::class.java))
        }

        fun pushToTalk(context: Context) {
            val running = instance
            if (running != null) {
                running.pushToTalk()
            } else {
                ContextCompat.startForegroundService(context, Intent(context, AssistantService::class.java).setAction(ACTION_PUSH_TO_TALK))
            }
        }

        fun notifySettingsChanged(context: Context) {
            if (instance == null) return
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
