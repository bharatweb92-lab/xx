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
    private val recognizer: SpeechRecognizer = SpeechRecognizer.createSpeechRecognizer(appContext)
    private val mainHandler = Handler(Looper.getMainLooper())

    @Volatile
    private var running = false

    @Volatile
    private var destroyed = false

    private var consecutiveErrors = 0

    /** Language tag updated whenever settings change; read on every restart. */
    @Volatile
    var languageTag: String = "en-IN"

    init {
        recognizer.setRecognitionListener(this)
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
            recognizer.cancel()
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
                recognizer.cancel()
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
            recognizer.destroy()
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
            recognizer.startListening(intent)
        } catch (_: Exception) {
            // Recognizer busy / no mic right now — just retry shortly.
            scheduleRestart(400)
        }
    }

    private fun buildIntent(): Intent {
        val intent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
            putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
            putExtra(RecognizerIntent.EXTRA_LANGUAGE, languageTag)
            putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true)
            putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1)
            // Shorter silence windows = snappier command turnaround.
            // (Owner reported visible lag after speaking; 700ms endpointing
            // plus recognizer turnaround felt slow. 350ms still avoids
            // cutting normal mid-sentence pauses between short commands.)
            putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS, 350L)
            // Same value for the "possible complete silence" hint. The
            // RecognizerIntent constant is hidden (@hide on some builds),
            // so pass the well-known extra key as a literal.
            putExtra("android.speech.extra.SPEECH_INPUT_POSSIBLE_COMPLETE_SILENCE_LENGTH_MILLIS", 350L)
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
        consecutiveErrors = 0
    }

    override fun onBeginningOfSpeech() {
        listener.onSpeechActive(true)
    }

    override fun onRmsChanged(rmsdB: Float) = Unit

    override fun onBufferReceived(buffer: ByteArray?) = Unit

    override fun onEndOfSpeech() {
        listener.onSpeechActive(false)
    }

    override fun onPartialResults(partialResults: Bundle?) {
        val text = partialResults
            ?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)
            ?.firstOrNull()
            ?.trim()
        if (!text.isNullOrEmpty()) listener.onPartial(text)
    }

    override fun onResults(results: Bundle?) {
        consecutiveErrors = 0
        val text = results
            ?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)
            ?.firstOrNull()
            ?.trim()
        if (!text.isNullOrEmpty()) listener.onFinal(text)
        scheduleRestart(40)
    }

    override fun onError(error: Int) {
        listener.onEngineError(error)
        consecutiveErrors++
        // No-match / speech-timeout are normal in an always-on loop: restart
        // quickly. Network/client errors back off a little to avoid battery.
        val delay = when (error) {
            SpeechRecognizer.ERROR_NO_MATCH,
            SpeechRecognizer.ERROR_SPEECH_TIMEOUT -> 150L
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
