package com.skydive.assistant.overlay

import android.content.Context
import android.graphics.Color
import android.graphics.PixelFormat
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.view.WindowManager
import android.widget.Button
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import androidx.core.content.ContextCompat
import com.skydive.assistant.R
import com.skydive.assistant.state.AssistantBus
import kotlin.math.abs

/**
 * Floating bubble + drop-down panel, drawn over every other app — this is
 * the "if he wants to talk to me, he writes the text on the screen" surface.
 *
 *  - Bubble: draggable orb. Tap it to expand/collapse the panel.
 *  - Panel: live status, what you said, and the streaming reply text over
 *    any app (WhatsApp, YouTube, browser…).
 *
 * Traditional Views (not Compose) because overlay windows have no
 * Activity/LifecycleOwner — this keeps it rock solid on every OEM skin.
 */
class OverlayController(
    private val context: Context,
    private val onPushToTalk: () -> Unit,
    private val onOpenApp: () -> Unit
) {

    private val windowManager =
        context.getSystemService(Context.WINDOW_SERVICE) as WindowManager
    private val mainHandler = Handler(Looper.getMainLooper())

    private var bubbleView: View? = null
    private var panelView: View? = null
    private var bubbleParams: WindowManager.LayoutParams? = null
    private var panelParams: WindowManager.LayoutParams? = null

    private lateinit var titleView: TextView
    private lateinit var heardView: TextView
    private lateinit var replyView: TextView

    @Volatile
    var running = false
        private set

    fun canDraw(): Boolean {
        // Official check for the "Display over other apps" permission.
        // (AppOps-based checks can report stale state on some OEM builds
        // right after the user toggles it in Settings, which left the
        // bubble never appearing even after permission was granted.)
        return try {
            Settings.canDrawOverlays(context)
        } catch (_: Exception) {
            false
        }
    }

    fun start() {
        if (running || !canDraw()) return
        running = true
        mainHandler.post {
            try {
                showBubble()
                showPanel()
            } catch (_: Exception) {
                running = false
            }
        }
    }

    fun stop() {
        running = false
        mainHandler.post {
            removeSafely(bubbleView)
            removeSafely(panelView)
            bubbleView = null
            panelView = null
        }
    }

    fun updateStatus(status: AssistantBus.Status, assistantName: String) {
        mainHandler.post {
            if (!::titleView.isInitialized) return@post
            titleView.text = when (status) {
                AssistantBus.Status.IDLE -> "$assistantName • band hai"
                AssistantBus.Status.LISTENING -> "$assistantName • sun raha hai… bolo \"Hey $assistantName\""
                AssistantBus.Status.HEARD -> "$assistantName • sun raha hai…"
                AssistantBus.Status.THINKING -> "$assistantName • soch raha hai…"
                AssistantBus.Status.REPLYING -> "$assistantName • likh raha hai…"
                AssistantBus.Status.ERROR -> "$assistantName • ek dikkat hai"
            }
        }
    }

    fun updateHeard(text: String) {
        mainHandler.post {
            if (::heardView.isInitialized) {
                heardView.text = if (text.isBlank()) "" else "🎙️ $text"
            }
        }
    }

    fun updateReply(text: String) {
        mainHandler.post {
            if (::replyView.isInitialized) {
                replyView.text = text
            }
        }
    }

    /** Expand the panel (called automatically when a reply starts streaming). */
    fun expandPanel() {
        mainHandler.post {
            if (panelView == null && running) {
                try {
                    showPanel()
                } catch (_: Exception) {
                }
            }
        }
    }

    // ---- Bubble ---------------------------------------------------------------

    private fun showBubble() {
        if (bubbleView != null) return
        val sizePx = (56 * context.resources.displayMetrics.density).toInt()
        val bubble = TextView(context).apply {
            text = "🎙"
            textSize = 22f
            gravity = Gravity.CENTER
            setTextColor(Color.WHITE)
            background = ContextCompat.getDrawable(context, R.drawable.bubble_bg)
        }
        val params = WindowManager.LayoutParams(
            sizePx, sizePx,
            WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE,
            PixelFormat.TRANSLUCENT
        ).apply {
            gravity = Gravity.TOP or Gravity.START
            x = context.resources.displayMetrics.widthPixels - sizePx - 24
            y = 180
        }
        var lastRawX = 0f
        var lastRawY = 0f
        var startX = 0
        var startY = 0
        var downAt = 0L
        bubble.setOnTouchListener { _, event ->
            when (event.action) {
                MotionEvent.ACTION_DOWN -> {
                    lastRawX = event.rawX
                    lastRawY = event.rawY
                    startX = params.x
                    startY = params.y
                    downAt = System.currentTimeMillis()
                    true
                }
                MotionEvent.ACTION_MOVE -> {
                    params.x = startX + (event.rawX - lastRawX).toInt()
                    params.y = startY + (event.rawY - lastRawY).toInt()
                    try {
                        windowManager.updateViewLayout(bubble, params)
                    } catch (_: Exception) {
                    }
                    true
                }
                MotionEvent.ACTION_UP -> {
                    val moved = abs(event.rawX - lastRawX) + abs(event.rawY - lastRawY)
                    val quick = System.currentTimeMillis() - downAt < 350
                    if (moved < 12 && quick) togglePanel()
                    true
                }
                else -> false
            }
        }
        bubbleParams = params
        windowManager.addView(bubble, params)
        bubbleView = bubble
    }

    // ---- Panel ------------------------------------------------------------------

    private fun showPanel() {
        if (panelView != null) return
        val density = context.resources.displayMetrics.density
        fun dp(v: Int) = (v * density).toInt()

        val root = LinearLayout(context).apply {
            orientation = LinearLayout.VERTICAL
            background = ContextCompat.getDrawable(context, R.drawable.panel_bg)
            setPadding(dp(16), dp(12), dp(16), dp(12))
        }
        titleView = TextView(context).apply {
            textSize = 13f
            setTextColor(Color.parseColor("#C2410C"))
        }
        heardView = TextView(context).apply {
            maxLines = 2
            textSize = 14f
            setTextColor(Color.parseColor("#7A7168"))
        }
        replyView = TextView(context).apply {
            textSize = 16f
            setTextColor(Color.parseColor("#17130E"))
            setLineSpacing(0f, 1.15f)
            text = AssistantBus.replyText.value.ifBlank { "Yahan $currentName ka jawab dikhega…" }
        }
        val scroll = ScrollView(context).apply {
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, dp(180)
            )
            addView(replyView)
        }
        val buttons = LinearLayout(context).apply {
            orientation = LinearLayout.HORIZONTAL
            setPadding(0, dp(8), 0, 0)
        }
        val talkBtn = Button(context).apply {
            text = "🎙️ Bolna hai"
            setOnClickListener { onPushToTalk() }
        }
        val openBtn = Button(context).apply {
            text = "App kholo"
            setOnClickListener { onOpenApp() }
        }
        val closeBtn = Button(context).apply {
            text = "Band karo"
            setOnClickListener { togglePanel() }
        }
        listOf(talkBtn, openBtn, closeBtn).forEachIndexed { index, button ->
            button.isAllCaps = false
            button.text = listOf("Talk", "Open", "Hide")[index]
            button.textSize = 13f
            button.setTextColor(if (index == 0) Color.WHITE else Color.parseColor("#17130E"))
            button.backgroundTintList = android.content.res.ColorStateList.valueOf(
                Color.parseColor(if (index == 0) "#17130E" else "#FFE8D9"))
        }
        buttons.addView(talkBtn, LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f))
        buttons.addView(openBtn, LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f))
        buttons.addView(closeBtn, LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f))

        root.addView(titleView)
        root.addView(heardView)
        root.addView(scroll)
        root.addView(buttons)

        val widthPx = context.resources.displayMetrics.widthPixels - dp(32)
        val params = WindowManager.LayoutParams(
            widthPx,
            WindowManager.LayoutParams.WRAP_CONTENT,
            WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE,
            PixelFormat.TRANSLUCENT
        ).apply {
            gravity = Gravity.TOP or Gravity.CENTER_HORIZONTAL
            y = dp(72)
        }
        panelParams = params
        windowManager.addView(root, params)
        panelView = root
        updateHeard(AssistantBus.heardText.value)
        updateStatus(AssistantBus.status.value, currentName)
    }

    private fun togglePanel() {
        if (panelView != null) {
            removeSafely(panelView)
            panelView = null
        } else {
            mainHandler.post {
                try {
                    showPanel()
                } catch (_: Exception) {
                }
            }
        }
    }

    private fun removeSafely(view: View?) {
        if (view == null) return
        try {
            windowManager.removeView(view)
        } catch (_: Exception) {
        }
    }

    private val currentName: String
        get() = com.skydive.assistant.data.SettingsStore
            .load(context).assistantName
}
