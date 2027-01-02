package com.skydive.assistant.brain

import android.app.KeyguardManager
import android.content.Context
import android.media.AudioManager
import com.skydive.assistant.accessibility.MyAccessibilityService
import com.skydive.assistant.accessibility.ScreenTools
import com.skydive.assistant.brain.CommandRouter.Action
import com.skydive.assistant.brain.CommandRouter.Parsed
import com.skydive.assistant.brain.TaskPlan.Kind
import com.skydive.assistant.brain.TaskPlan.Step
import kotlinx.coroutines.*

/** Runs only local, typed steps. Polls observations, never repeats a side effect on timeout. */
class TaskRunner(private val context:Context,private val steps:List<Step>,
                 private val report:(String,Boolean)->Unit) {
    private var job:Job?=null
    private var paused=false
    private var lastPackage=""
    private val notes=mutableListOf<String>()
    private var index=0
    private val current get()=steps[index]
    private val service get()=MyAccessibilityService.instance
    private fun checkUnlocked() {
        if(context.getSystemService(KeyguardManager::class.java)?.isDeviceLocked!=false) error("Unlock before continuing.")
    }
    private suspend fun checkpoint() {
        currentCoroutineContext().ensureActive()
        while(paused) delay(120)
        checkUnlocked()
    }
    private suspend fun observe(times:Int=15, test:()->Boolean):Boolean {
        repeat(times) {
            delay(350)
            checkpoint()
            if(test()) return true
        }
        return false
    }
    private fun screen():ScreenTools {
        val snapshot=ScreenTools(service ?: error("Enable Nova Accessibility for this step."))
        check(snapshot.ready){"This screen is unavailable or protected."}
        check(lastPackage.isEmpty() || snapshot.pkg==lastPackage){"The active app changed."}
        lastPackage=snapshot.pkg
        return snapshot
    }
    private fun status()="Step ${index+1} of ${steps.size} · "+ current.kind.name.lowercase()+" "+current.value
    fun pause(value:Boolean) {
        paused=value
        report(if(value) "Paused · Say Continue or Cancel." else status(),false)
    }
    fun cancel(){job?.cancel()}
    fun start(afterChat:String?=null) {
        job=CoroutineScope(Dispatchers.Main).launch {
            try {
                if(afterChat!=null) {
                    report("Send tapped · checking WhatsApp…",false)
                    check(observe(9){service?.submitDraft(afterChat,"",checkOnly=true)==true}) {
                        "Send was tapped once. Check WhatsApp before continuing."
                    }
                    notes.add("WhatsApp composer cleared. Delivery unconfirmed.")
                }
                for(i in steps.indices) {
                    index=i
                    checkpoint()
                    report(status(),false)
                    val result=perform(current,steps.getOrNull(i+1))
                    notes.add(result)
                    if(i<steps.lastIndex) delay(450)
                }
                report(notes.joinToString("\n"),true)
            } catch(e:CancellationException){ throw e }
            catch(e:Exception){
                val hint=if(e is IllegalStateException) e.message else "Android couldn't complete this action."
                report((notes+"Stopped at step ${index+1}. $hint").joinToString("\n"),true)
            }
        }
    }
    private suspend fun perform(step:Step,next:Step?):String {
        val value=step.value
        when(step.kind) {
            Kind.CHROME,Kind.YOUTUBE -> {
                val browser=step.kind==Kind.CHROME
                val launch=ToolExecutor.execute(context,Parsed(if(browser) Action.CHROME_TAB else Action.PLAY_MEDIA,value))
                if(next==null) return launch
                lastPackage=if(browser) "com.android.chrome" else "com.google.android.youtube"
                check(service!=null){"Enable Accessibility to follow the search."}
                check(observe(22){
                    val page=service?.let { ScreenTools(it) }
                    page!=null && page.pkg==lastPackage && page.ready && value.isNotBlank() && page.contains(value)
                }){"Couldn't verify results for “$value”. Wait for them to load and say the next step."}
                return "Found search · $value"
            }
            Kind.LINK,Kind.VIDEO,Kind.BUTTON -> {
                val n=value.toInt()
                val page=screen()
                if(step.kind==Kind.VIDEO) check(page.pkg=="com.google.android.youtube"){"Open YouTube search results first."}
                val before=page.signature()
                val label=if(step.kind==Kind.LINK) {
                    val msg=service?.openVisibleLink(n) ?: error("Enable Accessibility.")
                    check(msg.startsWith("Selected")){msg}
                    msg
                } else {
                    check(page.choose(n,step.kind==Kind.VIDEO)){"Couldn't identify item $n. Try its title."}
                    "Tapped ${step.kind.name.lowercase()} $n."
                }
                if(next!=null) {
                    check(observe { val p=service?.let { ScreenTools(it) }
                        p!=null && p.ready && p.pkg==lastPackage && p.signature()!=before
                    }){"The page didn't change. I won't tap twice."}
                    delay(650)
                }
                return label
            }
            Kind.FIND -> {
                repeat(9) { pass ->
                    checkpoint()
                    val p=screen()
                    if(p.contains(value)) return "Found “$value”."
                    if(pass==8 || !p.down()) error("Couldn't find “$value” on this page.")
                    delay(550)
                }
                error("End of page.")
            }
            Kind.PHONE -> {
                screen()
                return service?.visibleNumber()?.let{"Visible number · $it"} ?: error("I need one clearly visible Indian mobile number.")
            }
            Kind.OPTIONS -> return screen().options(value,step.body)
            Kind.PICK -> return screen().selectListed(value.toInt())
            Kind.NAMED -> {
                var page=screen()
                var hits=page.matching(value)
                // Only re-read a missing control. Never retry a click.
                if(hits.isEmpty()) observe(5) {
                    page=screen()
                    hits=page.matching(value)
                    hits.isNotEmpty()
                }
                if(hits.size!=1) {
                    val message=if(hits.isEmpty()) "Couldn't find “$value”. " else "Which one? "
                    error(message+page.options(subset=hits.ifEmpty { page.matching("") }))
                }
                val before=page.signature()
                val result=page.tap(hits.single())
                if(next!=null) {
                    check(observe(10){
                        val updated=service?.let { ScreenTools(it) }
                        updated!=null && updated.ready && updated.pkg==lastPackage && updated.signature()!=before
                    }){"Tapped once. Could not verify a new page in the same app. Remaining steps cancelled."}
                }
                return result
            }
            Kind.HOLD -> {
                check(screen().hold(value)){"No unique long-press target for “$value”."}
                return "Long-pressed $value."
            }
            Kind.PLAY -> {
                val result=Metro.search(context,value,true)
                check(result.startsWith("Asked")) { result }
                if(com.skydive.assistant.notifications.NotificationsListener.instance==null) {
                    if(next!=null) error("Playback requested. Enable Notification access to verify it before adjusting volume.")
                    return result+" Playback unverified."
                }
                var title=""
                val matched=observe(20) {
                    title=Playback.title(Playback.active(context,Playback.METRO))
                    title.isNotBlank() && title.contains(value,true)
                }
                if(!matched && next==null) return result+" Couldn't verify the track."
                check(matched){"Couldn't verify playback of “$value”. Volume unchanged."}
                return "Playing · $title"
            }
            Kind.VOLUME -> {
                val audio=context.getSystemService(AudioManager::class.java) ?: error("Audio unavailable.")
                val stream=AudioManager.STREAM_MUSIC
                val max=audio.getStreamMaxVolume(stream)
                val target=(value.toInt()*max+50)/100
                audio.setStreamVolume(stream,target,0)
                check(observe(3){audio.getStreamVolume(stream)==target}){"Volume change wasn't confirmed."}
                return "Media volume · $target of $max"
            }
            Kind.MEDIA -> return Playback.control(context,value)
            else -> error("Unsupported step.")
        }
    }
}
