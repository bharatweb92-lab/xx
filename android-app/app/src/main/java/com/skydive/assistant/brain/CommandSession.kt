package com.skydive.assistant.brain

import android.content.Context
import android.os.Handler
import android.os.Looper
import com.skydive.assistant.data.SettingsStore
import com.skydive.assistant.state.AssistantBus as Bus
import com.skydive.assistant.brain.CommandRouter.Action
import kotlinx.coroutines.flow.MutableStateFlow

/** Voice and keyboard share one ordered response stream. All state changes run on main. */
object CommandSession {
    private val main = Handler(Looper.getMainLooper())
    private var generation = 0L
    private var appHint = ""
    private var person = ""
    private var expires = 0L
    private var previous = ""
    private fun rememberTarget(context: Context, parsed: CommandRouter.Parsed) {
        appHint = when(parsed.action) {
            Action.OPEN_APP -> parsed.arg.lowercase()
            Action.CHROME_TAB -> "chrome"
            Action.WHATSAPP -> "whatsapp"
            Action.PLAY_MEDIA -> "youtube"
            else -> return
        }
        person = if (parsed.action == Action.WHATSAPP && runCatching {
            ToolExecutor.findContact(context, parsed.arg) != null
        }.getOrDefault(false)) parsed.arg else ""
        expires = android.os.SystemClock.elapsedRealtime() + 60000
    }
    private var cloudTurns = emptyList<Pair<String,String>>()
    private var pendingTab: CommandRouter.Parsed? = null
    val proposal = MutableStateFlow<CommandRouter.Parsed?>(null)
    val timings = MutableStateFlow<List<String>>(emptyList())

    fun cancel() {
        generation++
        pendingTab = null
        proposal.value = null
        Bus.isStreaming.value = false
    }

    fun clear() {
        cancel()
        previous = ""; person = ""; appHint = ""; expires = 0L
        ToolExecutor.clearChat()
        cloudTurns = emptyList()
        Bus.history.value = emptyList()
        Bus.heardText.value = ""
        Bus.resetReply()
        timings.value = emptyList()
        idle()
    }

    private fun idle() = Bus.setStatus(if (Bus.serviceRunning.value) Bus.Status.LISTENING else Bus.Status.IDLE)

    fun decide(context: Context, shown: CommandRouter.Parsed, approve: Boolean) {
        if (proposal.value !== shown) return
        proposal.value = null
        if (approve) rememberTarget(context, shown)
        val reply = if (approve) ToolExecutor.execute(context.applicationContext, shown) else "Cancelled."
        val tab = pendingTab
        pendingTab = null
        if (approve && tab != null) proposal.value = tab
        val result = if (approve && tab != null) reply + "\nReview the Chrome step in Skydive when ready." else reply
        Bus.replyText.value = result
        Bus.pushAssistant(result)
        Bus.lastLatencyMs.value = 0
    }

    fun run(context: Context, text: String, display: (Action) -> Unit = {}) {
        val started = System.nanoTime()
        val app = context.applicationContext
        val typed = text.trim()
        val repeat = typed.lowercase() in setOf("repeat","repeat last command","pichla command repeat karo")
        val command = if (repeat && previous.isNotEmpty()) previous else typed
        if (command.isEmpty()) return
        cancel()
        val id = generation
        Bus.pushUser(command)
        Bus.heardText.value = command
        Bus.resetReply()
        Bus.setStatus(Bus.Status.THINKING)
        fun elapsed() = ((System.nanoTime() - started) / 1_000_000).coerceAtLeast(1L)
        fun finish(answer: String, action: Action, first: Long = 0) {
            val duration = elapsed()
            Bus.replyText.value = answer
            Bus.pushAssistant(answer)
            Bus.lastLatencyMs.value = if (first > 0) first else duration
            val label = if (action == Action.UNKNOWN) "AI" else action.name.lowercase().replace('_',' ')
            timings.value = (listOf(if (first > 0) "AI · first $first ms · total $duration ms"
                else "$label · $duration ms") + timings.value).take(30)
            Bus.isStreaming.value = false
            idle()
            display(action)
        }

        if (android.os.SystemClock.elapsedRealtime() > expires) { person = ""; appHint = "" }
        val pair = NovaPlan.chatThenBrowser(command)
        if (pair != null) {
            if (pair.second.action == Action.CLARIFY) {
                finish("Please give the WhatsApp and Chrome requests separately.",Action.CLARIFY)
                return
            }
            pendingTab = pair.second
            proposal.value = pair.first
            finish("Review WhatsApp first. Chrome will wait for your approval.",Action.WHATSAPP)
            return
        }
        val plan = NovaPlan.plan(command,appHint,person)
        val parsed = plan.first()
        if (plan.size > 1) {
            val results = mutableListOf<String>()
            fun next(index: Int) {
                if (generation != id) return
                val step = plan[index]
                results.add("• " + ToolExecutor.execute(app,step,command))
                if (index == plan.lastIndex) finish(results.joinToString("\n"),step.action)
                else {
                    Bus.replyText.value = "Step " + (index + 1) + " of " + plan.size + "\n" + results.joinToString("\n")
                    main.postDelayed({ next(index+1) }, 450)
                }
            }
            if (repeat) finish("Repeat individual commands separately.", Action.CLARIFY) else next(0)
            return
        }
        if (parsed.action != Action.UNKNOWN) {
            if (!repeat && parsed.action != Action.CLARIFY) previous = command
            if (repeat || parsed.action in setOf(Action.CALL,Action.SMS,Action.CLEAR_NOTIFICATIONS) ||
                (parsed.action == Action.WHATSAPP && parsed.arg2.isNotBlank())) {
                proposal.value = parsed
                finish("Review in Skydive · " + listOf(parsed.action.name,parsed.arg,parsed.arg2)
                    .filter { it.isNotBlank() }.joinToString(" · "), parsed.action)
                return
            }
            rememberTarget(app, parsed)
            finish(ToolExecutor.execute(app, parsed, command), parsed.action)
            return
        }
        val settings = SettingsStore.load(app)
        if (!settings.hasAnyAiKey()) {
            finish("Try Help for local commands. Add an AI key in Settings for other questions.", Action.UNKNOWN)
            return
        }
        val buffer = StringBuilder()
        var first = 0L
        var done = false
        AiClient(settings).streamChat(cloudTurns, command, object : AiClient.StreamCallback {
            override fun onToken(token: String) {
                main.post {
                    if (generation != id || done) return@post
                    if (first == 0L) {
                        first = elapsed()
                        Bus.lastLatencyMs.value = first
                        display(Action.UNKNOWN)
                    }
                    val current = buffer.append(token).toString().trimStart()
                    Bus.isStreaming.value = true
                    Bus.setStatus(Bus.Status.REPLYING)
                    if (!current.startsWith("ACTION:") && !"ACTION:".startsWith(current))
                        Bus.replyText.value = current
                }
            }
            override fun onComplete(fullText: String) {
                main.post {
                    if (generation != id || done) return@post
                    done = true
                    val answer = fullText.trim()
                    if (answer.startsWith("ACTION:")) {
                        val parts = answer.removePrefix("ACTION:").split(':', limit = 2)
                        val action = CommandRouter.actionFromToken(parts.first().trim())
                        val payload = parts.getOrNull(1).orEmpty().trim()
                        val args = if (action == Action.SMS || action == Action.WHATSAPP)
                            payload.split(':', limit = 2) else listOf(payload)
                        if (action == null || action == Action.UNKNOWN || answer.contains('\n')) {
                            finish("Unrecognized action. Please rephrase.", Action.UNKNOWN, first)
                        } else {
                            proposal.value = CommandRouter.Parsed(action, args.first(), args.getOrNull(1).orEmpty())
                            finish("Review in Skydive before running\n" + action.name.replace('_',' ') +
                                " " + args.joinToString(" · "), Action.UNKNOWN, first)
                        }
                    } else {
                        // Only successful, explicitly sent AI turns enter provider context.
                        cloudTurns = (cloudTurns + listOf("user" to command, "assistant" to answer)).takeLast(10)
                        finish(answer, Action.UNKNOWN, first)
                    }
                }
            }
            override fun onError(message: String) {
                main.post {
                    if (generation != id || done) return@post
                    done = true
                    finish(message, Action.UNKNOWN, first)
                }
            }
        })
    }
}
