package com.skydive.assistant.data

import android.content.Context
import android.content.SharedPreferences

/** Immutable snapshot of everything the user can configure in Settings. */
data class AssistantSettings(
    /** Assistant personality name. Also the wake word ("Hey <name>"). */
    val assistantName: String = "Nova",
    /** "gemini" (Google AI Studio, free tier) or "openai". */
    val provider: String = "gemini",
    val apiKey: String = "",
    val model: String = "gemini-2.5-flash-lite",
    /** Speech recognition language, e.g. en-IN, hi-IN, en-US. */
    val languageTag: String = "en-IN",
    /** If true, commands only run after the wake word (or follow-up window). */
    val wakeWordRequired: Boolean = true,
    /** Seconds after a reply during which you can talk without the wake word. */
    val followUpSeconds: Int = 12,
    /** Show the floating bubble + reply panel over other apps. */
    val overlayEnabled: Boolean = true,
    /** Start listening automatically after phone reboot. */
    val autoStartOnBoot: Boolean = true,
    /** Country code (digits) prepended to 10-digit numbers for WhatsApp links. */
    val defaultCountryCode: String = "91"
)

/**
 * Tiny SharedPreferences-backed store. The service re-reads it on every
 * utterance, so changing the assistant name / key takes effect immediately,
 * no restart required (except overlay + boot toggles, which the UI applies).
 *
 * NOTE: this is a personal, sideloaded app, so the API key lives in the
 * app-private prefs sandbox. If you ever share this APK, move the key into
 * the Android Keystore first.
 */
object SettingsStore {

    private const val PREFS = "skydive_prefs"

    private const val K_NAME = "assistant_name"
    private const val K_PROVIDER = "provider"
    private const val K_API_KEY = "api_key"
    private const val K_MODEL = "model"
    private const val K_LANG = "language_tag"
    private const val K_WAKE = "wake_word_required"
    private const val K_FOLLOWUP = "followup_seconds"
    private const val K_OVERLAY = "overlay_enabled"
    private const val K_BOOT = "auto_start_on_boot"
    private const val K_CC = "default_country_code"
    private const val K_NOTES = "notes"

    const val PROVIDER_GEMINI = "gemini"
    const val PROVIDER_OPENAI = "openai"

    const val GEMINI_DEFAULT_MODEL = "gemini-2.5-flash-lite"
    const val OPENAI_DEFAULT_MODEL = "gpt-4o-mini"

    fun prefs(context: Context): SharedPreferences =
        context.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

    fun load(context: Context): AssistantSettings {
        val p = prefs(context)
        return AssistantSettings(
            assistantName = p.getString(K_NAME, "Nova")?.takeIf { it.isNotBlank() } ?: "Nova",
            provider = p.getString(K_PROVIDER, PROVIDER_GEMINI) ?: PROVIDER_GEMINI,
            apiKey = p.getString(K_API_KEY, "") ?: "",
            model = p.getString(K_MODEL, "")?.takeIf { it.isNotBlank() }
                ?: GEMINI_DEFAULT_MODEL,
            languageTag = p.getString(K_LANG, "en-IN") ?: "en-IN",
            wakeWordRequired = p.getBoolean(K_WAKE, true),
            followUpSeconds = p.getInt(K_FOLLOWUP, 12),
            overlayEnabled = p.getBoolean(K_OVERLAY, true),
            autoStartOnBoot = p.getBoolean(K_BOOT, true),
            defaultCountryCode = p.getString(K_CC, "91") ?: "91"
        )
    }

    fun save(context: Context, s: AssistantSettings) {
        prefs(context).edit()
            .putString(K_NAME, s.assistantName.trim().ifBlank { "Nova" })
            .putString(K_PROVIDER, s.provider)
            .putString(K_API_KEY, s.apiKey.trim())
            .putString(K_MODEL, s.model.trim())
            .putString(K_LANG, s.languageTag)
            .putBoolean(K_WAKE, s.wakeWordRequired)
            .putInt(K_FOLLOWUP, s.followUpSeconds)
            .putBoolean(K_OVERLAY, s.overlayEnabled)
            .putBoolean(K_BOOT, s.autoStartOnBoot)
            .putString(K_CC, s.defaultCountryCode)
            .apply()
    }

    // ---- Notes ("note karo: ...") -------------------------------------------

    fun addNote(context: Context, text: String) {
        val p = prefs(context)
        val existing = p.getString(K_NOTES, "") ?: ""
        val stamp = java.text.SimpleDateFormat("dd MMM, h:mm a", java.util.Locale.getDefault())
            .format(java.util.Date())
        val merged = if (existing.isBlank()) "• [$stamp] $text"
        else existing + "\n• [" + stamp + "] " + text
        p.edit().putString(K_NOTES, merged).apply()
    }

    fun notesText(context: Context): String {
        val notes = prefs(context).getString(K_NOTES, "") ?: ""
        return if (notes.isBlank()) "Abhi tak koi note nahi hai. Bolo: \"note karo <text>\""
        else "Tumhare notes:\n$notes"
    }
}
