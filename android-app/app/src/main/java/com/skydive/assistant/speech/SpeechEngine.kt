package com.skydive.assistant.speech

import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import com.skydive.assistant.data.AssistantSettings

/**
 * Endless listening loop around Android's SpeechRecognizer.
 *
 * The recognizer stops by itself after every utterance / silence, so we
 * restart it forever (with a small backoff on errors) until [destroy].
 * Partial results stream in so the overlay can show "sun raha hai…" live.
 *
 * On Android 12+ (API 31+) we ask for the on-device recognizer when
 * available (`EXTRA_PREFER_OFFLINE`) — fastest and works without network.
 */
class SpeechEngine(
    context: Context,
    private val listener: Listener
) : RecognitionListener {

    interface Listener {
        /** Interim transcript while the user is speaking. */
        fun onPartial(text: String)
        /** Final utterance. This is where commands are executed. */
        fun onFinal(text: String)
        /** Mic opened (beginning of speech) or closed (end of speech). */
        fun onSpeechActive(active: Boolean)
        /** Recognizer error code (SpeechRecognizer.ERROR_*). */
        fun onEngineError(code: Int)
    }

    private val appContext = context.applicationContext
    private var recognizer: SpeechRecognizer? = null
    var offlineOnly = false
    private val mainHandler = Handler(Looper.getMainLooper())

    @Volatile
    private var running = false

    @Volatile
    private var destroyed = false

    private var consecutiveErrors = 0

    /** Language tag updated whenever settings change; read on every restart. */
    @Volatile
    var languageTag: String = "en-IN"

    private var useDefault=false
    private var segmented=true
    private var localEngine=false
    private fun engine(): SpeechRecognizer? {
        recognizer?.let { return it }
        localEngine = offlineOnly || (!useDefault && Build.VERSION.SDK_INT>=31 && SpeechRecognizer.isOnDeviceRecognitionAvailable(appContext))
        val newEngine = if (!localEngine) SpeechRecognizer.createSpeechRecognizer(appContext)
        else if (Build.VERSION.SDK_INT >= 31 && SpeechRecognizer.isOnDeviceRecognitionAvailable(appContext))
            SpeechRecognizer.createOnDeviceSpeechRecognizer(appContext)
        else return null
        newEngine.setRecognitionListener(this)
        recognizer = newEngine
        return newEngine
    }

    fun configureOffline(value: Boolean) {
        if (offlineOnly == value) return
        offlineOnly = value
        recognizer?.destroy()
        recognizer = null
    }

    fun start() {
        if (destroyed) return
        running = true
        consecutiveErrors = 0
        mainHandler.post { startListeningNow() }
    }

    fun stop() {
        running = false
        mainHandler.removeCallbacks(restartRunnable)
        try {
            recognizer?.cancel()
        } catch (_: Exception) {
        }
    }

    /** Restart the current listening session right now (push-to-talk). */
    fun forceRestart() {
        if (destroyed) return
        running = true
        mainHandler.removeCallbacks(restartRunnable)
        mainHandler.post {
            try {
                recognizer?.cancel()
            } catch (_: Exception) {
            }
            startListeningNow()
        }
    }

    fun destroy() {
        destroyed = true
        running = false
        mainHandler.removeCallbacks(restartRunnable)
        try {
            recognizer?.destroy()
        } catch (_: Exception) {
        }
    }

    private val restartRunnable = Runnable {
        if (running && !destroyed) startListeningNow()
    }

    private fun scheduleRestart(delayMs: Long) {
        if (!running || destroyed) return
        mainHandler.removeCallbacks(restartRunnable)
        mainHandler.postDelayed(restartRunnable, delayMs)
    }

    private fun startListeningNow() {
        if (!running || destroyed) return
        val intent = buildIntent()
        try {
            val active = engine()
            if (active == null) {
                listener.onEngineError(13)
                return
            }
            active.startListening(intent)
        } catch (_: Exception) {
            if (offlineOnly) { listener.onEngineError(13); return }
            scheduleRestart(400)
        }
    }

    private fun buildIntent(): Intent {
        val intent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
            putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
            putExtra(RecognizerIntent.EXTRA_LANGUAGE, languageTag)
            putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true)
            putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1)
            if(Build.VERSION.SDK_INT>=33) {
                // Optional vocabulary hints. Keep contact names and messages out of recognizer hints.
                putStringArrayListExtra(RecognizerIntent.EXTRA_BIASING_STRINGS,arrayListOf(
                    "Nova","WhatsApp","MetroList","Chrome","YouTube","describe screen","choose two",
                    "पहला लिंक खोलो","बटन दिखाओ","व्हाट्सऐप खोलो","नीचे स्क्रॉल करो"))
            }
            if (Build.VERSION.SDK_INT>=33 && segmented) {
                putExtra(RecognizerIntent.EXTRA_SEGMENTED_SESSION,RecognizerIntent.EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS)
            }
            // Allow pauses in multi-clause speech.
            putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS, 1100L)
            // Same value for the "possible complete silence" hint. The
            // RecognizerIntent constant is hidden (@hide on some builds),
            // so pass the well-known extra key as a literal.
            putExtra("android.speech.extra.SPEECH_INPUT_POSSIBLE_COMPLETE_SILENCE_LENGTH_MILLIS", 1100L)
            putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_MINIMUM_LENGTH_MILLIS, 200L)
        }
        // Prefer the on-device engine when the phone has one (Android 12+).
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            try {
                if (SpeechRecognizer.isOnDeviceRecognitionAvailable(appContext)) {
                    intent.putExtra(RecognizerIntent.EXTRA_PREFER_OFFLINE, true)
                }
            } catch (_: Exception) {
            }
        }
        return intent
    }

    // ---- RecognitionListener -------------------------------------------------

    override fun onReadyForSpeech(params: Bundle?) {
        if(!running || destroyed) return
        com.skydive.assistant.state.AssistantBus.engine.value="Listening · speak now"
        if (com.skydive.assistant.state.AssistantBus.replyText.value=="Nova heard you. Wait for Speak now.") com.skydive.assistant.state.AssistantBus.replyText.value="Speak now"
        consecutiveErrors = 0
    }

    override fun onBeginningOfSpeech() {
        listener.onSpeechActive(true)
    }

    override fun onRmsChanged(rmsdB: Float) {
        if (!destroyed && running) com.skydive.assistant.state.AssistantBus.level.value =
            ((rmsdB + 2f) / 14f).coerceIn(0f,1f)
    }

    override fun onBufferReceived(buffer: ByteArray?) = Unit

    override fun onEndOfSpeech() {
        listener.onSpeechActive(false)
    }

    override fun onPartialResults(partialResults: Bundle?) {
        if(!running || destroyed) return
        val text = partialResults
            ?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)
            ?.firstOrNull()
            ?.trim()
        if (!text.isNullOrEmpty()) listener.onPartial(text)
    }

    override fun onSegmentResults(segmentResults:Bundle) {
        if(!running || destroyed) return
        segmentResults.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)?.firstOrNull()?.trim()
            ?.takeIf { it.isNotEmpty() }?.let { listener.onFinal(it) }
    }
    override fun onEndOfSegmentedSession() { scheduleRestart(120) }
    override fun onResults(results: Bundle?) {
        if(!running || destroyed) return
        consecutiveErrors = 0
        val text = results
            ?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)
            ?.firstOrNull()
            ?.trim()
        if (!text.isNullOrEmpty()) listener.onFinal(text)
        scheduleRestart(40)
    }

    override fun onError(error: Int) {
        if (destroyed || !running) return
        if(error in 12..13 && !offlineOnly && localEngine) {
            useDefault=true
            recognizer?.destroy()
            recognizer=null
            scheduleRestart(160)
            return
        }
        if(error==SpeechRecognizer.ERROR_CLIENT) segmented=false
        listener.onEngineError(error)
        if (offlineOnly && error in 12..13) return
        consecutiveErrors++
        // No-match / speech-timeout are normal in an always-on loop: restart
        // quickly. Network/client errors back off a little to avoid battery.
        val delay = when (error) {
            SpeechRecognizer.ERROR_NO_MATCH,
            SpeechRecognizer.ERROR_SPEECH_TIMEOUT -> 500L
            SpeechRecognizer.ERROR_AUDIO -> 500L
            else -> (300L * consecutiveErrors).coerceAtMost(3_000L)
        }
        scheduleRestart(delay)
    }

    override fun onEvent(eventType: Int, params: Bundle?) = Unit

    companion object {
        fun isAvailable(context: Context): Boolean =
            SpeechRecognizer.isRecognitionAvailable(context.applicationContext)

        fun settingsToLanguage(s: AssistantSettings): String = s.languageTag
    }
}
