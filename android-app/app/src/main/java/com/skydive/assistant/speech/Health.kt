package com.skydive.assistant.speech

/** Session counters only. All updates run on the main thread. */
object Health {
    var wakes=0
    var retries=0
    var errors=0
    var lastError=0
    var starts=0
    var onDevice=false
    var wakeAt=0L
    var readyMs=0L
    var fallback=false
    fun detected(now:Long){ wakes++;wakeAt=now }
    fun ready(now:Long){
        if(wakeAt>0 && now>=wakeAt) readyMs=now-wakeAt
        wakeAt=0
    }
    fun reset(){wakes=0;retries=0;errors=0;lastError=0;starts=0;wakeAt=0;readyMs=0}
    fun retryDelay(failures:Int):Long=(500L shl (failures-1).coerceIn(0,4))
    fun silence(lowPower:Boolean,seconds:Int)=if(lowPower) seconds.coerceIn(4,8) else seconds.coerceIn(6,30)
}
