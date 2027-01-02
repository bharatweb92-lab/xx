package com.skydive.assistant.data

import android.content.Context
import android.location.Location
import android.location.LocationManager
import android.os.*
import org.json.JSONObject

object Places {
    val keys=listOf("Home","School","Other")
    data class Place(val lat:Double,val lon:Double,val note:String)
    private fun prefs(c:Context)=c.getSharedPreferences("places37",0)
    fun enabled(c:Context)=keys.any { prefs(c).contains(it) }
    fun read(c:Context,key:String):Place? {
        val blob=prefs(c).getString(key,null) ?: return null
        val o=JSONObject(KeyVault.read(blob,"place.$key"))
        return Place(o.getDouble("lat"),o.getDouble("lon"),o.getString("note"))
    }
    fun put(c:Context,key:String,p:Place?) {
        require(key in keys)
        val e=prefs(c).edit()
        if(p==null) e.remove(key) else {
            val o=JSONObject().put("lat",p.lat).put("lon",p.lon).put("note",p.note)
            e.putString(key,KeyVault.seal(o.toString(),"place.$key"))
        }
        e.apply()
        KeyVault.reset()
        PersonalStore.changed()
    }
    fun valid(accuracy:Float,age:Long)=accuracy in 0f..100f && age in 0L..60000L
    fun near(c:Context,fix:Location)=keys.mapNotNull { key ->
        val p=read(c,key) ?: return@mapNotNull null
        val meters=FloatArray(1)
        Location.distanceBetween(fix.latitude,fix.longitude,p.lat,p.lon,meters)
        if(meters[0]<=250f) "$key · "+p.note else null
    }
    @android.annotation.SuppressLint("MissingPermission")
    fun check(c:Context,result:(Location?,String)->Unit):CancellationSignal {
        val signal=CancellationSignal()
        val handler=Handler(Looper.getMainLooper())
        val timeout=Runnable {
            if(!signal.isCanceled) { signal.cancel();result(null,"Location timed out. Try again outside.") }
        }
        signal.setOnCancelListener { handler.removeCallbacks(timeout) }
        fun finish(fix:Location?,msg:String) {
            if(!signal.isCanceled) { handler.removeCallbacks(timeout);result(fix,msg) }
        }
        if(Build.VERSION.SDK_INT<31) finish(null,"Location checks require Android 12 or newer.")
        else try {
            val manager=requireNotNull(c.getSystemService(LocationManager::class.java))
            val provider=listOf(LocationManager.FUSED_PROVIDER,LocationManager.GPS_PROVIDER,LocationManager.NETWORK_PROVIDER)
                .firstOrNull { manager.isProviderEnabled(it) }
            if(provider==null) finish(null,"Turn on Location and try again.")
            else {
                handler.postDelayed(timeout,15000)
                manager.getCurrentLocation(provider,signal,c.mainExecutor) { loc ->
                    if(loc==null || !loc.hasAccuracy() || !valid(loc.accuracy,SystemClock.elapsedRealtime()-loc.elapsedRealtimeNanos/1000000L))
                        finish(null,"No accurate location yet. Try again with precise location.")
                    else finish(loc,"")
                }
            }
        } catch(_:Exception){finish(null,"Check Nova’s location permission and try again.")}
        return signal
    }
}
