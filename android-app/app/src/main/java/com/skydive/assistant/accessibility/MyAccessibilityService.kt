package com.skydive.assistant.accessibility

import android.accessibilityservice.AccessibilityService
import android.accessibilityservice.GestureDescription
import android.graphics.Bitmap
import android.graphics.Path
import android.os.Build
import android.os.Bundle
import android.view.accessibility.AccessibilityEvent
import android.view.accessibility.AccessibilityNodeInfo
import androidx.annotation.RequiresApi
import java.util.concurrent.Executors

/**
 * The "hands" of Skydive. When the user enables this service in Android
 * Settings → Accessibility, Skydive can:
 *  - press Home / Back / Recents / Notifications / Lock screen
 *  - tap whatever is on screen by its text ("tap Settings")
 *  - type into the focused field ("type karo hello")
 *  - scroll, take screenshots (Android 11+)
 *
 * This is what makes it feel like the desktop "computer-use" assistants:
 * voice in, real phone actions out. Nothing leaves the device except
 * through the user's own AI API key.
 */
class MyAccessibilityService : AccessibilityService() {

    override fun onServiceConnected() {
        instance = this
    }

    override fun onDestroy() {
        if (instance === this) instance = null
        super.onDestroy()
    }

    override fun onAccessibilityEvent(event: AccessibilityEvent?) {
        // We only *read* the window on demand (clickByText etc.); events are
        // not needed for decisions, so nothing to do here.
    }

    override fun onInterrupt() {
        // Required override; nothing to interrupt.
    }

    fun performGlobal(action: Int): Boolean = performGlobalAction(action)

    /** Tap the first on-screen element whose text/content-desc matches [query]. */
    fun visibleNumber():String? {
        val root=rootInActiveWindow ?: return null
        if(root.packageName?.toString() !in setOf("com.android.chrome","com.google.android.apps.maps","com.google.android.contacts","com.android.contacts","com.google.android.dialer","com.android.dialer","com.whatsapp")) return null
        val numbers=mutableSetOf<String>()
        val pattern=Regex("""(?<![\d.])(?:\+?91[ -]?)?[6-9](?:[ -]?\d){9}(?![\d.])""")
        var budget=600
        fun visit(node:AccessibilityNodeInfo,depth:Int) {
            if(--budget<0 || depth>32 || node.isPassword || node.isEditable || numbers.size>1) return
            if(node.isVisibleToUser) {
                val label=node.text?.toString()?.trim().orEmpty()
                if(label.length in 10..45 && !label.contains("OTP",true) && !label.contains("code",true)) {
                    pattern.findAll(label).forEach { numbers.add(it.value.filter(Char::isDigit)) }
                }
            }
            for(i in 0 until node.childCount) {
                if(budget<=0) break
                node.getChild(i)?.let { visit(it,depth+1) }
            }
        }
        visit(root,0)
        return if(budget<=0) null else numbers.singleOrNull()
    }

    /** Only the foreground, unchanged draft for the requested chat can be submitted. */
    fun submitDraft(name:String,body:String,edit:String?=null,checkOnly:Boolean=false):Boolean {
        val root=rootInActiveWindow ?: return false
        val pkg=com.skydive.assistant.brain.VoiceExtras.whatsapp(this)
        if(root.packageName?.toString()!=pkg || name.isBlank() || body.isBlank()) return false
        fun visible(id:String)=root.findAccessibilityNodeInfosByViewId(pkg+":id/"+id)
            .filter { it.isVisibleToUser && it.isEnabled && !it.isPassword && it.packageName?.toString()==pkg }.singleOrNull()
        val title=visible("conversation_contact_name") ?: return false
        val input=visible("entry") ?: return false
        val send=visible("send")
        val shown=title.text?.toString()?.trim() ?: return false
        if(!shown.equals(name,true) && (com.skydive.assistant.brain.LiteCommands.phone(name)==null ||
            com.skydive.assistant.brain.LiteCommands.phone(name)!=com.skydive.assistant.brain.LiteCommands.phone(shown))) return false
        if(!input.isEditable || input.text?.toString().orEmpty()!=body) return false
        if(checkOnly) return true
        if(edit!=null) return input.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT,Bundle().apply {
            putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE,edit)
        })
        if(send==null || !send.isClickable) return false
        return send.performAction(AccessibilityNodeInfo.ACTION_CLICK)
    }

    fun openVisibleLink(index:Int):String {
        val root=rootInActiveWindow ?: return "Open a browser page first."
        val browser=root.packageName?.toString()
        if(browser !in setOf("com.android.chrome","com.chrome.beta","org.mozilla.firefox","com.google.android.googlequicksearchbox","com.microsoft.emmx","com.mi.globalbrowser"))
            return "Open the search results in Chrome first."
        data class Target(val node:AccessibilityNodeInfo,val top:Int,val left:Int,val heading:Boolean)
        val found=mutableListOf<Target>()
        var budget=1200
        fun visit(node:AccessibilityNodeInfo, depth:Int, web:Boolean) {
            if(depth>38 || --budget<0 || node.isPassword || node.isEditable) return
            val page=web || node.className?.toString()?.contains("WebView")==true
            val role=node.extras.getCharSequence("AccessibilityNodeInfo.roleDescription")?.toString().orEmpty()
            val heading=android.os.Build.VERSION.SDK_INT>=28 && node.isHeading
            val link=role.equals("link",true) || role=="लिंक" || node.text is android.text.Spanned &&
                (node.text as android.text.Spanned).getSpans(0,(node.text?.length ?: 0),android.text.style.URLSpan::class.java).isNotEmpty()
            if(node.isVisibleToUser && node.isEnabled && (link || (page && heading))) {
                var candidate:AccessibilityNodeInfo?=node
                var hops=0
                while(candidate!=null && !candidate.isClickable && hops++<3) candidate=candidate.parent
                val target=candidate
                if(target!=null && target.isClickable && target.isEnabled && target.isVisibleToUser && !target.isEditable &&
                    target.className?.toString()?.contains("WebView")!=true) {
                    val rect=android.graphics.Rect()
                    target.getBoundsInScreen(rect)
                    if(!rect.isEmpty) found.add(Target(target,rect.top,rect.left,heading))
                }
            }
            for(i in 0 until node.childCount) {
                if(budget<=0) break
                node.getChild(i)?.let { visit(it,depth+1,page) }
            }
        }
        visit(root,0,false)
        val targets=found.filter { it.heading }.ifEmpty { found }
            .sortedWith(compareBy<Target> { it.top }.thenBy { it.left }).distinctBy { it.node }
        val item=targets.getOrNull(index-1) ?: return "I couldn't identify visible link $index. Try saying click followed by its title."
        return if(item.node.refresh() && item.node.isVisibleToUser && item.node.packageName?.toString()==browser &&
            item.node.performAction(AccessibilityNodeInfo.ACTION_CLICK)) "Selected visible link $index."
            else "The page changed. Please try again."
    }

    fun clickByText(query: String): Boolean {
        val root = rootInActiveWindow ?: return false
        val q = query.trim().lowercase()
        if (q.isEmpty()) return false

        // Fast path: framework text search.
        try {
            val byText = root.findAccessibilityNodeInfosByText(query)
            for (node in byText) {
                if (clickNodeOrParent(node)) return true
            }
        } catch (_: Exception) {
        }
        // Fallback: walk the tree matching text OR content description.
        return walk(root) { node ->
            val text = node.text?.toString()?.lowercase()
            val desc = node.contentDescription?.toString()?.lowercase()
            (text != null && text.contains(q)) || (desc != null && desc.contains(q))
        }?.let { clickNodeOrParent(it) } ?: false
    }

    private fun clickNodeOrParent(node: AccessibilityNodeInfo?): Boolean {
        var current = node
        var hops = 0
        while (current != null && hops < 12) {
            if (current.isClickable) {
                return current.performAction(AccessibilityNodeInfo.ACTION_CLICK)
            }
            // Disabled nodes can't be clicked; keep walking to the parent.
            current = current.parent
            hops++
        }
        return node?.performAction(AccessibilityNodeInfo.ACTION_CLICK) ?: false
    }

    private fun walk(
        node: AccessibilityNodeInfo?,
        predicate: (AccessibilityNodeInfo) -> Boolean
    ): AccessibilityNodeInfo? {
        if (node == null) return null
        if (predicate(node)) return node
        for (i in 0 until node.childCount) {
            val found = walk(node.getChild(i), predicate)
            if (found != null) return found
        }
        return null
    }

    /** Tap raw pixel coordinates (lower-level gesture). */
    fun tapAt(x: Float, y: Float): Boolean {
        val path = Path().apply { moveTo(x, y) }
        val gesture = GestureDescription.Builder()
            .addStroke(GestureDescription.StrokeDescription(path, 0, 80))
            .build()
        return dispatchGesture(gesture, null, null)
    }

    /** Type [text] into the currently focused editable field. */
    fun typeText(text: String): Boolean {
        val root = rootInActiveWindow ?: return false
        val focused = findFocusedEditable(root) ?: return false
        val args = Bundle().apply {
            putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, text)
        }
        return focused.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, args)
    }

    private fun findFocusedEditable(node: AccessibilityNodeInfo?): AccessibilityNodeInfo? {
        if (node == null) return null
        if(node.isPassword) return null
        if (node.isFocused && node.isEditable && node.isEnabled && node.isVisibleToUser) return node
        for (i in 0 until node.childCount) {
            val found = findFocusedEditable(node.getChild(i))
            if (found != null) return found
        }
        return null
    }

    /** Scroll the active scrollable view. forward=true → content moves down. */
    fun scroll(forward: Boolean): Boolean {
        val root = rootInActiveWindow ?: return false
        val scrollable = walk(root) { it.isScrollable } ?: return false
        val action = if (forward) {
            AccessibilityNodeInfo.ACTION_SCROLL_FORWARD
        } else {
            AccessibilityNodeInfo.ACTION_SCROLL_BACKWARD
        }
        return scrollable.performAction(action)
    }

    /** Android 11+ screenshot. Callback receives an ARGB bitmap or null. */
    fun takeScreenshot(onDone: (Bitmap?) -> Unit) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) {
            onDone(null)
            return
        }
        try {
            takeScreenshotCompat(onDone)
        } catch (_: Exception) {
            onDone(null)
        }
    }

    @RequiresApi(Build.VERSION_CODES.R)
    private fun takeScreenshotCompat(onDone: (Bitmap?) -> Unit) {
        val executor = Executors.newSingleThreadExecutor()
        takeScreenshot(
            android.view.Display.DEFAULT_DISPLAY,
            executor,
            object : AccessibilityService.TakeScreenshotCallback {
                override fun onSuccess(result: ScreenshotResult) {
                    try {
                        val hardwareBuffer = result.hardwareBuffer
                        val bitmap = Bitmap.wrapHardwareBuffer(hardwareBuffer, null)
                        hardwareBuffer.close()
                        val software = bitmap?.copy(Bitmap.Config.ARGB_8888, false)
                        onDone(software)
                    } catch (_: Exception) {
                        onDone(null)
                    } finally {
                        executor.shutdown()
                    }
                }

                override fun onFailure(errorCode: Int) {
                    executor.shutdown()
                    onDone(null)
                }
            }
        )
    }

    companion object {
        @Volatile
        var instance: MyAccessibilityService? = null

        const val GLOBAL_HOME = AccessibilityService.GLOBAL_ACTION_HOME
        const val GLOBAL_BACK = AccessibilityService.GLOBAL_ACTION_BACK
        const val GLOBAL_RECENTS = AccessibilityService.GLOBAL_ACTION_RECENTS
        const val GLOBAL_NOTIFICATIONS = AccessibilityService.GLOBAL_ACTION_NOTIFICATIONS
        const val GLOBAL_LOCK_SCREEN = AccessibilityService.GLOBAL_ACTION_LOCK_SCREEN
    }
}
