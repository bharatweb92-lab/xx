package com.skydive.assistant.state

import kotlinx.coroutines.flow.MutableStateFlow

/**
 * Single in-process state bus shared by the foreground service, the overlay
 * and the Compose UI. Everything is a StateFlow so the UI (app screen +
 * floating panel) always shows the latest transcript / streaming reply.
 */
object AssistantBus {

    enum class Status {
        IDLE,       // service not running / paused
        LISTENING,  // mic open, waiting for speech
        HEARD,      // partial speech coming in
        THINKING,   // command received, waiting for phone action or AI
        REPLYING,   // AI text streaming in
        ERROR       // recognizer/API problem (heardText explains)
    }

    data class HistoryEntry(
        val fromUser: Boolean,
        val text: String,
        val atMillis: Long = System.currentTimeMillis()
    )

    val engine = MutableStateFlow("")
    val level = MutableStateFlow(0f)
    val status = MutableStateFlow(Status.IDLE)
    /** Live partial transcript, then the last final command. */
    val heardText = MutableStateFlow("")
    /** Assistant reply. Updated token-by-token while AI streams. */
    val replyText = MutableStateFlow("")
    val isStreaming = MutableStateFlow(false)
    val serviceRunning = MutableStateFlow(false)
    /** How fast the last answer arrived (ms): local commands are usually <50. */
    val lastLatencyMs = MutableStateFlow(0L)
    val history = MutableStateFlow<List<HistoryEntry>>(emptyList())

    private const val MAX_HISTORY = 80

    fun setStatus(s: Status) {
        status.value = s
    }

    fun pushUser(text: String) {
        val t = text.trim()
        if (t.isEmpty()) return
        history.value = (history.value + HistoryEntry(true, t.take(2000))).takeLast(MAX_HISTORY)
    }

    fun pushAssistant(text: String) {
        val t = text.trim()
        if (t.isEmpty()) return
        history.value = (history.value + HistoryEntry(false, t.take(2000))).takeLast(MAX_HISTORY)
    }

    /** Last N conversation turns as (role, text) for the AI prompt. */
    fun recentTurns(max: Int = 10): List<Pair<String, String>> {
        return history.value.takeLast(max).map { entry ->
            (if (entry.fromUser) "user" else "assistant") to entry.text
        }
    }

    fun resetReply() {
        replyText.value = ""
        isStreaming.value = false
    }
}
