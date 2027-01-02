package com.skydive.assistant.service

import com.skydive.assistant.brain.WakeWords.containsWakeWord
import com.skydive.assistant.brain.WakeWords.splitWake
import com.skydive.assistant.speech.Health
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

    private val mainHandler = Handler(Looper.getMainLooper())
    private val wake by lazy { com.skydive.assistant.speech.NovaWake(applicationContext) }
    private var activeSettings:com.skydive.assistant.data.AssistantSettings?=null
    private var light=false
    private var waiting=false
    private val returnToWake=Runnable { if (!destroyed && light && !waiting) waitForNova() }
    private fun keepActive(ms:Long=14000L) {
        mainHandler.removeCallbacks(returnToWake)
        if(light) mainHandler.postDelayed(returnToWake,ms)
    }
    private var retries=0
    private val retryWake=Runnable { if(!destroyed && waiting && light) waitForNova() }
    private fun configureWake() {
        mainHandler.removeCallbacks(retryWake)
        mainHandler.removeCallbacks(returnToWake)
        retries=0
        Health.fallback=false
        wake.stop()
        waiting=false
        discardSpeech()
        val s=SettingsStore.load(this)
        activeSettings=s.copy(geminiApiKey="",openAiApiKey="",apiKey="")
        light=SettingsStore.prefs(this).getBoolean("liteWake",true) && s.assistantName.equals("Nova",true) && s.wakeWordRequired
        if(light) waitForNova() else {
            AssistantBus.engine.value="Android speech"
            wake.afterRelease { if(!destroyed && !waiting) {wake.releaseIdle();speechEngine.forceRestart()} }
        }
    }
    private fun waitForNova() {
        mainHandler.removeCallbacks(retryWake)
        mainHandler.removeCallbacks(returnToWake)
        waiting=true
        speechEngine.stop()
        discardSpeech()
        AssistantBus.level.value=0f
        AssistantBus.engine.value="Offline wake · say Nova"
        AssistantBus.setStatus(AssistantBus.Status.LISTENING)
        wake.listen { detected ->
            if(destroyed) return@listen
            waiting=false
            if(!detected && retries<3){
                waiting=true
                Health.retries++
                AssistantBus.engine.value="Retrying wake microphone…"
                mainHandler.postDelayed(retryWake,Health.retryDelay(++retries))
                return@listen
            }
            retries=0
            if(!detected) {
                Health.fallback=true
                wake.releaseIdle()
                light=false
                AssistantBus.engine.value="Android speech"
                AssistantBus.replyText.value="Local wake unavailable. Using Android recognition."
                speechEngine.start()
            } else {
                Health.detected(android.os.SystemClock.elapsedRealtime())
                standby=false
                refreshNotification()
                armedUntilMs=System.currentTimeMillis()+14000
                AssistantBus.engine.value="Opening microphone…"
                AssistantBus.replyText.value="Nova heard you. Wait for Speak now."
                AssistantBus.heardText.value="Nova"
                AssistantBus.setStatus(AssistantBus.Status.HEARD)
                overlayExpand()
                speechEngine.start()
                keepActive()
            }
        }
    }

    private var standby=false
    private var buffered = ""
    private var pending: Runnable? = null
    private var heardWake = false
    private fun discardSpeech() {
        pending?.let { mainHandler.removeCallbacks(it) }
        pending = null
        buffered = ""
        heardWake = false
        armedUntilMs = 0L
    }
    private fun cancelTask() {
        com.skydive.assistant.brain.ToolDesk.close()
        com.skydive.assistant.brain.MyNova.stop()
        discardSpeech()
        CommandSession.cancel()
        AssistantBus.resetReply()
        AssistantBus.setStatus(AssistantBus.Status.LISTENING)
    }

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
            onCancel = { cancelTask() },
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
        if (!speechEngine.offlineOnly || Build.VERSION.SDK_INT >= 31) configureWake()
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
                if (!standby && settings.overlayEnabled) overlay.start() else overlay.stop()
                refreshNotification()
                configureWake()
            }
            ACTION_START, null -> {
                refreshNotification()
                if (::speechEngine.isInitialized && !AssistantBus.serviceRunning.value) speechEngine.forceRestart()
            }
        }
        return if (intent?.action == ACTION_STOP) START_NOT_STICKY else START_STICKY
    }

    override fun onTrimMemory(level:Int){
        super.onTrimMemory(level)
        com.skydive.assistant.data.KeyVault.reset()
        com.skydive.assistant.brain.ToolExecutor.releaseCache()
    }

    override fun onDestroy() {
        discardSpeech()
        destroyed = true
        mainHandler.removeCallbacks(returnToWake)
        mainHandler.removeCallbacks(retryWake)
        wake.close()
        com.skydive.assistant.brain.MyNova.stop()
        com.skydive.assistant.brain.VoiceExtras.stopTimer()
        AssistantBus.engine.value=""
        CommandSession.cancel()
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
        discardSpeech()
        standby=false
        mainHandler.removeCallbacks(retryWake)
        wake.stop()
        waiting=false
        keepActive(20000)
        wakeBypassNext = true
        AssistantBus.setStatus(AssistantBus.Status.HEARD)
        armedUntilMs = System.currentTimeMillis() + 20_000
        AssistantBus.heardText.value = "🎙️ Sun raha hoon… bolo"
        AssistantBus.setStatus(AssistantBus.Status.LISTENING)
        if (::speechEngine.isInitialized && !destroyed) wake.afterRelease { if(!destroyed && !waiting) speechEngine.forceRestart() }
        overlayExpand()
    }

    /** Typed command from the app UI — acts exactly like a voice command. */
    fun processTypedCommand(text: String) {
        val clean = text.trim()
        if (clean.isEmpty()) return
        discardSpeech()
        executeCommand(splitWake(clean,SettingsStore.load(this).assistantName).second)
    }

    /**
     * Re-check the "draw over apps" permission and start the bubble/panel
     * if the user just granted it (e.g. after returning from Settings).
     * Called from the UI whenever the app resumes.
     */
    fun retryOverlay() {
        if (destroyed || !::overlay.isInitialized) return
        val settings = SettingsStore.load(this)
        if (!standby && settings.overlayEnabled && overlay.canDraw()) {
            if (!overlay.running) overlay.start()
        }
    }

    // ---- SpeechEngine.Listener ---------------------------------------------------

    override fun onPartial(text: String) {
        if (destroyed) return
        val settings = activeSettings ?: SettingsStore.load(this)
        keepActive()
        val (wake, _) = splitWake(text.trim(), settings.assistantName)
        val now = System.currentTimeMillis()
        if(standby && !wake) return
        if(wake && standby) { standby=false; refreshNotification() }
        if (!wake && !heardWake && buffered.isBlank() && settings.wakeWordRequired && now > armedUntilMs) return
        if (wake && !heardWake && !CommandSession.canConfirm()) {
            heardWake = true
            armedUntilMs = now + 12000
            AssistantBus.replyText.value = "Yes? Sun raha hoon…"
            AssistantBus.lastLatencyMs.value = 0L
        }
        deferBuffered()
        AssistantBus.heardText.value = (buffered + " " + text).trim()
        AssistantBus.setStatus(AssistantBus.Status.HEARD)
        overlayExpand()
    }

    override fun onFinal(text: String) {
        if (destroyed) return
        val settings = activeSettings ?: SettingsStore.load(this)
        keepActive()
        val (wake, tail) = splitWake(text.trim(), settings.assistantName)
        val now = System.currentTimeMillis()
        if(standby && !wake) return
        if(wake && standby) { standby=false; refreshNotification() }
        if (!wake && !heardWake && settings.wakeWordRequired && buffered.isEmpty() && now > armedUntilMs) return
        if (tail.isBlank() && buffered.isNotEmpty()) { deferBuffered(); return }
        heardWake = false
        pending?.let { mainHandler.removeCallbacks(it) }
        if (tail.isBlank()) {
            discardSpeech()
            AssistantBus.replyText.value = "Yes? Sun raha hoon…"
            AssistantBus.heardText.value = text
            AssistantBus.lastLatencyMs.value = 0L
            AssistantBus.setStatus(AssistantBus.Status.HEARD)
            armedUntilMs = now + settings.followUpSeconds.coerceAtLeast(12) * 1000L
            overlayExpand()
            return
        }
        if (tail.lowercase().trimEnd('.','!') in setOf("stop","stop now","cancel everything","stop immediately","cancel","cancel karo","isko cancel karo","never mind","ruk jao")) {
            if(tail.startsWith("cancel everything",true)) com.skydive.assistant.brain.VoiceExtras.stopTimer()
            cancelTask()
            AssistantBus.replyText.value = "Cancelled."
            return
        }
        buffered = (buffered + " " + tail).trim()
        AssistantBus.heardText.value = buffered
        AssistantBus.setStatus(AssistantBus.Status.HEARD)
        overlayExpand()
        val waitMs = when {
            com.skydive.assistant.brain.NovaPlan.continuation(buffered) -> 1700L
            Regex("(?i)^(wait|continue|confirm|send it|bhej do|haan confirm)[.!]?$").matches(buffered) -> 60L
            Regex("(?i).*(whats\\s*app|metrolist|chrome|youtube|message|search for).*").matches(buffered) -> 1050L
            Regex("(?i)^(open|launch) .+|^.+ (kholo|khol do)$").matches(buffered) -> 750L
            else -> 100L
        }
        pending = Runnable {
            val command = buffered
            buffered = ""
            pending = null
            if (!destroyed && command.isNotBlank()) {
                if (com.skydive.assistant.brain.NovaPlan.continuation(command)) {
                    AssistantBus.replyText.value = "What should I do next? Please repeat the complete request."
                    AssistantBus.setStatus(AssistantBus.Status.LISTENING)
                } else executeCommand(command)
            }
        }.also { mainHandler.postDelayed(it, waitMs) }
    }

    private fun deferBuffered() {
        pending?.let {
            mainHandler.removeCallbacks(it)
            mainHandler.postDelayed(it, 4500L)
        }
    }
    override fun onSpeechActive(active: Boolean) {
        if(active) { keepActive(24000); deferBuffered() }
    }

    override fun onEngineError(code: Int) {
        if (destroyed) return
        if (heardWake) {
            heardWake=false
            armedUntilMs=System.currentTimeMillis()+12000L
        }
        pending?.let {
            mainHandler.removeCallbacks(it)
            mainHandler.postDelayed(it,1100L)
        }
        if(code==9 || code in 12..13) {
            speechEngine.stop()
            AssistantBus.replyText.value = if(code==9) "Allow microphone access to resume." else "Speech language unavailable. Check language and offline packs."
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

    private fun executeCommand(command: String) {
        val power = com.skydive.assistant.brain.NovaPlan.power(command)
        if (power.isNotEmpty()) {
            standby = power == "standby"
            discardSpeech()
            wakeBypassNext=false
            CommandSession.clear()
            if(!standby) com.skydive.assistant.brain.VoiceExtras.stopTimer()
            overlay.stop()
            if (standby) {
                if(light) waitForNova()
                refreshNotification()
            } else {
                destroyed=true
                speechEngine.stop()
                SettingsStore.setAutoListenOnOpen(this,false)
                com.skydive.assistant.notifications.NotificationCache.clear()
                stopForeground(STOP_FOREGROUND_REMOVE)
                stopSelf()
            }
            getSystemService(android.app.ActivityManager::class.java)?.appTasks?.forEach { it.finishAndRemoveTask() }
            return
        }
        CommandSession.run(applicationContext, command) { action ->
            if (!destroyed) {
                refreshFollowUpWindow(action)
                overlayExpand()
            }
        }
    }

    private fun refreshFollowUpWindow(action: CommandRouter.Action) {
        val settings = SettingsStore.load(this)
        if(CommandSession.canConfirm() || com.skydive.assistant.brain.MyNova.teaching()) {
            if(waiting) {
                wake.stop()
                waiting=false
                mainHandler.removeCallbacks(retryWake)
                wake.afterRelease { if(!destroyed && !waiting) speechEngine.start() }
            }
            armedUntilMs=System.currentTimeMillis()+20000L
            if(!waiting) keepActive(20500)
            return
        }
        val seconds=Health.silence(SettingsStore.prefs(this).getBoolean("eco",false),settings.followUpSeconds)
        if(!waiting) keepActive(seconds*1000L)
        armedUntilMs = if (action == CommandRouter.Action.SLEEP) 0L
        else System.currentTimeMillis() + seconds * 1000L
    }

    // ---- Bus → overlay plumbing -----------------------------------------------------------

    private fun bindBusToOverlay() {
        scope.launch {
            AssistantBus.status.collectLatest { status ->
                val settings = SettingsStore.load(applicationContext)
                if (!destroyed && !standby && settings.overlayEnabled && ::overlay.isInitialized) {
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
            var hadText = false
            AssistantBus.replyText.collectLatest { text ->
                if (::overlay.isInitialized && overlay.running) {
                    overlay.updateReply(text)
                    if (text.isNotBlank() && !hadText) overlay.expandPanel()
                }
                hadText = text.isNotBlank()
            }
        }
    }

    fun captureMode(on:Boolean) {
        if(::overlay.isInitialized) overlay.captureMode(on)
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
                description = "NOVA ke sunne ki sthiti"
                setSound(null,null)
                enableVibration(false)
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
            .setContentTitle(if(standby) "Nova standby · microphone active" else getString(R.string.assistant_service_title))
            .setContentText("\"Hey $name\" bolo, ya Push-to-talk dabao")
            .setSilent(true)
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
