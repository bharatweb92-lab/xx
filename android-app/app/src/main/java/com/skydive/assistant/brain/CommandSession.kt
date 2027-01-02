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
    private val apps=FollowUp.Apps()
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
    private var queue=emptyList<TaskPlan.Step>()
    private var runner:TaskRunner?=null
    private var held:CommandRouter.Parsed?=null
    private var heldUntil=0L
    private fun launchSteps(app:Context,steps:List<TaskPlan.Step>,chat:String?=null) {
        val runId=generation
        val task=TaskRunner(app,steps) { message,done ->
            if(runId==generation) {
                Bus.replyText.value=message
                if(done) {
                    runner=null
                    if(steps.none { it.kind in setOf(TaskPlan.Kind.OPTIONS,TaskPlan.Kind.PICK,TaskPlan.Kind.NAMED,TaskPlan.Kind.PHONE) }) Bus.pushAssistant(message)
                    idle()
                } else Bus.setStatus(Bus.Status.THINKING)
            }
        }
        runner=task
        task.start(chat)
    }
    private fun summary()=if(queue.isEmpty()) "" else "\nNext · "+queue.joinToString(" → ") { it.kind.name.lowercase()+" "+it.value }
    private fun options(p:CommandRouter.Parsed)="${p.action.name} · ${p.arg}\n${p.arg2}"+summary()+"\nSay Confirm or Cancel · 20s"
    private fun shortControls(context:Context,input:String):Boolean {
        val key=input.lowercase().trimEnd('.','?','!')
        if(key in listOf("stop","stop now","cancel everything","stop the current task","stop immediately","bas karo","forget this task")) {
            MyNova.stop()
            ScreenVoice.listing=null
            ToolDesk.close()
            cancel()
            Bus.replyText.value="Stopped. Completed actions are unchanged."
            return true
        }
        val pause=key in listOf("wait","wait a moment","pause task","ruko","hold on")
        val resume=key in listOf("continue","continue task","resume task","aage badho")
        if(!pause && !resume) return false
        val p=localRequest
        val saved=held
        when {
            runner!=null -> runner?.pause(pause)
            pause && p!=null && canConfirm() -> {
                held=p
                heldUntil=android.os.SystemClock.elapsedRealtime()+60000
                localRequest=null
                proposal.value=null
                Bus.replyText.value="Paused for one minute. Say Continue to review again."
                main.postDelayed({if(held===p){cancel();Bus.replyText.value="Paused task expired."}},60000)
            }
            resume && saved!=null && unlocked(context) && android.os.SystemClock.elapsedRealtime()<heldUntil -> {
                held=null
                offer(saved.copy())
                Bus.replyText.value=options(saved)
            }
            else -> Bus.replyText.value="No task to "+if(pause) "pause." else "continue."
        }
        return true
    }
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
        held=null
        queue=emptyList()
        runner?.cancel()
        runner=null
        proposal.value = null
        Bus.isStreaming.value = false
    }

    fun clear() {
        ToolDesk.close()
        ScreenVoice.listing=null
        apps.clear()
        MyNova.stop()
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
        var tapped=false
        val reply = when {
            !approve -> "Cancelled."
            local && shown.action==Action.WHATSAPP && shown.arg2.isNotBlank() -> {
                val ok=runCatching { com.skydive.assistant.accessibility.MyAccessibilityService.instance?.submitDraft(shown.arg,shown.arg2)==true }.getOrDefault(false)
                tapped=ok
                if(ok) "Tapped Send in the verified chat. Check WhatsApp for delivery."
                else "Couldn't verify the WhatsApp chat and draft. No automatic send. Check the draft and tap Send yourself."
            }
            else -> ToolExecutor.execute(context.applicationContext, shown)
        }
        val remaining=queue
        queue=emptyList()
        if(tapped && remaining.isNotEmpty()) {
            launchSteps(context.applicationContext,remaining,shown.arg)
            return
        }
        val result=reply
        Bus.replyText.value = result
        Bus.pushAssistant(result)
        Bus.lastLatencyMs.value = 0
    }

    fun run(context: Context, text: String, display: (Action) -> Unit = {}) {
        val started = System.nanoTime()
        val app = context.applicationContext
        val typed = FollowUp.speech(text.trim())
        val pending=localRequest
        if(shortControls(app,typed)) {
            if(runner==null) idle()
            display(Action.CLARIFY)
            return
        }
        if(pending?.action==Action.WHATSAPP && canConfirm() &&
            Regex("(?i)^(change |replace |make it say |message badlo)").containsMatchIn(typed)) {
            val edited=TaskPlan.edit(pending.arg2,typed)
            val ok=unlocked(app) && edited!=null && runCatching {
                com.skydive.assistant.accessibility.MyAccessibilityService.instance?.submitDraft(pending.arg,pending.arg2,edit=edited)==true
            }.getOrDefault(false)
            if(ok) {
                val revised=pending.copy(arg2=edited)
                offer(revised)
                Bus.replyText.value=options(revised)
            } else {
                cancel()
                Bus.replyText.value="Couldn't safely edit this draft. Approval cancelled. Check WhatsApp."
            }
            idle()
            display(Action.WHATSAPP)
            return
        }
        if(held!=null && LiteCommands.confirm(typed)) {
            Bus.replyText.value="Paused. Say Continue before confirming."
            idle()
            display(Action.CLARIFY)
            return
        }
        if(LiteCommands.confirm(typed)) {
            if(pending!=null && canConfirm()) {
                val verb=typed.lowercase().trimEnd('.','?','!')
                if((verb in listOf("send it","bhej do","भेज दो") && pending.action !in listOf(Action.SMS,Action.WHATSAPP)) ||
                    (verb in listOf("call now","call karo") && pending.action!=Action.CALL)) {
                    Bus.replyText.value="Different action pending. Say Cancel to discard it."
                } else decide(app,pending,true)
            } else Bus.replyText.value="No local request awaiting confirmation."
            if(runner==null) idle()
            display(Action.CLARIFY)
            return
        }
        if(typed.lowercase() in listOf("cancel","cancel karo","no","nahi","नहीं")) {
            MyNova.stop()
            ScreenVoice.listing=null
            ToolDesk.close()
            cancel()
            Bus.replyText.value="Cancelled."
            idle()
            display(Action.CLARIFY)
            return
        }
        val repeat = typed.lowercase() in setOf("repeat","repeat last command","pichla command repeat karo")
        if (android.os.SystemClock.elapsedRealtime() > expires) { person = ""; appHint = "" }
        val pasteRequest=if(MyNova.teaching()) null else ToolsPlan.fill(typed)
        val deskRequest=if(MyNova.teaching()) null else ToolsPlan.parse(typed)
        val preview=if(MyNova.teaching()) null else FollowUp.from(typed)
        val switchBack=!MyNova.teaching() && FollowUp.previousApp(typed)
        val resolved=if(appHint=="whatsapp" && !MyNova.teaching()) FollowUp.resolve(typed,person) else typed
        val command = if(repeat && previous.isNotEmpty()) previous
            else if(MyNova.teaching() || Daily.parse(typed)!=null || preview!=null || switchBack) typed
            else Spoken.normalize(resolved,appHint)
        if (command.isEmpty()) return
        cancel()
        val id = generation
        val daily=if(repeat || MyNova.teaching()) null else Daily.parse(command)
        if(preview!=null || switchBack || daily!=null) ScreenVoice.listing=null
        val personal=runCatching {
            when {
                pasteRequest!=null -> ToolDesk.fill(app,pasteRequest)
                deskRequest!=null -> if(!unlocked(app)) "Unlock before opening Tools." else ToolDesk.open(app,deskRequest)
                switchBack -> {
                    val name=apps.previous()
                    if(!unlocked(app)) "Unlock first."
                    else if(name.isBlank()) "Open two apps by name through Nova first."
                    else {
                        val request=CommandRouter.Parsed(Action.OPEN_APP,name)
                        val result=ToolExecutor.execute(app,request)
                        if(result.endsWith("khol diya 📱")) {
                            apps.opened(name)
                            rememberTarget(app,request)
                        }
                        result
                    }
                }
                preview!=null -> {
                    ToolExecutor.clearChat()
                    person=""
                    appHint=""
                    expires=0
                    val target=if(unlocked(app)) VoiceExtras.alias(app,preview) else preview
                    val result=ToolExecutor.execute(app,CommandRouter.Parsed(Action.LAST_CHAT,target))
                    val reviewed=ToolExecutor.previewTarget()
                    if(reviewed!=null) {
                        val exact=ToolExecutor.findContact(app,reviewed,false)
                        if(exact!=null && exact.name.equals(reviewed,true) && VoiceExtras.alias(app,reviewed).equals(reviewed,true)) {
                            appHint="whatsapp"
                            person=reviewed
                            expires=android.os.SystemClock.elapsedRealtime()+60000
                            result
                        } else {
                            ToolExecutor.clearChat()
                            result.substringBefore("\nSay ")+"\nUse the full saved contact name to start a draft."
                        }
                    } else result
                }
                daily==null -> (if(MyNova.teaching()) null else Profile.handle(app,command,cloudTurns)) ?: MyNova.handle(app,command)
                daily.type!="waVisible" -> Daily.execute(app,daily)
                !unlocked(app) -> "Unlock your phone first."
                else -> {
                    val number=com.skydive.assistant.accessibility.MyAccessibilityService.instance?.visibleNumber()
                    if(number==null) "Show one Indian mobile number in a supported app and enable Accessibility."
                    else {
                        val chat=CommandRouter.Parsed(Action.WHATSAPP,number)
                        val answer=ToolExecutor.execute(app,chat,command)
                        if(answer.startsWith("WhatsApp par")) rememberTarget(app,chat)
                        answer
                    }
                }
            }
        }.getOrElse { "Can't access My Nova right now. Check the saved items after unlocking." }
        if(personal==null) Bus.pushUser(command)
        Bus.heardText.value = if(personal==null) command else "My Nova"
        Bus.resetReply()
        Bus.setStatus(Bus.Status.THINKING)
        fun elapsed() = ((System.nanoTime() - started) / 1_000_000).coerceAtLeast(1L)
        fun finish(answer: String, action: Action, first: Long = 0) {
            val duration = elapsed()
            Bus.replyText.value = answer
            if(personal==null && action!=Action.LAST_CHAT) Bus.pushAssistant(answer)
            Bus.lastLatencyMs.value = if (first > 0) first else duration
            val label = if (action == Action.UNKNOWN) "AI" else action.name.lowercase().replace('_',' ')
            timings.value = (listOf(if (first > 0) "AI · first $first ms · total $duration ms"
                else "$label · $duration ms") + timings.value).take(30)
            Bus.isStreaming.value = false
            idle()
            display(action)
        }

        if (android.os.SystemClock.elapsedRealtime() > expires) { person = ""; appHint = "" }
        if(personal!=null) {
            finish(personal,Action.HELP)
            return
        }
        VoiceExtras.action(app,command)?.let { finish(it,Action.HELP);return }
        val routines=app.getSharedPreferences("nova_routines",0)
        val lower=command.lowercase().trimEnd('.','!','?')
        val learn=LiteCommands.routine(command)
        if(learn!=null || lower.startsWith("learn routine ") || lower.startsWith("save routine ")) {
            if(!unlocked(app) || learn==null || LiteCommands.routinePlan(learn.second)==null) {
                finish("Unlock and use up to five local steps. Try Learn routine study means brightness 45% then volume 20%.",Action.CLARIFY)
            } else {
                if(routines.getString(learn.first,null)!=learn.second) Profile.forget(app,learn.first)
                routines.edit().putString(learn.first,learn.second).apply()
                com.skydive.assistant.data.PersonalStore.changed()
                finish("Saved on this phone. Say Run routine "+learn.first,Action.HELP)
            }
            return
        }
        if(lower=="show routines" || lower=="list routines") {
            finish(if(!unlocked(app)) "Unlock first." else routines.all.entries.joinToString("\n"){it.key+" · "+it.value}.ifEmpty{"No saved routines."},Action.HELP)
            return
        }
        if(lower.startsWith("forget routine ")) {
            if(unlocked(app)) Profile.forget(app,lower.removePrefix("forget routine "))
            if(unlocked(app)) routines.edit().remove(lower.removePrefix("forget routine ")).apply()
            com.skydive.assistant.data.PersonalStore.changed()
            finish(if(unlocked(app)) "Routine removed if saved." else "Unlock first.",Action.HELP)
            return
        }
        val routine=if(lower.startsWith("run routine ")) {
            val body=routines.getString(lower.removePrefix("run routine "),null)
            if(!unlocked(app) || body==null) { finish("Unlock and say Show routines.",Action.CLARIFY);return }
            LiteCommands.routinePlan(body)?.also { Profile.record(app,lower.removePrefix("run routine ")) } ?: run { finish("Routine unavailable.",Action.CLARIFY);return }
        } else null
        val explicit=lower.startsWith("ask gemini ")
        val steps=if(explicit || routine!=null || repeat) null else TaskPlan.parse(command,appHint,person)?.map { step ->
            if(step.kind==TaskPlan.Kind.PLAY && TaskPlan.favorite.matches(step.value))
                step.copy(value=SettingsStore.prefs(app).getString("favoriteSong","").orEmpty())
            else step
        }
        val start=steps?.firstOrNull()
        if(start?.kind !in setOf(TaskPlan.Kind.PICK,TaskPlan.Kind.OPTIONS)) ScreenVoice.listing=null
        if(start?.kind==TaskPlan.Kind.ERROR) { finish(start.value,Action.CLARIFY);return }
        if(steps!=null && steps.any { it.kind==TaskPlan.Kind.PLAY && it.value.isBlank() }) {
            finish("Set Favourite song in Settings first. No steps started.",Action.CLARIFY)
            return
        }
        if(steps!=null && start!=null && start.kind!=TaskPlan.Kind.CHAT) {
            appHint=when(start.kind) {
                TaskPlan.Kind.CHROME -> "chrome"
                TaskPlan.Kind.YOUTUBE -> "youtube"
                TaskPlan.Kind.PLAY -> "metrolist"
                else -> appHint
            }
            expires=android.os.SystemClock.elapsedRealtime()+60000
            launchSteps(app,steps)
            display(Action.CLARIFY)
            return
        }
        val plan = routine ?: if(explicit) listOf(CommandRouter.Parsed(Action.UNKNOWN)) else if(start!=null)
            listOf(CommandRouter.Parsed(Action.WHATSAPP,start.value,start.body)) else NovaPlan.plan(command,appHint,person)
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
                if(hit==null) { finish(ToolExecutor.suggestContact(app,requested),parsed.action);return }
                val wa=parsed.action==Action.WHATSAPP
                val number=LiteCommands.phone(hit.phone)
                if(number==null) { finish("Please use a standard phone number.",parsed.action);return }
                val request=parsed.copy(arg=if(wa) hit.name else number)
                if(wa) {
                    val opened=ToolExecutor.execute(app,parsed.copy(arg=number),command)
                    if(!opened.startsWith("WhatsApp par")) { finish(opened,parsed.action);return }
                    rememberTarget(app,request)
                }
                queue=steps?.drop(1).orEmpty()
                offer(request)
                val title=if(wa) "WhatsApp draft" else parsed.action.name
                finish("$title · ${hit.name} · $number\n${parsed.arg2}${summary()}\nSay ${if(wa) "Send it" else "Confirm"} or Cancel · 20s",parsed.action)
                return
            }
            if (repeat || parsed.action == Action.CLEAR_NOTIFICATIONS) {
                proposal.value = parsed
                finish("Review in Skydive · " + listOf(parsed.action.name,parsed.arg,parsed.arg2)
                    .filter { it.isNotBlank() }.joinToString(" · "), parsed.action)
                return
            }
            val answer=ToolExecutor.execute(app, parsed, command)
            if(parsed.action==Action.OPEN_APP && answer.endsWith("khol diya 📱")) apps.opened(parsed.arg)
            if(parsed.action!=Action.WHATSAPP || answer.startsWith("WhatsApp par")) rememberTarget(app, parsed)
            else { person=""; appHint="" }
            finish(answer, parsed.action)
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
        AiClient(settings,Profile.style(app)).streamChat(cloudTurns, if(explicit) command.drop(11).trim() else command, object : AiClient.StreamCallback {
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
