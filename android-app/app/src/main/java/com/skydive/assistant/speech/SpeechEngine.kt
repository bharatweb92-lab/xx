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
    private var epoch=0
    private var lastStart=0L
    private val watchdog=Runnable {
        if(running && !destroyed) {
            releaseEngine()
            failure(SpeechRecognizer.ERROR_CLIENT)
        }
    }
    private fun armWatchdog(time:Long) {
        mainHandler.removeCallbacks(watchdog)
        if(running && !destroyed) mainHandler.postDelayed(watchdog,time)
    }
    private fun releaseEngine(){
        epoch++
        mainHandler.removeCallbacks(watchdog)
        val old=recognizer
        recognizer=null
        runCatching { old?.cancel() }
        runCatching { old?.destroy() }
    }
    private fun failure(code:Int){
        mainHandler.removeCallbacks(watchdog)
        consecutiveErrors++
        Health.errors++
        Health.lastError=code
        listener.onEngineError(code)
        if(code==SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS || (offlineOnly && code in 12..13)) return
        if(consecutiveErrors%3==0) releaseEngine()
        scheduleRestart(Health.retryDelay(consecutiveErrors))
    }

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
        val id=++epoch
        newEngine.setRecognitionListener(object:RecognitionListener {
            private fun live()=id==epoch && running && !destroyed
            override fun onReadyForSpeech(p:Bundle?) { if(live()) this@SpeechEngine.onReadyForSpeech(p) }
            override fun onBeginningOfSpeech(){ if(live()) this@SpeechEngine.onBeginningOfSpeech() }
            override fun onRmsChanged(r:Float){ if(live()) this@SpeechEngine.onRmsChanged(r) }
            override fun onBufferReceived(b:ByteArray?) {}
            override fun onEndOfSpeech(){ if(live()) this@SpeechEngine.onEndOfSpeech() }
            override fun onError(e:Int){ if(live()) this@SpeechEngine.onError(e) }
            override fun onResults(b:Bundle?){ if(live()) this@SpeechEngine.onResults(b) }
            override fun onPartialResults(b:Bundle?){ if(live()) this@SpeechEngine.onPartialResults(b) }
            override fun onSegmentResults(b:Bundle){ if(live()) this@SpeechEngine.onSegmentResults(b) }
            override fun onEndOfSegmentedSession(){ if(live()) this@SpeechEngine.onEndOfSegmentedSession() }
            override fun onEvent(i:Int,b:Bundle?) {}
        })
        recognizer = newEngine
        return newEngine
    }

    fun configureOffline(value: Boolean) {
        if (offlineOnly == value) return
        offlineOnly = value
        useDefault=false
        releaseEngine()
    }

    fun start() {
        if(destroyed || running) return
        running=true
        consecutiveErrors=0
        scheduleRestart(0)
    }

    fun stop() {
        running=false
        mainHandler.removeCallbacks(restartRunnable)
        releaseEngine()
    }

    fun forceRestart() {
        stop()
        start()
    }

    fun destroy() {
        destroyed=true
        stop()
    }

    private val restartRunnable = Runnable {
        if (running && !destroyed) startListeningNow()
    }

    private fun scheduleRestart(delayMs: Long) {
        if (!running || destroyed) return
        mainHandler.removeCallbacks(watchdog)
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
            lastStart=android.os.SystemClock.elapsedRealtime()
            Health.starts++
            Health.onDevice=localEngine
            armWatchdog(12000)
            active.startListening(intent)
        } catch (_: Exception) {
            if (offlineOnly) { listener.onEngineError(13); return }
            releaseEngine()
            failure(SpeechRecognizer.ERROR_CLIENT)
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
        Health.ready(android.os.SystemClock.elapsedRealtime())
        armWatchdog(45000)
    }

    override fun onBeginningOfSpeech() {
        armWatchdog(60000)
        listener.onSpeechActive(true)
    }

    private var lastMeter=0L
    override fun onRmsChanged(rmsdB: Float) {
        val now=android.os.SystemClock.elapsedRealtime()
        if(now-lastMeter<80) return
        lastMeter=now
        if (!destroyed && running) com.skydive.assistant.state.AssistantBus.level.value =
            ((rmsdB + 2f) / 14f).coerceIn(0f,1f)
    }

    override fun onBufferReceived(buffer: ByteArray?) = Unit

    override fun onEndOfSpeech() {
        armWatchdog(10000)
        listener.onSpeechActive(false)
    }

    override fun onPartialResults(partialResults: Bundle?) {
        if(!running || destroyed) return
        armWatchdog(45000)
        val text = partialResults
            ?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)
            ?.firstOrNull()
            ?.trim()
        if (!text.isNullOrEmpty()) listener.onPartial(text)
    }

    override fun onSegmentResults(segmentResults:Bundle) {
        if(!running || destroyed) return
        consecutiveErrors=0
        armWatchdog(45000)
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
            releaseEngine()
            scheduleRestart(200)
            return
        }
        if(error==SpeechRecognizer.ERROR_CLIENT) segmented=false
        if(error in listOf(SpeechRecognizer.ERROR_NO_MATCH,SpeechRecognizer.ERROR_SPEECH_TIMEOUT) &&
            android.os.SystemClock.elapsedRealtime()-lastStart>=800) {
            consecutiveErrors=0
            scheduleRestart(500)
            return
        }
        failure(error)
    }

    override fun onEvent(eventType: Int, params: Bundle?) = Unit

    companion object {
        fun isAvailable(context: Context): Boolean =
            SpeechRecognizer.isRecognitionAvailable(context.applicationContext)

        fun settingsToLanguage(s: AssistantSettings): String = s.languageTag
    }
}
