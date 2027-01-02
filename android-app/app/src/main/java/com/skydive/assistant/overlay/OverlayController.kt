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
    private val onCancel: () -> Unit,
    private val onPushToTalk: () -> Unit,
    private val onOpenApp: () -> Unit
) {

    private val windowManager =
        context.getSystemService(Context.WINDOW_SERVICE) as WindowManager
    private val mainHandler = Handler(Looper.getMainLooper())

    private var bubbleView: View? = null
    private var panelView: View? = null
    private val dismiss = Runnable {
        if (!AssistantBus.isStreaming.value && panelView != null && AssistantBus.status.value != AssistantBus.Status.THINKING)
            togglePanel()
    }
    private fun resetTimeout() {
        mainHandler.removeCallbacks(dismiss)
        mainHandler.postDelayed(dismiss, if(com.skydive.assistant.brain.CommandSession.canConfirm()) 20500L else 14500L)
    }
    private var bubbleParams: WindowManager.LayoutParams? = null
    private var panelParams: WindowManager.LayoutParams? = null

    private var confirmButton:TextView?=null
    private lateinit var titleView: TextView
    private lateinit var heardView: TextView
    private lateinit var replyView: TextView

    @Volatile
    var running = false
        private set

    private var capturing=false
    fun captureMode(on:Boolean) {
        capturing=on
        if(on && panelView!=null) togglePanel()
        bubbleView?.visibility=if(on) View.INVISIBLE else View.VISIBLE
    }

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
            } catch (_: Exception) {
                running = false
            }
        }
    }

    fun stop() {
        running = false
        mainHandler.removeCallbacks(dismiss)
        mainHandler.post {
            removeSafely(bubbleView)
            removeSafely(panelView)
            bubbleView = null
            panelView = null
        }
    }

    private var waveform:View?=null
    fun updateStatus(status: AssistantBus.Status, assistantName: String) {
        mainHandler.post {
            if (!::titleView.isInitialized || panelView == null) return@post
            resetTimeout()
            waveform?.invalidate()
            titleView.text = assistantName.uppercase() + "   /   " + when (status) {
                AssistantBus.Status.IDLE -> "Paused"
                AssistantBus.Status.LISTENING -> "Ready"
                AssistantBus.Status.HEARD -> "Listening…"
                AssistantBus.Status.THINKING -> "Working…"
                AssistantBus.Status.REPLYING -> "Writing…"
                AssistantBus.Status.ERROR -> "Check microphone"
            }
        }
    }

    fun updateHeard(text: String) {
        mainHandler.post {
            if (::heardView.isInitialized) {
                heardView.text = if (text.isBlank()) "" else text
            }
        }
    }

    fun updateReply(text: String) {
        mainHandler.post {
            if (::replyView.isInitialized) {
                replyView.text = text
                val active=com.skydive.assistant.brain.CommandSession.canConfirm()
                confirmButton?.text=if(active) "Confirm" else "Open"
                if(active) resetTimeout()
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
            text = "N"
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
        if(capturing) bubble.visibility=View.INVISIBLE
    }

    // ---- Panel ------------------------------------------------------------------

    private fun showPanel() {
        if(capturing) return
        if (panelView != null) return
        val density = context.resources.displayMetrics.density
        fun dp(v: Int) = (v * density).toInt()

        val root = LinearLayout(context).apply {
            orientation = LinearLayout.VERTICAL
            background = android.graphics.drawable.GradientDrawable(
                android.graphics.drawable.GradientDrawable.Orientation.TL_BR,
                intArrayOf(Color.parseColor("#FAFFFCF9"), Color.parseColor("#EFFFF4EB"))
            ).apply {
                cornerRadius = dp(30).toFloat()
                setStroke(dp(1),Color.parseColor("#FFCAAB"))
            }
            clipToOutline = true
            setPadding(dp(19),dp(14),dp(19),dp(12))
            setOnTouchListener { _, _ -> resetTimeout(); false }
        }
        val heading = LinearLayout(context).apply { gravity = Gravity.CENTER_VERTICAL }
        val wave = object: View(context) {
            val pen=android.graphics.Paint(android.graphics.Paint.ANTI_ALIAS_FLAG).apply {
                color=Color.parseColor("#D65D32")
                strokeCap=android.graphics.Paint.Cap.ROUND
                strokeWidth=dp(3).toFloat()
            }
            override fun onDraw(canvas: android.graphics.Canvas) {
                val active=AssistantBus.status.value == AssistantBus.Status.HEARD || AssistantBus.isStreaming.value
                val time=android.os.SystemClock.uptimeMillis()/190.0
                for(i in 0..8) {
                    val x=dp(3+i*6).toFloat()
                    val h=if(active) (0.16+0.5*abs(kotlin.math.sin(time+i*0.78))+0.32*AssistantBus.level.value).toFloat()
                        else 0.2f+0.6f*(1f-abs(i-4)/4f)
                    canvas.drawLine(x,height*(1-h)/2,x,height*(1+h)/2,pen)
                }
                if(active && isShown) postInvalidateDelayed(50L)
            }
        }
        waveform=wave
        heading.addView(wave,LinearLayout.LayoutParams(dp(65),dp(30)))
        titleView=TextView(context).apply {
            textSize=14f
            setTextColor(Color.parseColor("#99390F"))
            setTypeface(android.graphics.Typeface.DEFAULT_BOLD)
        }
        heading.addView(titleView)
        root.addView(heading)
        heardView=TextView(context).apply {
            maxLines=3
            ellipsize=android.text.TextUtils.TruncateAt.END
            textSize=21f
            typeface=android.graphics.Typeface.SERIF
            setTextColor(Color.parseColor("#17130E"))
            setPadding(0,dp(8),0,dp(6))
        }
        root.addView(heardView)
        replyView=TextView(context).apply {
            textSize=16f
            setLineSpacing(0f,1.1f)
            setTextColor(Color.parseColor("#504640"))
            text=AssistantBus.replyText.value.ifBlank { "Say “Hey $currentName” or tap Talk." }
        }
        val scroll=ScrollView(context).apply {
            addView(replyView)
            setOnTouchListener { _,_ -> resetTimeout(); false }
        }
        val compact = context.resources.displayMetrics.heightPixels < dp(560)
        root.addView(scroll,LinearLayout.LayoutParams(-1,dp(if(compact) 64 else 104)))
        val bar=LinearLayout(context)
        listOf("Talk","Open","Cancel","Hide").forEachIndexed { i, label ->
            val b=TextView(context).apply {
                text=label
                if(i==1) {
                    confirmButton=this
                    if(com.skydive.assistant.brain.CommandSession.canConfirm()) text="Confirm"
                }
                textSize=14f
                gravity=Gravity.CENTER
                setTextColor(if(i==0)Color.WHITE else Color.parseColor("#211914"))
                background=android.graphics.drawable.GradientDrawable().apply {
                    cornerRadius=dp(22).toFloat()
                    setColor(Color.parseColor(if(i==0)"#17130E" else "#FFFDFC"))
                }
                setOnClickListener {
                    when(i) {
                        0 -> onPushToTalk()
                        1 -> {
                            val session=com.skydive.assistant.brain.CommandSession
                            if(text=="Confirm") {
                                if(session.canConfirm()) session.proposal.value?.let { session.decide(context,it,true) }
                            } else { togglePanel(); onOpenApp() }
                        }
                        2 -> { onCancel(); if(panelView!=null) togglePanel() }
                        else -> togglePanel()
                    }
                }
            }
            bar.addView(b,LinearLayout.LayoutParams(0,dp(48),1f).apply {setMargins(dp(2),0,dp(2),0)})
        }
        root.addView(bar)
        val width=(context.resources.displayMetrics.widthPixels-dp(24)).coerceAtMost(dp(520))
        val params=WindowManager.LayoutParams(width,WindowManager.LayoutParams.WRAP_CONTENT,
            WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY, WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE,
            PixelFormat.TRANSLUCENT).apply {
            gravity=Gravity.BOTTOM or Gravity.CENTER_HORIZONTAL
            y=dp(22)
            if(android.os.Build.VERSION.SDK_INT>=31 && windowManager.isCrossWindowBlurEnabled &&
                !com.skydive.assistant.data.SettingsStore.prefs(context).getBoolean("eco",false) &&
                context.getSystemService(android.os.PowerManager::class.java)?.isPowerSaveMode != true) {
                flags=flags or WindowManager.LayoutParams.FLAG_BLUR_BEHIND
                blurBehindRadius=dp(9)
            }
        }
        panelParams=params
        windowManager.addView(root,params)
        panelView=root
        root.translationY=dp(60).toFloat()
        root.alpha=0f
        root.animate().translationY(0f).alpha(1f).setDuration(230).start()
        updateHeard(AssistantBus.heardText.value)
        updateStatus(AssistantBus.status.value,currentName)
        resetTimeout()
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
