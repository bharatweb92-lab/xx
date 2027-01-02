package com.skydive.assistant.brain

import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.os.Handler
import android.os.Looper
import com.skydive.assistant.service.AssistantService
import com.skydive.assistant.MainActivity
import com.skydive.assistant.accessibility.MyAccessibilityService
import com.skydive.assistant.accessibility.ScreenTools
import kotlinx.coroutines.flow.MutableStateFlow

object ToolDesk {
    class Entry(val request:ToolsPlan.Request,val image:Bitmap?=null)
    val current=MutableStateFlow<Entry?>(null)
    private var version=0L
    private var pending:ToolsPlan.Handoff?=null
    fun remember(pkg:String,value:String,ride:Boolean) {
        val next=ToolsPlan.Handoff(pkg,value,ride,android.os.SystemClock.elapsedRealtime()+120000L)
        pending=next
        Handler(Looper.getMainLooper()).postDelayed({if(pending===next) pending=null},120000L)
    }
    fun fill(c:Context,ride:Boolean):String {
        val p=pending ?: return "First use Copy and open in Nova Tools."
        val svc=MyAccessibilityService.instance ?: return "Paste manually or enable Accessibility."
        val root=svc.rootInActiveWindow
        if(root==null || !p.accepts(root.packageName?.toString(),ride,android.os.SystemClock.elapsedRealtime()))
            return "Open your chosen app and focus its empty search field within two minutes."
        val field=root.findFocus(android.view.accessibility.AccessibilityNodeInfo.FOCUS_INPUT)
        if(field==null || !field.isEditable || !field.isVisibleToUser || !field.isEnabled || field.isPassword ||
            field.packageName?.toString()!=p.pkg || (!field.isShowingHintText && !field.text.isNullOrBlank()) ||
            c.getSystemService(android.app.KeyguardManager::class.java)?.isDeviceLocked!=false)
            return "Select an empty destination or food search field first."
        val node=android.view.accessibility.AccessibilityNodeInfo.ACTION_SET_TEXT
        val args=android.os.Bundle().apply { putCharSequence(android.view.accessibility.AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE,p.text) }
        pending=null
        return if(field.performAction(node,args)) "Inserted. Check the text and choose a result yourself." else "Paste the copied text manually."
    }
    fun close(){
        pending=null
        version++
        AssistantService.instance?.captureMode(false)
        current.value=null
    }
    fun open(c:Context,r:ToolsPlan.Request):String {
        close()
        val id=version
        fun show(image:Bitmap?=null){
            if(version!=id || c.getSystemService(android.app.KeyguardManager::class.java)?.isDeviceLocked!=false) {
                image?.recycle()
                return
            }
            current.value=Entry(r,image)
            if(c !is MainActivity) runCatching {
                c.startActivity(Intent(c,MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP))
            }
        }
        if(r.capture) {
            val svc=MyAccessibilityService.instance ?: return "Enable Accessibility or choose an image in Nova Tools."
            val page=ScreenTools(svc)
            if(!page.ready || page.pkg==c.packageName) return "Open a supported, unprotected screen first. You can also choose an image in Tools."
            val main=Handler(Looper.getMainLooper())
            AssistantService.instance?.captureMode(true)
            var finished=false
            fun finish(bitmap:Bitmap?){
                if(id!=version || finished){bitmap?.recycle();return}
                finished=true
                AssistantService.instance?.captureMode(false)
                val after=runCatching{ScreenTools(svc)}.getOrNull()
                if(after==null || !after.ready || after.pkg!=page.pkg) {bitmap?.recycle();show()} else show(bitmap)
            }
            main.postDelayed({
                if(id==version && !finished) {
                    val visible=runCatching{ScreenTools(svc)}.getOrNull()
                    if(visible==null || !visible.ready || visible.pkg!=page.pkg) finish(null)
                    else svc.takeScreenshot { bitmap -> main.post { finish(bitmap) } }
                }
            },250)
            main.postDelayed({finish(null)},4500)
        } else show()
        return "Open Nova to review · "+r.mode.title
    }
}
