package com.skydive.assistant.accessibility

import android.graphics.Rect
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
    private val buttons by lazy { sorted(nodes.filter { it.isClickable && !it.isEditable && label(it).isNotBlank() &&
        !Regex("""(?i)\b(send|delete|confirm|purchase|allow|install|transfer|pay|buy|call|submit|subscribe)\b""").containsMatchIn(label(it)) }) }
    fun controls()=buttons.take(5).mapIndexed { i,n -> "${i+1}. "+label(n).take(40) }.joinToString("\n")
    fun choose(index:Int,video:Boolean):Boolean {
        val candidates=if(!video) buttons else sorted(nodes.filter {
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
