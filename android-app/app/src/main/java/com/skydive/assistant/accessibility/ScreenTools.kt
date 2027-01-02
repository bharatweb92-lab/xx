package com.skydive.assistant.accessibility

import android.graphics.Rect
import com.skydive.assistant.brain.ScreenVoice
import android.os.SystemClock
import android.view.accessibility.AccessibilityNodeInfo as Node

/** Short-lived snapshot, never stored in preferences or included in an AI request. */
class ScreenTools(private val service:MyAccessibilityService) {
    private val root=service.rootInActiveWindow
    val pkg=root?.packageName?.toString().orEmpty()
    private val nodes=mutableListOf<Node>()
    private var budget=460
    private val unsafe=Regex("""(?i)password|passcode|\botp\b|verification code|one.time code|\bpin\b|pay now|banking|permission controller""")
    private fun label(n:Node)=n.text?.toString()?.trim().orEmpty().ifBlank { n.contentDescription?.toString()?.trim().orEmpty() }.take(160)
    private var blocked=false
    private fun visit(n:Node,d:Int) {
        if(--budget<0 || d>36 || blocked) return
        if(n.isPassword || (n.isVisibleToUser && !n.isEditable && unsafe.containsMatchIn(label(n)))) {blocked=true;return}
        if(n.isVisibleToUser && n.isEnabled && n.packageName?.toString()==pkg) nodes+=n
        for(i in 0 until n.childCount) {
            if(budget<=0 || blocked) break
            n.getChild(i)?.let{visit(it,d+1)}
        }
    }
    init {
        if(pkg.isBlank() || pkg.contains("permissioncontroller") || pkg=="com.android.systemui" ||
            pkg.contains("bank",true) || pkg.contains("wallet",true)) blocked=true
        if(!blocked) root?.let{visit(it,0)}
        if(blocked) nodes.clear()
    }
    val ready get()=nodes.isNotEmpty()
    fun contains(query:String)=query.isNotBlank() && nodes.any {
        !it.isPassword && (label(it).contains(query,true) || (it.viewIdResourceName?.endsWith("/url_bar")==true &&
            (it.text?.toString()?.replace("+"," ")?.contains(query,true)==true)))
    }
    fun signature():Int=nodes.asSequence().filter{!it.isEditable}.map{ label(it) }.filter{it.isNotEmpty()}.take(28).toList().hashCode()
    private fun sorted(items:List<Node>)=items.sortedBy {
        val rect=Rect()
        it.getBoundsInScreen(rect)
        rect.top*10000L+rect.left
    }
    private data class Control(val owner:Node,val source:Node,val name:String)
    private val controls by lazy {
        val groups=linkedMapOf<Node,MutableList<Node>>()
        for(n in nodes) {
            if(n.isEditable || label(n).isBlank()) continue
            var target=n
            var hops=0
            while(!target.isClickable && hops++<3) target=target.parent ?: break
            if(!target.isClickable || target.isEditable || target.isPassword || target.isScrollable ||
                !target.isVisibleToUser || !target.isEnabled || target.packageName?.toString()!=pkg ||
                target.className?.toString()?.contains("WebView")==true) continue
            groups.getOrPut(target){mutableListOf()}.add(n)
        }
        sorted(groups.keys.toList()).mapNotNull { owner ->
            val sources=groups.getValue(owner)
            if(sources.any { !ScreenVoice.allowed(label(it)) }) return@mapNotNull null
            val src=sources.firstOrNull { it==owner } ?: sources.first()
            Control(owner,src,label(src))
        }
    }
    private val view by lazy {
        ScreenVoice.View(pkg,root?.windowId ?: -1,signature(),controls.map {
            val rect=Rect()
            it.owner.getBoundsInScreen(rect)
            listOf(it.name,it.owner.viewIdResourceName,rect).hashCode()
        })
    }
    fun matching(query:String)=ScreenVoice.matches(controls.map{it.name},query)
    fun options(direction:String="",query:String="",subset:List<Int>?=null):String {
        val now=SystemClock.elapsedRealtime()
        val old=ScreenVoice.listing
        val list=if(direction=="next" || direction=="previous") {
            if(old==null || !old.current(now,view)) {
                ScreenVoice.listing=null
                return "The list expired or changed. Say Show visible buttons."
            }
            old.moved(if(direction=="next") 1 else -1)
        } else ScreenVoice.Listing(view,subset ?: matching(query),0,now+30000)
        if(list.targets.isEmpty()) {
            ScreenVoice.listing=null
            return if(query.isBlank()) "No labeled controls available here." else "No button named “$query”. Say Show visible buttons."
        }
        ScreenVoice.listing=list
        val title=runCatching { service.packageManager.getApplicationLabel(service.packageManager.getApplicationInfo(pkg,0)).toString() }.getOrDefault(pkg)
        val lines=list.page().mapIndexed { i,k -> (i+1).toString()+". "+controls[k].name.take(48) }
        val more=if(list.offset+5<list.targets.size) " · More options" else ""
        val back=if(list.offset>0) " · Previous options" else ""
        return "$title · Controls "+(list.offset+1)+"–"+(list.offset+lines.size)+" of "+list.targets.size+"\n"+lines.joinToString("\n")+"\nSay Choose 1$more$back"
    }
    fun selectListed(n:Int):String {
        val old=ScreenVoice.listing ?: error("Say Show visible buttons first.")
        if(!old.current(SystemClock.elapsedRealtime(),view)) {
            ScreenVoice.listing=null
            error("The screen changed or 30 seconds passed. Say Show visible buttons again.")
        }
        val selected=old.pick(n) ?: error("Choose one of the listed numbers.")
        return tap(selected)
    }
    fun tap(index:Int):String {
        val item=controls.getOrNull(index) ?: error("No such control.")
        val n=item.owner
        ScreenVoice.listing=null
        check(service.rootInActiveWindow?.windowId==view.window && item.source.refresh() &&
            label(item.source)==item.name && item.source.isVisibleToUser && n.refresh() && n.isVisibleToUser &&
            n.isEnabled && !n.isEditable && !n.isPassword && n.packageName?.toString()==pkg &&
            n.performAction(Node.ACTION_CLICK)){"Control changed or unavailable. Say Show visible buttons."}
        return "Tapped "+item.name.take(48)
    }
    fun choose(index:Int,video:Boolean):Boolean {
        if(!video) {
            if(index !in 1..controls.size) return false
            tap(index-1)
            return true
        }
        val candidates=sorted(nodes.filter {
            val text=label(it)
            it.isClickable && !it.isEditable && text.length>8 &&
                Regex("""(?i)\b(?:views|minutes?|seconds?|hours?|देखे|मिनट)\b|\d+:\d\d""").containsMatchIn(text) &&
                !Regex("""(?i)\b(ad|sponsored|subscribe|promoted)\b""").containsMatchIn(text)
        })
        val n=candidates.getOrNull(index-1) ?: return false
        return n.refresh() && n.isVisibleToUser && n.packageName?.toString()==pkg && n.performAction(Node.ACTION_CLICK)
    }
    fun hold(text:String):Boolean {
        val n=nodes.singleOrNull { it.isLongClickable && !it.isEditable && label(it).equals(text,true) } ?: return false
        return n.performAction(Node.ACTION_LONG_CLICK)
    }
    fun down():Boolean {
        val target=nodes.filter{it.isScrollable}.maxByOrNull {
            val r=Rect();it.getBoundsInScreen(r); r.height()*r.width()
        } ?: return false
        return target.performAction(Node.ACTION_SCROLL_FORWARD)
    }
}
