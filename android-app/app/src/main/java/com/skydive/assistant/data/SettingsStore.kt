package com.skydive.assistant.data

import android.content.Context
import android.content.SharedPreferences

/** Immutable snapshot of everything the user can configure in Settings. */
data class AssistantSettings(
    /** Assistant personality name. Also the wake word ("Hey <name>"). */
    val assistantName: String = "Nova",
    /**
     * Legacy single-provider fields, kept in sync with the dual-key fields
     * below for backward compatibility (mirrors the primary provider).
     * "gemini" (Google AI Studio, free tier) or "openai".
     */
    val provider: String = "gemini",
    val apiKey: String = "",
    val model: String = "gemini-3.5-flash-lite",
    /**
     * Dual-key setup (v1.1+): BOTH keys are stored permanently on the phone.
     * Priority: OpenAI (ChatGPT) is tried FIRST; if it fails for any reason
     * (network, quota, bad key, empty reply) Gemini is tried automatically.
     */
    val openAiApiKey: String = "",
    val openAiModel: String = "gpt-4o-mini",
    val geminiApiKey: String = "",
    val geminiModel: String = "gemini-3.5-flash-lite",
    /** Speech recognition language, e.g. en-IN, hi-IN, en-US. */
    val offlineOnly: Boolean = false,
    val languageTag: String = "en-IN",
    /** If true, commands only run after the wake word (or follow-up window). */
    val wakeWordRequired: Boolean = true,
    /** Seconds after a reply during which you can talk without the wake word. */
    val followUpSeconds: Int = 12,
    /** Show the floating bubble + reply panel over other apps. */
    val overlayEnabled: Boolean = true,
    /** Start listening automatically after phone reboot. */
    val autoStartOnBoot: Boolean = true,
    /**
     * Keep listening whenever the app is opened / reopened. The owner wants
     * to just say "Hey Avi" even after closing the app screen — so once
     * listening is enabled it stays enabled (the foreground service keeps
     * running with the UI closed) until the user explicitly taps Stop.
     */
    val autoListenOnOpen: Boolean = true,
    /** Country code (digits) prepended to 10-digit numbers for WhatsApp links. */
    val defaultCountryCode: String = "91"
) {
    /** Effective OpenAI key (dual-key field, falling back to the legacy field). */
    fun effectiveOpenAiKey(): String =
        openAiApiKey.trim().ifBlank {
            if (provider == SettingsStore.PROVIDER_OPENAI) apiKey.trim() else ""
        }

    /** Effective Gemini key (dual-key field, falling back to the legacy field). */
    fun effectiveGeminiKey(): String =
        geminiApiKey.trim().ifBlank {
            if (provider == SettingsStore.PROVIDER_GEMINI) apiKey.trim() else ""
        }

    fun effectiveOpenAiModel(): String =
        openAiModel.trim().ifBlank {
            if (provider == SettingsStore.PROVIDER_OPENAI && model.isNotBlank()) model
            else SettingsStore.OPENAI_DEFAULT_MODEL
        }

    fun effectiveGeminiModel(): String =
        geminiModel.trim().ifBlank {
            if (provider == SettingsStore.PROVIDER_GEMINI && model.isNotBlank()) model
            else SettingsStore.GEMINI_DEFAULT_MODEL
        }

    /** True if at least one AI provider (OpenAI priority‑1 or Gemini priority‑2) is configured. */
    fun hasAnyAiKey(): Boolean =
        effectiveOpenAiKey().isNotBlank() || effectiveGeminiKey().isNotBlank()

    /** Provider that answers first: OpenAI if its key exists, else Gemini. */
    fun primaryProvider(): String =
        if (effectiveOpenAiKey().isNotBlank()) SettingsStore.PROVIDER_OPENAI
        else SettingsStore.PROVIDER_GEMINI
}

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
    private const val K_OPENAI_KEY = "openai_api_key"
    private const val K_OPENAI_MODEL = "openai_model"
    private const val K_GEMINI_KEY = "gemini_api_key"
    private const val K_GEMINI_MODEL = "gemini_model"
    private const val K_LANG = "language_tag"
    private const val K_WAKE = "wake_word_required"
    private const val K_FOLLOWUP = "followup_seconds"
    private const val K_OVERLAY = "overlay_enabled"
    private const val K_BOOT = "auto_start_on_boot"
    private const val K_AUTO_LISTEN_OPEN = "auto_listen_on_open"
    private const val K_CC = "default_country_code"
    private const val K_NOTES = "notes"

    const val PROVIDER_GEMINI = "gemini"
    const val PROVIDER_OPENAI = "openai"

    const val GEMINI_DEFAULT_MODEL = "gemini-3.5-flash-lite"
    const val OPENAI_DEFAULT_MODEL = "gpt-4o-mini"

    fun prefs(context: Context): SharedPreferences =
        context.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

    fun load(context: Context): AssistantSettings {
        val p = prefs(context)
        val legacyProvider = p.getString(K_PROVIDER, PROVIDER_GEMINI) ?: PROVIDER_GEMINI
        val legacyKey = p.getString(K_API_KEY, "") ?: ""
        val legacyModel = p.getString(K_MODEL, "")?.takeIf { it.isNotBlank() } ?: ""
        // Dual keys: migrate the old single key into its provider's slot once.
        var openAiKey = KeyVault.read(p.getString(K_OPENAI_KEY, "").orEmpty(), "openai")
        var geminiKey = KeyVault.read(p.getString(K_GEMINI_KEY, "").orEmpty(), "gemini")
        if (openAiKey.isBlank() && geminiKey.isBlank() && legacyKey.isNotBlank()) {
            if (legacyProvider == PROVIDER_OPENAI) openAiKey = legacyKey else geminiKey = legacyKey
        }
        val openAiModel = p.getString(K_OPENAI_MODEL, "")?.takeIf { it.isNotBlank() }
            ?: if (legacyProvider == PROVIDER_OPENAI && legacyModel.isNotBlank()) legacyModel
            else OPENAI_DEFAULT_MODEL
        val geminiModel = p.getString(K_GEMINI_MODEL, "")?.takeIf { it.isNotBlank() }
            ?: if (legacyProvider == PROVIDER_GEMINI && legacyModel.isNotBlank()) legacyModel
            else GEMINI_DEFAULT_MODEL
        return AssistantSettings(
            // v1.2 rename: the old default "Nova" migrates to "Nova" once.
            assistantName = p.getString(K_NAME, "Nova")?.takeIf { it.isNotBlank() }
                ?.let { if (it.equals("Avi", ignoreCase = true)) "Nova" else it } ?: "Nova",
            provider = legacyProvider,
            apiKey = legacyKey,
            model = if (legacyModel.isNotBlank()) legacyModel else GEMINI_DEFAULT_MODEL,
            openAiApiKey = openAiKey,
            openAiModel = openAiModel,
            geminiApiKey = geminiKey,
            geminiModel = geminiModel,
            offlineOnly = p.getBoolean("offline_only", false),
            languageTag = p.getString(K_LANG, "en-IN") ?: "en-IN",
            wakeWordRequired = p.getBoolean(K_WAKE, true),
            followUpSeconds = p.getInt(K_FOLLOWUP, 12),
            overlayEnabled = p.getBoolean(K_OVERLAY, true),
            autoStartOnBoot = p.getBoolean(K_BOOT, true),
            autoListenOnOpen = p.getBoolean(K_AUTO_LISTEN_OPEN, true),
            defaultCountryCode = p.getString(K_CC, "91") ?: "91"
        )
    }

    fun save(context: Context, s: AssistantSettings) {
        KeyVault.reset()
        // Keep the legacy single-provider fields mirrored to the primary
        // provider (OpenAI first, then Gemini) so older prefs stay consistent.
        val primaryIsOpenAi = s.effectiveOpenAiKey().isNotBlank()
        val legacyProvider = if (primaryIsOpenAi) PROVIDER_OPENAI else PROVIDER_GEMINI
        val legacyKey = if (primaryIsOpenAi) s.effectiveOpenAiKey() else s.effectiveGeminiKey()
        val legacyModel = if (primaryIsOpenAi) s.effectiveOpenAiModel() else s.effectiveGeminiModel()
        prefs(context).edit()
            .putString(K_NAME, s.assistantName.trim().ifBlank { "Nova" })
            .putString(K_PROVIDER, legacyProvider)
            .remove(K_API_KEY)
            .putString(K_MODEL, legacyModel)
            .putString(K_OPENAI_KEY, KeyVault.seal(s.effectiveOpenAiKey(),"openai"))
            .putString(K_OPENAI_MODEL, s.effectiveOpenAiModel())
            .putString(K_GEMINI_KEY, KeyVault.seal(s.effectiveGeminiKey(),"gemini"))
            .putString(K_GEMINI_MODEL, s.effectiveGeminiModel())
            .putBoolean("offline_only", s.offlineOnly)
            .putString(K_LANG, s.languageTag)
            .putBoolean(K_WAKE, s.wakeWordRequired)
            .putInt(K_FOLLOWUP, s.followUpSeconds)
            .putBoolean(K_OVERLAY, s.overlayEnabled)
            .putBoolean(K_BOOT, s.autoStartOnBoot)
            .putBoolean(K_AUTO_LISTEN_OPEN, s.autoListenOnOpen)
            .putString(K_CC, s.defaultCountryCode)
            .apply()
    }

    /**
     * Toggle just the auto-listen flag without touching other settings.
     * True when listening is started (button / auto-start), false only when
     * the user explicitly taps Stop — so reopening the app resumes listening
     * and "Hey Avi" works even with the app screen closed.
     */
    fun setAutoListenOnOpen(context: Context, enabled: Boolean) {
        prefs(context).edit().putBoolean(K_AUTO_LISTEN_OPEN, enabled).apply()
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
