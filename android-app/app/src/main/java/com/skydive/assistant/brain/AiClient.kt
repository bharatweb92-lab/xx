package com.skydive.assistant.brain

import com.skydive.assistant.data.AssistantSettings
import com.skydive.assistant.data.SettingsStore
import okhttp3.Call
import okhttp3.Callback
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.Response
import org.json.JSONArray
import org.json.JSONObject
import java.io.IOException
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.concurrent.TimeUnit

/**
 * Streaming chat client with dual-provider auto-fallback.
 *
 * Priority (owner's choice): **OpenAI / ChatGPT first**, Google Gemini
 * (AI Studio) second. Both keys live permanently in app-private storage.
 * If the primary provider fails *before* any token has streamed (bad key,
 * quota/rate-limit, 5xx, network error, empty reply), the request is
 * automatically retried with the next provider — seamlessly, with no
 * mixed/duplicate text. If a failure happens mid-stream after tokens were
 * already shown, we report the error instead of restarting (which would
 * corrupt the on-screen answer).
 *
 * Why streaming: the first words appear on screen in ~200–400ms instead of
 * waiting for the full answer. Local phone commands never reach this class
 * (CommandRouter handles them instantly) — AI is only for questions/chat
 * and for phone actions the router didn't recognise.
 *
 * If the model needs to *do* something on the phone, the system prompt asks
 * it to reply with a single line `ACTION:<token>:<arg>:<arg2>`; the service
 * parses that and runs it through ToolExecutor.
 */
class AiClient(private val settings: AssistantSettings) {

    interface StreamCallback {
        fun onToken(token: String)
        fun onComplete(fullText: String)
        fun onError(message: String)
    }

    /** One provider attempt: which service, with which key + model. */
    private data class Attempt(
        val provider: String,
        val apiKey: String,
        val model: String
    ) {
        val label: String
            get() = if (provider == SettingsStore.PROVIDER_OPENAI) "OpenAI (Priority‑1)"
            else "Gemini (Priority‑2)"
    }

    private val client: OkHttpClient = sharedClient

    /** Ordered provider attempts from the saved keys: OpenAI first, then Gemini. */
    private fun buildAttempts(): List<Attempt> {
        val attempts = mutableListOf<Attempt>()
        val openAiKey = settings.effectiveOpenAiKey()
        if (openAiKey.isNotBlank()) {
            attempts += Attempt(
                provider = SettingsStore.PROVIDER_OPENAI,
                apiKey = openAiKey,
                model = settings.effectiveOpenAiModel()
            )
        }
        val geminiKey = settings.effectiveGeminiKey()
        if (geminiKey.isNotBlank()) {
            attempts += Attempt(
                provider = SettingsStore.PROVIDER_GEMINI,
                apiKey = geminiKey,
                model = settings.effectiveGeminiModel()
            )
        }
        return attempts
    }

    fun streamChat(
        history: List<Pair<String, String>>,
        userText: String,
        callback: StreamCallback
    ) {
        val attempts = buildAttempts()
        if (attempts.isEmpty()) {
            callback.onError(
                "AI ke liye koi key nahi hai. Settings me Priority‑1 OpenAI key ya Priority‑2 Gemini (AI Studio) key daalo — " +
                    "bina key ke bhi saare phone commands (open app, torch, call…) chalte rahenge. ⚡"
            )
            return
        }
        val turns = history + ("user" to userText)
        runAttempt(attempts, index = 0, turns = turns, callback = callback, priorFailure = null)
    }

    /** Test one specific provider (used by the Settings test buttons). */
    fun testProvider(provider: String, callback: StreamCallback) {
        val attempt = buildAttempts().firstOrNull { it.provider == provider }
        if (attempt == null) {
            val label = if (provider == SettingsStore.PROVIDER_OPENAI) "OpenAI" else "Gemini"
            callback.onError("$label ki key Settings me khaali hai. Pehle key daalo, phir test karo.")
            return
        }
        runAttempt(
            attempts = listOf(attempt),
            index = 0,
            turns = listOf("user" to "Reply with exactly: OK"),
            callback = callback,
            priorFailure = null
        )
    }

    /** One-shot ping of the primary provider (back-compat helper). */
    fun testConnection(callback: StreamCallback) {
        testProvider(settings.primaryProvider(), callback)
    }

    private fun runAttempt(
        attempts: List<Attempt>,
        index: Int,
        turns: List<Pair<String, String>>,
        callback: StreamCallback,
        priorFailure: String?
    ) {
        val attempt = attempts[index]
        val request = try {
            if (attempt.provider == SettingsStore.PROVIDER_OPENAI) {
                buildOpenAIRequest(turns, attempt)
            } else {
                buildGeminiRequest(turns, attempt)
            }
        } catch (e: Exception) {
            failAttempt(
                attempts, index, turns, callback,
                reason = "request banate waqt error: ${e.javaClass.simpleName}",
                priorFailure = priorFailure,
                alreadyStreamed = false
            )
            return
        }

        client.newCall(request).enqueue(object : Callback {
            private val buffer = StringBuilder()
            @Volatile private var forwardedAny = false

            override fun onFailure(call: Call, e: IOException) {
                failAttempt(
                    attempts, index, turns, callback,
                    reason = "network error (${e.javaClass.simpleName})",
                    priorFailure = priorFailure,
                    alreadyStreamed = forwardedAny
                )
            }

            override fun onResponse(call: Call, response: Response) {
                response.use {
                    if (!response.isSuccessful) {
                        val body = runCatching { response.body?.string() }.getOrNull().orEmpty()
                        failAttempt(
                            attempts, index, turns, callback,
                            reason = httpReason(attempt, response.code, body),
                            priorFailure = priorFailure,
                            alreadyStreamed = forwardedAny
                        )
                        return
                    }
                    val source = response.body?.source()
                    if (source == null) {
                        failAttempt(
                            attempts, index, turns, callback,
                            reason = "khaali jawab aaya",
                            priorFailure = priorFailure,
                            alreadyStreamed = forwardedAny
                        )
                        return
                    }
                    try {
                        while (true) {
                            val line = source.readUtf8Line() ?: break
                            val token = parseSseLine(line, attempt.provider) ?: continue
                            if (token.isEmpty() || (!forwardedAny && token.isBlank())) continue
                            synchronized(buffer) { buffer.append(token) }
                            forwardedAny = true
                            callback.onToken(token)
                        }
                    } catch (e: Exception) {
                        val hasText = synchronized(buffer) { buffer.isNotEmpty() }
                        if (!hasText) {
                            failAttempt(
                                attempts, index, turns, callback,
                                reason = "jawab padhte waqt error: ${e.javaClass.simpleName}",
                                priorFailure = priorFailure,
                                alreadyStreamed = forwardedAny
                            )
                            return
                        }
                        // Partial answer already on screen: keep it as the reply.
                    }
                    val full = synchronized(buffer) { buffer.toString() }
                    if (full.isBlank()) {
                        failAttempt(
                            attempts, index, turns, callback,
                            reason = "AI ne khaali jawab diya",
                            priorFailure = priorFailure,
                            alreadyStreamed = forwardedAny
                        )
                    } else {
                        callback.onComplete(full)
                    }
                }
            }
        })
    }

    /**
     * Either fall through to the next provider (only if nothing was streamed
     * yet, so the switch is invisible) or report the final error.
     */
    private fun failAttempt(
        attempts: List<Attempt>,
        index: Int,
        turns: List<Pair<String, String>>,
        callback: StreamCallback,
        reason: String,
        priorFailure: String?,
        alreadyStreamed: Boolean
    ) {
        val thisFailure = "${attempts[index].label}: $reason"
        if (!alreadyStreamed && index + 1 < attempts.size) {
            runAttempt(attempts, index + 1, turns, callback, priorFailure = thisFailure)
            return
        }
        val message = if (priorFailure != null) {
            "Dono AI try ho gaye, lekin jawab nahi aaya.\n• $priorFailure\n• $thisFailure\n" +
                "Settings me dono keys/models check karo, ya thodi der baad dobara try karo."
        } else if (attempts.size > 1 && alreadyStreamed) {
            "$thisFailure\n(Jawab aadha aaya tha, isliye dusre AI par dobara nahi bheja — dobara bolke dekho.)"
        } else {
            "$thisFailure. Settings me key/model check karo, ya internet on karke dobara try karo."
        }
        callback.onError(message)
    }

    private fun httpReason(attempt: Attempt, code: Int, body: String): String {
        val details = body.lowercase()
        return when(code) {
            401 -> "401 · Authentication failed. Check this provider’s key."
            403 -> "403 · Access denied. Check project permissions and key restrictions."
            404 -> "404 · Model unavailable for this API or project. Refresh models and test another."
            400 -> if ("api_key_invalid" in details || "api key not valid" in details)
                "400 · Invalid API key." else "400 · Unsupported request. Change model and test again."
            429 -> when {
                listOf("insufficient_quota","billing_hard_limit","current quota","billing_not_active","limit: 0").any {it in details} ->
                    "429 · API quota or billing limit. Check project usage and credits."
                "rate_limit" in details || "per minute" in details ->
                    "429 · Temporary rate limit. Wait before testing again."
                else -> "429 · Provider limit reached. Check rate limits and remaining API quota."
            }
            in 500..599 -> "HTTP $code · Provider unavailable. Try later."
            else -> "HTTP $code · Provider request failed."
        }
    }

    suspend fun discover(provider:String): List<String> = kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.IO) {
        val source = buildAttempts().firstOrNull { it.provider == provider } ?: error("Enter a key first.")
        val google = provider == SettingsStore.PROVIDER_GEMINI
        val req = Request.Builder()
        if (google) req.url("https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000")
            .header("x-goog-api-key",source.apiKey)
        else req.url("https://api.openai.com/v1/models").header("Authorization","Bearer "+source.apiKey)
        client.newCall(req.build()).execute().use { response ->
            val raw = response.body?.string().orEmpty()
            if(!response.isSuccessful) error(httpReason(source,response.code,raw))
            val rows = JSONObject(raw).getJSONArray(if(google) "models" else "data")
            (0 until rows.length()).mapNotNull { i ->
                val row=rows.getJSONObject(i)
                if(google && row.optJSONArray("supportedGenerationMethods")?.toString()?.contains("\"generateContent\"") != true)
                    return@mapNotNull null
                val id=row.optString(if(google) "name" else "id").removePrefix("models/")
                id.takeIf { it.startsWith(if(google) "gemini-" else "gpt-") &&
                    !Regex("audio|image|tts|realtime|transcribe|embedding|robotics").containsMatchIn(it) }
            }.distinct().sortedDescending()
        }
    }

    // ---- Gemini ---------------------------------------------------------------------

    private fun buildGeminiRequest(turns: List<Pair<String, String>>, attempt: Attempt): Request {
        val contents = JSONArray()
        for ((role, text) in turns) {
            val parts = JSONArray().put(JSONObject().put("text", text))
            contents.put(
                JSONObject()
                    .put("role", if (role == "assistant") "model" else "user")
                    .put("parts", parts)
            )
        }
        val body = JSONObject()
            .put("contents", contents)
            .put(
                "systemInstruction",
                JSONObject().put(
                    "parts",
                    JSONArray().put(JSONObject().put("text", systemPrompt()))
                )
            )
            .put(
                "generationConfig",
                JSONObject()
                    .put("maxOutputTokens", 1536)
            )
        val url = "https://generativelanguage.googleapis.com/v1beta/models/" +
            "${attempt.model}:streamGenerateContent?alt=sse"
        return Request.Builder()
            .url(url)
            .header("x-goog-api-key", attempt.apiKey)
            .post(body.toString().toRequestBody(JSON))
            .build()
    }

    private fun parseGeminiToken(data: String): String? {
        return try {
            val obj = JSONObject(data)
            val candidates = obj.optJSONArray("candidates") ?: return null
            if (candidates.length() == 0) return null
            val content = candidates.getJSONObject(0).optJSONObject("content") ?: return null
            val parts = content.optJSONArray("parts") ?: return null
            val sb = StringBuilder()
            for (i in 0 until parts.length()) {
                sb.append(parts.getJSONObject(i).optString("text", ""))
            }
            sb.toString()
        } catch (_: Exception) {
            null
        }
    }

    // ---- OpenAI ------------------------------------------------------------------------

    private fun buildOpenAIRequest(turns: List<Pair<String, String>>, attempt: Attempt): Request {
        val messages = JSONArray()
        messages.put(JSONObject().put("role", "system").put("content", systemPrompt()))
        for ((role, text) in turns) {
            messages.put(
                JSONObject()
                    .put("role", if (role == "assistant") "assistant" else "user")
                    .put("content", text)
            )
        }
        val body = JSONObject()
            .put("model", attempt.model)
            .put("messages", messages)
            .put("stream", true)
            .put("max_completion_tokens", 1200)
        return Request.Builder()
            .url("https://api.openai.com/v1/chat/completions")
            .header("Authorization", "Bearer ${attempt.apiKey}")
            .post(body.toString().toRequestBody(JSON))
            .build()
    }

    private fun parseOpenAIToken(data: String): String? {
        return try {
            val obj = JSONObject(data)
            val choices = obj.optJSONArray("choices") ?: return null
            if (choices.length() == 0) return null
            val delta = choices.getJSONObject(0).optJSONObject("delta") ?: return null
            if (delta.isNull("content")) null else delta.optString("content", "")
        } catch (_: Exception) {
            null
        }
    }

    // ---- Shared ---------------------------------------------------------------------------

    private fun parseSseLine(line: String, provider: String): String? {
        val trimmed = line.trim()
        if (!trimmed.startsWith("data:")) return null
        val data = trimmed.removePrefix("data:").trim()
        if (data.isEmpty() || data == "[DONE]") return null
        return when (provider) {
            SettingsStore.PROVIDER_OPENAI -> parseOpenAIToken(data)
            else -> parseGeminiToken(data)
        }
    }

    private fun shorten(s: String): String =
        if (s.length > 140) s.take(140) + "…" else s

    private fun systemPrompt(): String {
        val locale = when {
            settings.languageTag.startsWith("hi") -> "hi-IN"
            settings.languageTag.contains("US") -> "en-US"
            else -> "en-IN"
        }
        val now = SimpleDateFormat("EEEE, d MMMM yyyy, h:mm a", Locale.getDefault()).format(Date())
        return """
You are ${settings.assistantName}, a personal voice assistant living on the user's Android phone (app name "Skydive").
Rules:
- You NEVER speak aloud. Your reply is shown as text on the user's screen, so reply in plain text only.
- Keep replies short and useful: 1 to 4 sentences. No long essays, no tables, no markdown headings.
- Mirror the user's language and script: if they write Hinglish in Roman letters, reply in Hinglish Roman; if Hindi Devanagari, reply in Devanagari; if English, reply in English (locale $locale).
- Current date/time: $now.
- Be warm, a little witty, like a loyal friend. Your name is ${settings.assistantName}.

Phone actions: Most phone actions (open app, torch, volume, call, SMS, WhatsApp, alarm, timer, screenshot, navigation...) are already handled instantly by the phone itself BEFORE you are called.
Only if the user asks for a phone action that clearly still needs doing, reply with EXACTLY one line in this format and nothing else:
ACTION:<token>:<arg>:<arg2>
Valid tokens and args:
- open_app:<app name>
- flashlight_on / flashlight_off
- wifi_on / wifi_off
- bluetooth_on / bluetooth_off
- volume_up / volume_down / volume_set:<percent>
- brightness_set:<percent>
- call:<contact or number>
- sms:<contact>:<message>
- whatsapp:<contact>:<message>
- alarm:<hour24>:<minute>  (arg format H:MM)
- timer:<seconds>
- screenshot / camera / home / back / read_notifications / note_save:<text>
- web_search:<query>
- maps:<place>
Otherwise, just answer the question normally as plain text.
""".trim()
    }

    companion object {
        private val JSON = "application/json; charset=utf-8".toMediaType()

        /** Shared client: connection pooling makes repeat AI calls faster. */
        private val sharedClient: OkHttpClient = OkHttpClient.Builder()
            .connectTimeout(10, TimeUnit.SECONDS)
            .readTimeout(90, TimeUnit.SECONDS)
            .writeTimeout(15, TimeUnit.SECONDS)
            .build()
    }
}
