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
        if (node.isFocused && node.isEditable) return node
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
