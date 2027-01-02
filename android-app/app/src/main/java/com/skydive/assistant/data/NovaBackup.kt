package com.skydive.assistant.data

import android.content.Context
import java.security.SecureRandom
import javax.crypto.*
import javax.crypto.spec.*
import org.json.JSONObject

object BackupEnvelope {
    const val LIMIT=512*1024
    private val magic="NOVA4".toByteArray()
    private fun cipher(password:String,header:ByteArray,mode:Int):Cipher {
        require(password.length in 12..256)
        val spec=PBEKeySpec(password.toCharArray(),header.copyOfRange(5,21),600000,256)
        val raw=try { SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256").generateSecret(spec).encoded }
            finally { spec.clearPassword() }
        return Cipher.getInstance("AES/GCM/NoPadding").apply {
            init(mode,SecretKeySpec(raw,"AES"),GCMParameterSpec(128,header,21,12))
            raw.fill(0)
            updateAAD(header)
        }
    }
    fun seal(password:String,data:ByteArray):ByteArray {
        require(data.size<=LIMIT-49)
        val header=magic+ByteArray(28).also {SecureRandom().nextBytes(it)}
        return header+cipher(password,header,Cipher.ENCRYPT_MODE).doFinal(data)
    }
    fun open(password:String,data:ByteArray):ByteArray {
        require(data.size in 49..LIMIT && data.copyOf(5).contentEquals(magic))
        return cipher(password,data.copyOf(33),Cipher.DECRYPT_MODE).doFinal(data,33,data.size-33)
    }
}

object NovaBackup {
    fun snapshot(c:Context):ByteArray {
        val prefs=SettingsStore.prefs(c)
        return JSONObject().put("version",1).put("facts",JSONObject(PersonalStore.entries(c)))
            .put("language",prefs.getString("language_tag","en-IN"))
            .put("seconds",prefs.getInt("followup_seconds",12).coerceIn(4,30))
            .put("eco",prefs.getBoolean("eco",false)).toString().toByteArray()
    }
    fun restore(c:Context,data:ByteArray):Int {
        val obj=JSONObject(String(data,Charsets.UTF_8))
        require(obj.getInt("version")==1)
        val lang=obj.getString("language")
        val seconds=obj.getInt("seconds")
        val eco=obj.getBoolean("eco")
        require(lang in listOf("en-IN","hi-IN","en-US") && seconds in 4..30)
        val facts=obj.getJSONObject("facts")
        require(facts.length()<=100)
        val incoming=facts.keys().asSequence().associateWith { facts.get(it) as String }
        val count=PersonalStore.merge(c,incoming)
        SettingsStore.prefs(c).edit().putString("language_tag",lang).putInt("followup_seconds",seconds)
            .putBoolean("eco",eco).apply()
        return count
    }
}
