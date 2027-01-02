package com.skydive.assistant

import android.inputmethodservice.InputMethodService
import android.view.inputmethod.EditorInfo
import android.view.View
import android.widget.*
import android.graphics.Color
import android.text.InputType
import com.skydive.assistant.brain.*
import com.skydive.assistant.data.SettingsStore
import kotlinx.coroutines.*

/** Optional compact keyboard. No surrounding text, key log or automatic clipboard reads. */
class NovaKeyboard:InputMethodService(){
    private val scope=CoroutineScope(SupervisorJob()+Dispatchers.Main)
    private var generation=0
    private var job:Job?=null
    private var selected=""
    private var reply=""
    private var preview:TextView?=null
    private var upper=false
    private var numbers=false
    private fun clear(){
        generation++
        job?.cancel()
        selected=""
        reply=""
        preview?.text="Select a message, then tap Preview."
    }
    override fun onStartInput(attribute:EditorInfo?,restarting:Boolean){
        super.onStartInput(attribute,restarting)
        clear()
    }
    override fun onFinishInputView(finishingInput:Boolean){clear();super.onFinishInputView(finishingInput)}
    override fun onDestroy(){scope.cancel();super.onDestroy()}
    override fun onEvaluateFullscreenMode()=false
    private fun eligible():Boolean{
        val e=currentInputEditorInfo ?: return false
        val t=e.inputType
        return (t and InputType.TYPE_MASK_CLASS)==InputType.TYPE_CLASS_TEXT &&
            (t and InputType.TYPE_MASK_VARIATION) !in listOf(InputType.TYPE_TEXT_VARIATION_PASSWORD,
                InputType.TYPE_TEXT_VARIATION_VISIBLE_PASSWORD,InputType.TYPE_TEXT_VARIATION_WEB_PASSWORD) &&
            (e.imeOptions and EditorInfo.IME_FLAG_NO_PERSONALIZED_LEARNING)==0 &&
            getSystemService(android.app.KeyguardManager::class.java)?.isDeviceLocked==false
    }
    override fun onCreateInputView():View {
        val root=LinearLayout(this).apply{
            orientation=LinearLayout.VERTICAL
            setBackgroundColor(Color.rgb(250,246,240))
            setPadding(8,8,8,8)
        }
        fun row()=LinearLayout(this).also { root.addView(it) }
        fun key(r:LinearLayout,title:String,weight:Float=1f,act:()->Unit){
            val b=Button(this).apply{
                text=title;isAllCaps=false;textSize=14f;minWidth=0;minimumWidth=0;setPadding(0,0,0,0)
                setTextColor(Color.rgb(27,24,21))
                setBackgroundColor(Color.WHITE)
                setOnClickListener { act() }
            }
            r.addView(b,LinearLayout.LayoutParams(0,(44*resources.displayMetrics.density).toInt(),weight).apply{setMargins(2,2,2,2)})
        }
        preview=TextView(this).apply{
            setTextColor(Color.rgb(125,54,23));textSize=14f;maxLines=4
            setPadding(12,8,12,8)
            text="Select a message, then tap Preview."
            movementMethod=android.text.method.ScrollingMovementMethod()
            root.addView(this)
        }
        val menu=row()
        key(menu,"Preview"){
            clear()
            if(!eligible()){preview?.text="Unavailable for this field.";return@key}
            val value=currentInputConnection?.getSelectedText(0)?.toString().orEmpty()
            if(value.isBlank() || value.length>500 || PersonalPlan.sensitive(value)){
                preview?.text="Select 1–500 non-sensitive characters in this field."
            } else {selected=value;preview?.text="Review before sending to Gemini\n$value"}
        }
        key(menu,"Ask Gemini",1.5f){
            if(!eligible() || selected.isBlank() || job?.isActive==true) return@key
            val id=generation
            val message=selected
            selected=""
            preview?.text="Writing a reply…"
            job=scope.launch {
                val answer=runCatching { DeskAi.request(SettingsStore.load(this@NovaKeyboard),ToolsPlan.Mode.WRITE,message,"friendly") }.getOrNull()
                if(id!=generation || !eligible()) return@launch
                val text=answer?.text ?: "Gemini unavailable."
                reply=if(answer?.success==true) text else ""
                preview?.text=text
            }
        }
        key(menu,"Insert"){
            if(!eligible() || reply.isBlank()) return@key
            if(!currentInputConnection?.getSelectedText(0).isNullOrEmpty()) {preview?.text="Move cursor to the insertion point first.";return@key}
            currentInputConnection?.commitText(reply,1)
            clear()
        }
        key(menu,"Clear"){clear()}
        val letters=mutableListOf<LinearLayout>()
        fun draw(){
            val sets=if(numbers) listOf("1234567890","@#₹%&-+()","!?/.:,") else listOf("qwertyuiop","asdfghjkl","zxcvbnm")
            sets.forEachIndexed { i,chars->
                val r=letters[i]
                r.removeAllViews()
                for(ch in chars){
                    val label=if(upper) ch.uppercase() else ch.toString()
                    key(r,label){currentInputConnection?.commitText(label,1)}
                }
            }
        }
        repeat(3){letters.add(row())}
        draw()
        val bottom=row()
        key(bottom,"ABC",1.2f){upper=!upper;numbers=false;draw()}
        key(bottom,"123"){numbers=!numbers;draw()}
        key(bottom,"Space",2.5f){currentInputConnection?.commitText(" ",1)}
        key(bottom,"⌫"){currentInputConnection?.deleteSurroundingTextInCodePoints(1,0)}
        key(bottom,"Switch",1.5f){getSystemService(android.view.inputmethod.InputMethodManager::class.java)?.showInputMethodPicker()}
        return root
    }
}
