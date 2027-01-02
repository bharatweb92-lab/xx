package com.skydive.assistant.data

import android.content.Context
import com.skydive.assistant.brain.PersonalPlan.Reminder
import org.json.JSONObject
import kotlinx.coroutines.flow.MutableStateFlow
import java.time.*
import java.time.format.DateTimeFormatter

object PersonalStore {
    val revision=MutableStateFlow(0)
    fun changed(){revision.value++}
    private fun prefs(c:Context)=c.getSharedPreferences("personal33",0)
    private fun facts(c:Context):JSONObject {
        val data=prefs(c).getString("facts","").orEmpty()
        if(data.isEmpty()) return JSONObject()
        return JSONObject(KeyVault.read(data,"personal_facts"))
    }
    fun entries(c:Context):Map<String,String> {
        val json=facts(c)
        return json.keys().asSequence().associateWith { json.getString(it) }.toSortedMap()
    }
    @Synchronized fun merge(c:Context, incoming:Map<String,String>):Int {
        val json=facts(c)
        val before=json.length()
        for((k,v) in incoming){
            require(k.isNotBlank() && k.length<=45 && v.isNotBlank() && v.length<=220)
            if(!json.has(k)) json.put(k,v)
        }
        require(json.length()<=100)
        if(json.length()>before){
            prefs(c).edit().putString("facts",KeyVault.seal(json.toString(),"personal_facts")).apply()
            KeyVault.reset()
            changed()
        }
        return json.length()-before
    }
    @Synchronized fun write(c:Context,key:String,value:String?) {
        require(key.isNotBlank() && key.length<=45)
        val json=facts(c)
        if(value==null) json.remove(key) else {
            require(value.isNotBlank() && value.length<=220 && (json.has(key)||json.length()<100))
            json.put(key,value)
        }
        prefs(c).edit().putString("facts",KeyVault.seal(json.toString(),"personal_facts")).apply()
        KeyVault.reset()
        changed()
    }
    @Synchronized fun erase(c:Context){
        prefs(c).edit().remove("facts").apply()
        KeyVault.reset()
        changed()
    }
    fun time(ms:Long):String=Instant.ofEpochMilli(ms).atZone(ZoneId.systemDefault()).format(DateTimeFormatter.ofPattern("EEE d MMM · h:mm a"))
    fun label(r:Reminder)=time(r.due)+when(r.days){1->" · Daily";7->" · Weekly";else->""}
    fun list(c:Context)=prefs(c).all.keys.filter{it.startsWith("rem_")}.mapNotNull { k->
        val id=k.removePrefix("rem_").toIntOrNull() ?: return@mapNotNull null
        read(c,id)?.let {id to it}
    }.sortedBy{it.second.due}
    fun read(c:Context,id:Int):Reminder?=runCatching {
        val k="rem_$id"
        val json=JSONObject(KeyVault.read(prefs(c).getString(k,"").orEmpty(),k))
        Reminder(json.getString("text"),json.getLong("due"),json.getInt("days"),json.optBoolean("briefing",false))
    }.getOrNull()
    fun nextId(c:Context):Int {
        val id=prefs(c).getInt("next",1)
        prefs(c).edit().putInt("next",id+1).apply()
        return id
    }
    fun put(c:Context,id:Int,r:Reminder?) {
        val k="rem_$id"
        val edit=prefs(c).edit()
        if(r==null) edit.remove(k)
        else {
            val json=JSONObject().put("text",r.text).put("due",r.due).put("days",r.days).put("briefing",r.briefing)
            edit.putString(k,KeyVault.seal(json.toString(),k))
        }
        edit.apply()
        KeyVault.reset()
        changed()
    }
}
