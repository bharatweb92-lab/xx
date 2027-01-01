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
            Action.METRO -> "metrolist"
            else -> return
        }
        person = if (parsed.action == Action.WHATSAPP && runCatching {
            ToolExecutor.findContact(context, parsed.arg) != null
        }.getOrDefault(false)) parsed.arg else ""
        expires = android.os.SystemClock.elapsedRealtime() + 60000
    }
    private var cloudTurns = emptyList<Pair<String,String>>()
    private var pendingTab: CommandRouter.Parsed? = null
    private var deadline=0L
    private var localRequest:CommandRouter.Parsed?=null
    private fun unlocked(c:Context)=c.getSystemService(android.app.KeyguardManager::class.java)?.isDeviceLocked==false
    private fun offer(p:CommandRouter.Parsed) {
        deadline=android.os.SystemClock.elapsedRealtime()+20000L
        localRequest=p
        proposal.value=p
        main.postDelayed({
            if(proposal.value===p && localRequest===p) {
                cancel()
                Bus.replyText.value="Confirmation expired. No action taken."
            }
        },20000L)
    }
    fun canConfirm()=localRequest!=null && proposal.value===localRequest && android.os.SystemClock.elapsedRealtime()<deadline
    val proposal = MutableStateFlow<CommandRouter.Parsed?>(null)
    val timings = MutableStateFlow<List<String>>(emptyList())

    fun cancel() {
        generation++
        localRequest=null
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
        val local=localRequest===shown
        if(approve && (!unlocked(context) || (local && !canConfirm()))) {
            cancel()
            Bus.replyText.value="Unlock your phone and request the action again."
            return
        }
        proposal.value = null
        localRequest=null
        if (approve) rememberTarget(context, shown)
        val reply = when {
            !approve -> "Cancelled."
            local && shown.action==Action.WHATSAPP && shown.arg2.isNotBlank() -> {
                val ok=runCatching { com.skydive.assistant.accessibility.MyAccessibilityService.instance?.submitDraft(shown.arg,shown.arg2)==true }.getOrDefault(false)
                if(ok) "Tapped Send in the verified chat. Check WhatsApp for delivery."
                else "Couldn't verify the WhatsApp chat and draft. No automatic send. Check the draft and tap Send yourself."
            }
            else -> ToolExecutor.execute(context.applicationContext, shown)
        }
        val tab = pendingTab
        pendingTab = null
        if (approve && tab != null) offer(tab)
        val result = if (approve && tab != null) reply + "\nSay Confirm for Chrome or Cancel." else reply
        Bus.replyText.value = result
        Bus.pushAssistant(result)
        Bus.lastLatencyMs.value = 0
    }

    fun run(context: Context, text: String, display: (Action) -> Unit = {}) {
        val started = System.nanoTime()
        val app = context.applicationContext
        val typed = text.trim()
        val pending=localRequest
        if(LiteCommands.confirm(typed)) {
            if(pending!=null && canConfirm()) {
                val verb=typed.lowercase().trimEnd('.','?','!')
                if((verb in listOf("send it","bhej do","भेज दो") && pending.action !in listOf(Action.SMS,Action.WHATSAPP)) ||
                    (verb in listOf("call now","call karo") && pending.action!=Action.CALL)) {
                    Bus.replyText.value="Different action pending. Say Cancel to discard it."
                } else decide(app,pending,true)
            } else Bus.replyText.value="No local request awaiting confirmation."
            idle()
            display(Action.CLARIFY)
            return
        }
        if(typed.lowercase() in listOf("cancel","cancel karo","no","nahi","नहीं")) {
            cancel()
            Bus.replyText.value="Cancelled."
            idle()
            display(Action.CLARIFY)
            return
        }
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
        val routines=app.getSharedPreferences("nova_routines",0)
        val lower=command.lowercase().trimEnd('.','!','?')
        val learn=LiteCommands.routine(command)
        if(learn!=null || lower.startsWith("learn routine ") || lower.startsWith("save routine ")) {
            if(!unlocked(app) || learn==null || LiteCommands.routinePlan(learn.second)==null) {
                finish("Unlock and use up to five local steps. Try Learn routine study means brightness 45% then volume 20%.",Action.CLARIFY)
            } else {
                routines.edit().putString(learn.first,learn.second).apply()
                finish("Saved on this phone. Say Run routine "+learn.first,Action.HELP)
            }
            return
        }
        if(lower=="show routines" || lower=="list routines") {
            finish(if(!unlocked(app)) "Unlock first." else routines.all.entries.joinToString("\n"){it.key+" · "+it.value}.ifEmpty{"No saved routines."},Action.HELP)
            return
        }
        if(lower.startsWith("forget routine ")) {
            if(unlocked(app)) routines.edit().remove(lower.removePrefix("forget routine ")).apply()
            finish(if(unlocked(app)) "Routine removed if saved." else "Unlock first.",Action.HELP)
            return
        }
        val routine=if(lower.startsWith("run routine ")) {
            val body=routines.getString(lower.removePrefix("run routine "),null)
            if(!unlocked(app) || body==null) { finish("Unlock and say Show routines.",Action.CLARIFY);return }
            LiteCommands.routinePlan(body) ?: run { finish("Routine unavailable.",Action.CLARIFY);return }
        } else null
        val explicit=lower.startsWith("ask gemini ")
        val pair = if(explicit || routine!=null) null else NovaPlan.chatThenBrowser(command)
        if (pair != null) {
            if (pair.second.action == Action.CLARIFY) {
                finish("Please give the WhatsApp and Chrome requests separately.",Action.CLARIFY)
                return
            }
            pendingTab = pair.second
        }
        val plan = routine ?: if(explicit) listOf(CommandRouter.Parsed(Action.UNKNOWN)) else if(pair!=null) listOf(pair.first) else NovaPlan.plan(command,appHint,person)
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
            if(!repeat && (parsed.action in setOf(Action.CALL,Action.SMS) || parsed.action==Action.WHATSAPP && parsed.arg2.isNotBlank())) {
                if(!unlocked(app)) { finish("Unlock your phone first.",parsed.action); return }
                val requested=if(parsed.arg=="@visible-phone") {
                    val number=runCatching { com.skydive.assistant.accessibility.MyAccessibilityService.instance?.visibleNumber() }.getOrNull()
                    if(number==null) { finish("I need one visible phone number and Accessibility access. You can also say the digits.",parsed.action);return }
                    number
                } else parsed.arg
                val hit=runCatching { ToolExecutor.findContact(app,requested) }.getOrNull()
                if(hit==null) { finish("No unique match. Check Contacts access or say a full name or number.",parsed.action);return }
                val wa=parsed.action==Action.WHATSAPP
                val number=LiteCommands.phone(hit.phone)
                if(number==null) { finish("Please use a standard phone number.",parsed.action);return }
                val request=parsed.copy(arg=if(wa) hit.name else number)
                if(wa) {
                    val opened=ToolExecutor.execute(app,parsed.copy(arg=number),command)
                    if(!opened.startsWith("WhatsApp par")) { finish(opened,parsed.action);return }
                    rememberTarget(app,request)
                }
                offer(request)
                val title=if(wa) "WhatsApp draft" else parsed.action.name
                finish("$title · ${hit.name} · $number\n${parsed.arg2}\nSay ${if(wa) "Send it" else "Confirm"} or Cancel · 20s",parsed.action)
                return
            }
            if(pair!=null && parsed.arg2.isBlank()) {
                val answer=ToolExecutor.execute(app,parsed,command)
                offer(pair.second)
                finish(answer+"\nSay Confirm to open Chrome.",Action.WHATSAPP)
                return
            }
            if (repeat || parsed.action == Action.CLEAR_NOTIFICATIONS) {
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
        if (!explicit && !SettingsStore.prefs(app).getBoolean("automaticAI",false)) {
            finish("No matching local command. Say Help, or Ask Gemini followed by your question.",Action.CLARIFY)
            return
        }
        if (!settings.hasAnyAiKey()) {
            finish("Try Help for local commands. Add an AI key in Settings for other questions.", Action.UNKNOWN)
            return
        }
        val buffer = StringBuilder()
        var first = 0L
        var done = false
        AiClient(settings).streamChat(cloudTurns, if(explicit) command.drop(11).trim() else command, object : AiClient.StreamCallback {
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
