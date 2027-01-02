package com.skydive.assistant.brain

import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.os.Handler
import android.os.Looper
import com.skydive.assistant.MainActivity
import com.skydive.assistant.accessibility.MyAccessibilityService
import com.skydive.assistant.accessibility.ScreenTools
import kotlinx.coroutines.flow.MutableStateFlow

object ToolDesk {
    class Entry(val request:ToolsPlan.Request,val image:Bitmap?=null)
    val current=MutableStateFlow<Entry?>(null)
    private var version=0L
    fun close(){version++;current.value=null}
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
            svc.takeScreenshot { bitmap ->
                main.post {
                    val after=runCatching{ScreenTools(svc)}.getOrNull()
                    if(after==null || !after.ready || after.pkg!=page.pkg) {bitmap?.recycle();show()} else show(bitmap)
                }
            }
        } else show()
        return "Open Nova to review · "+r.mode.title
    }
}
