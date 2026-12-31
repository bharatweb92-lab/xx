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
 * Streaming chat client for Google Gemini (AI Studio) and OpenAI.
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

    private val client: OkHttpClient = sharedClient

    fun streamChat(
        history: List<Pair<String, String>>,
        userText: String,
        callback: StreamCallback
    ) {
        if (settings.apiKey.isBlank()) {
            callback.onError(
                "AI ke liye API key nahi hai. Settings me apni free Google Gemini (AI Studio) key daalo — bina key ke bhi phone commands (open app, torch, call…) chalte rahenge. ⚡"
            )
            return
        }
        val turns = history + ("user" to userText)
        val request = try {
            when (settings.provider) {
                SettingsStore.PROVIDER_OPENAI -> buildOpenAIRequest(turns)
                else -> buildGeminiRequest(turns)
            }
        } catch (e: Exception) {
            callback.onError("Request banate waqt error: ${e.message}")
            return
        }

        client.newCall(request).enqueue(object : Callback {
            private val buffer = StringBuilder()
            @Volatile private var firstTokenAt = 0L

            override fun onFailure(call: Call, e: IOException) {
                callback.onError(
                    "Network error (${e.javaClass.simpleName}). Internet on karke dobara try karo."
                )
            }

            override fun onResponse(call: Call, response: Response) {
                response.use {
                    if (!response.isSuccessful) {
                        val body = runCatching { response.body?.string() }.getOrNull().orEmpty()
                        callback.onError(
                            when (response.code) {
                                400, 401, 403 ->
                                    "API key galat hai ya model naam sahi nahi hai (HTTP ${response.code}). Settings me key/model check karo. ${shorten(body)}"
                                404 ->
                                    "Model nahi mila (HTTP 404). Settings me model naam Gemini ke liye \"gemini-2.5-flash-lite\" rakho."
                                429 ->
                                    "Bahut zyada requests ho gayi (rate limit). Thodi der baad try karo."
                                else -> "AI server error (HTTP ${response.code}). ${shorten(body)}"
                            }
                        )
                        return
                    }
                    val source = response.body?.source()
                        ?: run {
                            callback.onError("AI se khaali jawab aaya.")
                            return
                        }
                    try {
                        while (true) {
                            val line = source.readUtf8Line() ?: break
                            val token = parseSseLine(line) ?: continue
                            if (token.isEmpty()) continue
                            if (firstTokenAt == 0L) firstTokenAt = System.currentTimeMillis()
                            synchronized(buffer) { buffer.append(token) }
                            callback.onToken(token)
                        }
                    } catch (e: Exception) {
                        if (buffer.isEmpty()) {
                            callback.onError("Jawab padhte waqt error: ${e.message}")
                            return
                        }
                    }
                    val full = synchronized(buffer) { buffer.toString() }
                    if (full.isBlank()) {
                        callback.onError("AI ne khaali jawab diya. Dobara try karo.")
                    } else {
                        callback.onComplete(full)
                    }
                }
            }
        })
    }

    /** One-shot ping used by the Settings "Test connection" button. */
    fun testConnection(callback: StreamCallback) {
        streamChat(emptyList(), "Reply with exactly: OK", callback)
    }

    // ---- Gemini ---------------------------------------------------------------------

    private fun buildGeminiRequest(turns: List<Pair<String, String>>): Request {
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
                    .put("temperature", 0.6)
                    .put("maxOutputTokens", 400)
            )
        val url = "https://generativelanguage.googleapis.com/v1beta/models/" +
            "${settings.model}:streamGenerateContent?alt=sse&key=${settings.apiKey}"
        return Request.Builder()
            .url(url)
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

    private fun buildOpenAIRequest(turns: List<Pair<String, String>>): Request {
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
            .put("model", settings.model)
            .put("messages", messages)
            .put("stream", true)
            .put("max_tokens", 400)
            .put("temperature", 0.6)
        return Request.Builder()
            .url("https://api.openai.com/v1/chat/completions")
            .header("Authorization", "Bearer ${settings.apiKey}")
            .post(body.toString().toRequestBody(JSON))
            .build()
    }

    private fun parseOpenAIToken(data: String): String? {
        return try {
            val obj = JSONObject(data)
            val choices = obj.optJSONArray("choices") ?: return null
            if (choices.length() == 0) return null
            val delta = choices.getJSONObject(0).optJSONObject("delta") ?: return null
            delta.optString("content", null)
        } catch (_: Exception) {
            null
        }
    }

    // ---- Shared ---------------------------------------------------------------------------

    private fun parseSseLine(line: String): String? {
        val trimmed = line.trim()
        if (!trimmed.startsWith("data:")) return null
        val data = trimmed.removePrefix("data:").trim()
        if (data.isEmpty() || data == "[DONE]") return null
        return when (settings.provider) {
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
You are ${settings.assistantName}, a personal voice assistant living on the user's Android phone (called "Skydive").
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
