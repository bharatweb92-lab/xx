package com.skydive.assistant.data

import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

internal object KeyVault {
    private const val alias = "nova.provider.v1"
    private const val transform = "AES/GCM/NoPadding"
    private val key: SecretKey by lazy {
        val store = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        (store.getKey(alias, null) as? SecretKey) ?: KeyGenerator.getInstance(
            KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore"
        ).apply {
            init(KeyGenParameterSpec.Builder(alias, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build())
        }.generateKey()
    }
    private val cache = java.util.concurrent.ConcurrentHashMap<String,String>()
    fun seal(value:String, slot:String):String {
        if (value.isBlank()) return ""
        val cipher = Cipher.getInstance(transform)
        cipher.init(Cipher.ENCRYPT_MODE, key)
        cipher.updateAAD(slot.toByteArray())
        return "vault1:" + Base64.encodeToString(cipher.iv + cipher.doFinal(value.toByteArray()), Base64.NO_WRAP)
    }
    fun read(value:String,slot:String):String {
        if(!value.startsWith("vault1:")) return value
        if(cache.size>=4) cache.clear()
        return cache.getOrPut(slot+value) {
            runCatching {
                val bytes = Base64.decode(value.substringAfter(':'),Base64.NO_WRAP)
                val cipher = Cipher.getInstance(transform)
                cipher.init(Cipher.DECRYPT_MODE,key,GCMParameterSpec(128,bytes,0,12))
                cipher.updateAAD(slot.toByteArray())
                cipher.doFinal(bytes,12,bytes.size-12).toString(Charsets.UTF_8)
            }.getOrDefault("")
        }
    }
    fun reset() = cache.clear()
}
