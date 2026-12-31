package com.skydive.assistant

import android.Manifest
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Bundle
import android.os.PowerManager
import android.provider.Settings
import androidx.activity.ComponentActivity
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.compose.setContent
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AssistChip
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.FilterChip
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.content.ContextCompat
import androidx.core.app.NotificationManagerCompat
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import com.skydive.assistant.accessibility.MyAccessibilityService
import com.skydive.assistant.brain.AiClient
import com.skydive.assistant.brain.CommandRouter
import com.skydive.assistant.data.AssistantSettings
import com.skydive.assistant.data.SettingsStore
import com.skydive.assistant.service.AssistantService
import com.skydive.assistant.speech.SpeechEngine
import com.skydive.assistant.state.AssistantBus
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/**
 * Skydive home + settings.
 *
 * Design rule from the owner: Skydive NEVER speaks. It listens, and writes
 * its replies as text — here on this screen and in the floating overlay
 * over any app.
 */
class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContent {
            MaterialTheme(
                colorScheme = darkColorScheme(
                    primary = Color(0xFF818CF8),
                    onPrimary = Color.White,
                    secondary = Color(0xFF2DD4BF),
                    background = Color(0xFF0B1220),
                    surface = Color(0xFF111827),
                    surfaceVariant = Color(0xFF1F2937),
                    onBackground = Color(0xFFF1F5F9),
                    onSurface = Color(0xFFF1F5F9)
                )
            ) {
                SkydiveApp()
            }
        }
    }
}

/** Collect a StateFlow into Compose state without extra lifecycle artifacts. */
@Composable
private fun <T> collectFlow(flow: StateFlow<T>): T {
    var value by remember(flow) { mutableStateOf(flow.value) }
    LaunchedEffect(flow) {
        flow.collect { value = it }
    }
    return value
}

@Composable
private fun SkydiveApp() {
    val context = LocalContext.current
    val activity = context as? ComponentActivity
    var screen by remember { mutableStateOf("home") }
    var refreshKey by remember { mutableIntStateOf(0) }

    DisposableEffect(activity) {
        val observer = LifecycleEventObserver { _, event ->
            if (event == Lifecycle.Event.ON_RESUME) refreshKey++
        }
        activity?.lifecycle?.addObserver(observer)
        onDispose { activity?.lifecycle?.removeObserver(observer) }
    }

    // refreshKey is passed down so permission rows re-read their state on resume.
    if (screen == "settings") {
        SettingsScreen(onBack = { screen = "home" })
    } else {
        HomeScreen(
            onOpenSettings = { screen = "settings" },
            refreshTick = refreshKey
        )
    }
}

// --------------------------------------------------------------------------------------
// Home
// --------------------------------------------------------------------------------------

@Composable
private fun HomeScreen(onOpenSettings: () -> Unit, refreshTick: Int) {
    val context = LocalContext.current
    val settings = remember { SettingsStore.load(context) }
    val name = settings.assistantName

    val status = collectFlow(AssistantBus.status)
    val heard = collectFlow(AssistantBus.heardText)
    val reply = collectFlow(AssistantBus.replyText)
    val streaming = collectFlow(AssistantBus.isStreaming)
    val running = collectFlow(AssistantBus.serviceRunning)
    val latency = collectFlow(AssistantBus.lastLatencyMs)
    val history = collectFlow(AssistantBus.history)

    var typedCommand by remember { mutableStateOf("") }
    var pendingCommand by remember { mutableStateOf<String?>(null) }

    val micLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.RequestPermission()
    ) { granted ->
        if (granted) AssistantService.start(context)
    }

    fun sendCommand(text: String) {
        val clean = text.trim()
        if (clean.isEmpty()) return
        val svc = AssistantService.instance
        if (svc != null && running) {
            svc.processTypedCommand(clean)
        } else {
            pendingCommand = clean
            if (hasPermission(context, Manifest.permission.RECORD_AUDIO)) {
                AssistantService.start(context)
            } else {
                micLauncher.launch(Manifest.permission.RECORD_AUDIO)
            }
        }
    }

    LaunchedEffect(running) {
        val pending = pendingCommand
        if (running && !pending.isNullOrBlank()) {
            kotlinx.coroutines.delay(700)
            AssistantService.instance?.processTypedCommand(pending)
            pendingCommand = null
        }
    }

    val listening = running && (status == AssistantBus.Status.LISTENING ||
        status == AssistantBus.Status.HEARD)
    val orbTransition = rememberInfiniteTransition(label = "orb")
    val orbScale by orbTransition.animateFloat(
        initialValue = 1f,
        targetValue = 1.07f,
        animationSpec = infiniteRepeatable(
            animation = tween(durationMillis = 850),
            repeatMode = RepeatMode.Reverse
        ),
        label = "orbScale"
    )

    val statusText = when {
        !running -> "Band hai. Neeche \"Sunna shuru karo\" dabao."
        status == AssistantBus.Status.LISTENING -> "Sun raha hoon… bolo \"Hey $name\""
        status == AssistantBus.Status.HEARD -> "Sun raha hoon…"
        status == AssistantBus.Status.THINKING -> "Soch raha hai…"
        status == AssistantBus.Status.REPLYING -> "Likha raha hai… ✍️"
        status == AssistantBus.Status.ERROR -> "Ek dikkat hai — neeche dekho"
        else -> "Chal raha hai"
    }

    LazyColumn(
        modifier = Modifier
            .fillMaxSize()
            .background(Color(0xFF0B1220)),
        contentPadding = PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp)
    ) {
        item {
            Row(
                modifier = Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically
            ) {
                Column(modifier = Modifier.weight(1f)) {
                    Text("Skydive", fontSize = 26.sp, fontWeight = FontWeight.Bold)
                    Text(
                        "Tumhara voice assistant — sunta hai, text me likhta hai",
                        fontSize = 13.sp,
                        color = Color(0xFF94A3B8)
                    )
                }
                OutlinedButton(onClick = onOpenSettings) {
                    Text("⚙️ Settings")
                }
            }
        }

        item {
            Column(
                modifier = Modifier.fillMaxWidth(),
                horizontalAlignment = Alignment.CenterHorizontally
            ) {
                Box(
                    modifier = Modifier
                        .size(148.dp)
                        .graphicsLayer {
                            val s = if (listening) orbScale else 1f
                            scaleX = s
                            scaleY = s
                        }
                        .clip(CircleShape)
                        .background(
                            Brush.radialGradient(
                                colors = listOf(
                                    Color(0xFF6366F1),
                                    Color(0xFF0EA5E9)
                                )
                            )
                        )
                        .border(
                            width = if (listening) 4.dp else 0.dp,
                            color = Color(0xFF2DD4BF),
                            shape = CircleShape
                        ),
                    contentAlignment = Alignment.Center
                ) {
                    Text(
                        if (running) "🎙️" else "😴",
                        fontSize = 52.sp,
                        modifier = Modifier.padding(top = 2.dp)
                        // scale animation applied via size trick below
                    )
                }
                Spacer(Modifier.height(10.dp))
                Text(statusText, fontSize = 15.sp, fontWeight = FontWeight.Medium)
                if (latency > 0 && (reply.isNotBlank())) {
                    Spacer(Modifier.height(4.dp))
                    Text(
                        "⚡ Pichla jawab: ${latency} ms me",
                        fontSize = 12.sp,
                        color = Color(0xFF2DD4BF)
                    )
                }
                if (listening) {
                    Text(
                        "● sun raha hai ●",
                        fontSize = 11.sp,
                        color = Color(0xFF2DD4BF),
                        modifier = Modifier.padding(top = 2.dp)
                    )
                }
            }
        }

        item {
            Card(
                colors = CardDefaults.cardColors(containerColor = Color(0xFF111827)),
                modifier = Modifier.fillMaxWidth()
            ) {
                Column(Modifier.padding(16.dp)) {
                    Text(
                        "📝 $name likhta hai:",
                        fontSize = 14.sp,
                        fontWeight = FontWeight.Bold,
                        color = Color(0xFFA5B4FC)
                    )
                    Spacer(Modifier.height(6.dp))
                    Text(
                        reply.ifBlank {
                            "Yahan jawab text me dikhega — main bolunga nahi. Try karo: \"Hey $name, tumhara naam kya hai?\" (naam wala sawal milliseconds me jawab paata hai ⚡)"
                        },
                        fontSize = 16.sp,
                        color = if (reply.isBlank()) Color(0xFF64748B) else Color(0xFFF8FAFC)
                    )
                    if (streaming) {
                        Spacer(Modifier.height(4.dp))
                        Text("likh raha hai…", fontSize = 12.sp, color = Color(0xFF94A3B8))
                    }
                }
            }
        }

        if (heard.isNotBlank()) {
            item {
                Text(
                    "🎙️ Tumne kaha: \"$heard\"",
                    fontSize = 14.sp,
                    color = Color(0xFFCBD5E1)
                )
            }
        }

        item {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(10.dp)
            ) {
                Button(
                    onClick = {
                        if (running) {
                            AssistantService.stop(context)
                        } else if (hasPermission(context, Manifest.permission.RECORD_AUDIO)) {
                            AssistantService.start(context)
                        } else {
                            micLauncher.launch(Manifest.permission.RECORD_AUDIO)
                        }
                    },
                    modifier = Modifier.weight(1f)
                ) {
                    Text(if (running) "⏹ Band karo" else "🎙️ Sunna shuru karo", fontSize = 16.sp)
                }
                Button(
                    onClick = { AssistantService.pushToTalk(context) },
                    enabled = running
                ) {
                    Text("🎙️ Bolna hai")
                }
            }
            if (running) {
                Spacer(Modifier.height(6.dp))
                Text(
                    "Background me bhi sunega — kisi bhi app ke upar floating bubble dikhega. Us par tap karke jawab padh sakte ho.",
                    fontSize = 12.sp,
                    color = Color(0xFF94A3B8)
                )
            }
        }

        item {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                verticalAlignment = Alignment.CenterVertically
            ) {
                OutlinedTextField(
                    value = typedCommand,
                    onValueChange = { typedCommand = it },
                    modifier = Modifier.weight(1f),
                    placeholder = { Text("Type karke command bhejo…") },
                    singleLine = true,
                    keyboardOptions = KeyboardOptions(imeAction = ImeAction.Send),
                    keyboardActions = KeyboardActions(
                        onSend = {
                            sendCommand(typedCommand)
                            typedCommand = ""
                        }
                    )
                )
                Button(onClick = {
                    sendCommand(typedCommand)
                    typedCommand = ""
                }) {
                    Text("Bhejo ➤")
                }
            }
        }

        item {
            Text("Try karke dekho:", fontSize = 13.sp, color = Color(0xFF94A3B8))
            Spacer(Modifier.height(6.dp))
            LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                items(CommandRouter.teachExamples()) { example ->
                    AssistChip(
                        onClick = { sendCommand(example) },
                        label = { Text(example, fontSize = 12.sp) }
                    )
                }
            }
        }

        if (!SpeechEngine.isAvailable(context)) {
            item {
                Card(colors = CardDefaults.cardColors(containerColor = Color(0xFF451A03))) {
                    Text(
                        "⚠️ Is phone me Google speech recognition available nahi lagta. " +
                            "Google app update/install karo, ya upar type karke command bhejo — " +
                            "typed commands poori tarah chalte hain.",
                        modifier = Modifier.padding(14.dp),
                        fontSize = 13.sp
                    )
                }
            }
        }

        item {
            PermissionsCard(refreshTick)
        }

        if (history.isNotEmpty()) {
            item {
                Text("Baatchit", fontSize = 16.sp, fontWeight = FontWeight.Bold)
            }
            items(history.takeLast(14).reversed()) { entry ->
                Row(modifier = Modifier.fillMaxWidth()) {
                    Text(
                        if (entry.fromUser) "Tum: " else "$name: ",
                        fontSize = 13.sp,
                        fontWeight = FontWeight.Bold,
                        color = if (entry.fromUser) Color(0xFF38BDF8) else Color(0xFFA5B4FC)
                    )
                    Text(
                        entry.text,
                        fontSize = 13.sp,
                        color = Color(0xFFE2E8F0),
                        modifier = Modifier.weight(1f)
                    )
                }
            }
        }

        item { Spacer(Modifier.height(24.dp)) }
    }
}

// --------------------------------------------------------------------------------------
// Permissions
// --------------------------------------------------------------------------------------

@Composable
private fun PermissionsCard(refreshTick: Int) {
    // Read on every execution so ON_RESUME (refreshTick change) re-evaluates.
    @Suppress("UNUSED_VARIABLE") val tick = refreshTick
    val context = LocalContext.current
    // Re-read on every recomposition (parent refreshes on ON_RESUME).
    val micGranted = hasPermission(context, Manifest.permission.RECORD_AUDIO)
    val contactsGranted = hasPermission(context, Manifest.permission.READ_CONTACTS)
    val callGranted = hasPermission(context, Manifest.permission.CALL_PHONE)
    val smsGranted = hasPermission(context, Manifest.permission.SEND_SMS)
    val trioGranted = contactsGranted && callGranted && smsGranted
    val overlayGranted = isOverlayGranted(context)
    val a11yGranted = isAccessibilityEnabled(context)
    val notifGranted = NotificationManagerCompat.getEnabledListenerPackages(context)
        .contains(context.packageName)
    val writeGranted = Settings.System.canWrite(context)
    val dndGranted = isDndAccessGranted(context)
    val batteryOk = isBatteryUnrestricted(context)

    val micLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.RequestPermission()
    ) { }
    val trioLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.RequestMultiplePermissions()
    ) { }

    Card(colors = CardDefaults.cardColors(containerColor = Color(0xFF111827))) {
        Column(Modifier.padding(14.dp)) {
            Text("🔐 Permissions", fontSize = 15.sp, fontWeight = FontWeight.Bold)
            Text(
                "Ye sab ek baar Allow kar do — phir Skydive background me sunega aur phone control karega.",
                fontSize = 12.sp,
                color = Color(0xFF94A3B8)
            )
            Spacer(Modifier.height(8.dp))

            PermissionRow(
                title = "Microphone (sunne ke liye)",
                granted = micGranted,
                actionLabel = "Allow"
            ) { micLauncher.launch(Manifest.permission.RECORD_AUDIO) }

            PermissionRow(
                title = "Floating bubble (screen par jawab)",
                granted = overlayGranted,
                actionLabel = "Allow"
            ) { openOverlaySettings(context) }

            PermissionRow(
                title = "Accessibility (Home/Back/tap/screenshot)",
                granted = a11yGranted,
                actionLabel = "ON karo"
            ) { openAccessibilitySettings(context) }

            PermissionRow(
                title = "Notification access (\"notifications padho\")",
                granted = notifGranted,
                actionLabel = "Allow"
            ) { openNotificationListenerSettings(context) }

            PermissionRow(
                title = "Contacts / Call / SMS",
                granted = trioGranted,
                hint = if (trioGranted) "" else "Call, SMS aur WhatsApp naam se karne ke liye",
                actionLabel = "Allow"
            ) {
                trioLauncher.launch(
                    arrayOf(
                        Manifest.permission.READ_CONTACTS,
                        Manifest.permission.CALL_PHONE,
                        Manifest.permission.SEND_SMS
                    )
                )
            }

            PermissionRow(
                title = "Brightness control",
                granted = writeGranted,
                actionLabel = "Allow"
            ) { openWriteSettings(context) }

            PermissionRow(
                title = "Do Not Disturb access",
                granted = dndGranted,
                actionLabel = "Allow"
            ) { openDndSettings(context) }

            PermissionRow(
                title = "Battery optimization off (kabhi band na ho)",
                granted = batteryOk,
                hint = "Recommended — warna phone isey band kar sakta hai",
                actionLabel = "Allow"
            ) { openBatterySettings(context) }
        }
    }
}

@Composable
private fun PermissionRow(
    title: String,
    granted: Boolean,
    hint: String = "",
    actionLabel: String,
    onAction: () -> Unit
) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .padding(vertical = 5.dp),
        verticalAlignment = Alignment.CenterVertically
    ) {
        Text(if (granted) "🟢" else "⚪", fontSize = 12.sp)
        Spacer(Modifier.width(8.dp))
        Column(Modifier.weight(1f)) {
            Text(title, fontSize = 13.sp)
            if (hint.isNotBlank()) {
                Text(hint, fontSize = 11.sp, color = Color(0xFF94A3B8))
            }
        }
        if (!granted) {
            OutlinedButton(onClick = onAction, contentPadding = PaddingValues(horizontal = 10.dp, vertical = 2.dp)) {
                Text(actionLabel, fontSize = 12.sp)
            }
        } else {
            Text("ON", fontSize = 11.sp, color = Color(0xFF34D399))
        }
    }
}

// --------------------------------------------------------------------------------------
// Settings
// --------------------------------------------------------------------------------------

@OptIn(androidx.compose.material3.ExperimentalMaterial3Api::class)
@Composable
private fun SettingsScreen(onBack: () -> Unit) {
    val context = LocalContext.current
    val initial = remember { SettingsStore.load(context) }

    var assistantName by remember { mutableStateOf(initial.assistantName) }
    var provider by remember { mutableStateOf(initial.provider) }
    var apiKey by remember { mutableStateOf(initial.apiKey) }
    var model by remember { mutableStateOf(initial.model) }
    var languageTag by remember { mutableStateOf(initial.languageTag) }
    var wakeRequired by remember { mutableStateOf(initial.wakeWordRequired) }
    var followUpSeconds by remember { mutableIntStateOf(initial.followUpSeconds) }
    var overlayEnabled by remember { mutableStateOf(initial.overlayEnabled) }
    var autoStart by remember { mutableStateOf(initial.autoStartOnBoot) }
    var savedMsg by remember { mutableStateOf("") }
    var testResult by remember { mutableStateOf("") }
    var testing by remember { mutableStateOf(false) }
    val scope = rememberCoroutineScope()

    fun save(showMsg: Boolean = true) {
        val toSave = AssistantSettings(
            assistantName = assistantName.trim().ifBlank { "Nova" },
            provider = provider,
            apiKey = apiKey.trim(),
            model = model.trim().ifBlank {
                if (provider == SettingsStore.PROVIDER_OPENAI) SettingsStore.OPENAI_DEFAULT_MODEL
                else SettingsStore.GEMINI_DEFAULT_MODEL
            },
            languageTag = languageTag,
            wakeWordRequired = wakeRequired,
            followUpSeconds = followUpSeconds,
            overlayEnabled = overlayEnabled,
            autoStartOnBoot = autoStart,
            defaultCountryCode = initial.defaultCountryCode
        )
        SettingsStore.save(context, toSave)
        AssistantService.notifySettingsChanged(context)
        if (showMsg) savedMsg = "✅ Save ho gaya! Agar service chal rahi hai to nayi settings turant lagu ho gayi."
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(Color(0xFF0B1220))
            .verticalScroll(rememberScrollState())
            .padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp)
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            OutlinedButton(onClick = onBack) { Text("⬅ Wapas") }
            Spacer(Modifier.width(10.dp))
            Text("Settings", fontSize = 22.sp, fontWeight = FontWeight.Bold)
        }

        // --- Assistant identity ---
        Card(colors = CardDefaults.cardColors(containerColor = Color(0xFF111827))) {
            Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Text("🤖 Apna assistant", fontSize = 15.sp, fontWeight = FontWeight.Bold)
                OutlinedTextField(
                    value = assistantName,
                    onValueChange = { assistantName = it },
                    label = { Text("Assistant ka naam / wake word") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth()
                )
                Text(
                    "Bolo: \"Hey ${assistantName.trim().ifBlank { "Nova" }}, …\" — naam badalte hi wake word badal jayega. " +
                        "Naam puchoge to turant (milliseconds me) jawab milega ⚡",
                    fontSize = 12.sp,
                    color = Color(0xFF94A3B8)
                )
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Column(Modifier.weight(1f)) {
                        Text("Wake word zaroori hai", fontSize = 14.sp)
                        Text(
                            "OFF = sab awaaz par react karega (TV se bhi 😅). ON = sirf \"" +
                                "${assistantName.trim().ifBlank { "Nova" }}\" bolne par.",
                            fontSize = 11.sp,
                            color = Color(0xFF94A3B8)
                        )
                    }
                    Switch(checked = wakeRequired, onCheckedChange = { wakeRequired = it })
                }
                Text("Jawab ke baad bina naam bole follow-up:", fontSize = 13.sp)
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    listOf(6, 12, 20, 30).forEach { secs ->
                        FilterChip(
                            selected = followUpSeconds == secs,
                            onClick = { followUpSeconds = secs },
                            label = { Text("${secs}s") }
                        )
                    }
                }
            }
        }

        // --- AI brain ---
        Card(colors = CardDefaults.cardColors(containerColor = Color(0xFF111827))) {
            Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Text("🧠 AI dimaag", fontSize = 15.sp, fontWeight = FontWeight.Bold)
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    FilterChip(
                        selected = provider == SettingsStore.PROVIDER_GEMINI,
                        onClick = {
                            provider = SettingsStore.PROVIDER_GEMINI
                            model = SettingsStore.GEMINI_DEFAULT_MODEL
                        },
                        label = { Text("Google Gemini (free)") }
                    )
                    FilterChip(
                        selected = provider == SettingsStore.PROVIDER_OPENAI,
                        onClick = {
                            provider = SettingsStore.PROVIDER_OPENAI
                            model = SettingsStore.OPENAI_DEFAULT_MODEL
                        },
                        label = { Text("OpenAI (paid)") }
                    )
                }
                OutlinedTextField(
                    value = apiKey,
                    onValueChange = { apiKey = it },
                    label = { Text("API key") },
                    placeholder = {
                        Text(
                            if (provider == SettingsStore.PROVIDER_OPENAI) "sk-…" else "AIza…"
                        )
                    },
                    singleLine = true,
                    visualTransformation = PasswordVisualTransformation(),
                    modifier = Modifier.fillMaxWidth()
                )
                Text(
                    "Key sirf is phone me save hoti hai (app ke andar). " +
                        if (provider == SettingsStore.PROVIDER_OPENAI)
                            "Bina key ke sirf phone commands chalenge."
                        else
                            "Gemini ki free key Google AI Studio se milti hai (koi card nahi lagta).",
                    fontSize = 12.sp,
                    color = Color(0xFF94A3B8)
                )
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedButton(onClick = {
                        val url = if (provider == SettingsStore.PROVIDER_OPENAI)
                            "https://platform.openai.com/api-keys"
                        else "https://aistudio.google.com/apikey"
                        context.startActivity(
                            Intent(Intent.ACTION_VIEW, Uri.parse(url))
                                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                        )
                    }) {
                        Text(
                            if (provider == SettingsStore.PROVIDER_OPENAI) "OpenAI key lo ↗"
                            else "Free Gemini key lo ↗"
                        )
                    }
                }
                OutlinedTextField(
                    value = model,
                    onValueChange = { model = it },
                    label = { Text("Model") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth()
                )
                Row(
                    modifier = Modifier.horizontalScroll(rememberScrollState()),
                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    val presets = if (provider == SettingsStore.PROVIDER_OPENAI) {
                        listOf("gpt-4o-mini", "gpt-4.1-mini", "gpt-4o")
                    } else {
                        listOf("gemini-2.5-flash-lite", "gemini-2.5-flash", "gemini-2.0-flash")
                    }
                    presets.forEach { preset ->
                        FilterChip(
                            selected = model == preset,
                            onClick = { model = preset },
                            label = { Text(preset, fontSize = 11.sp) }
                        )
                    }
                }
                Text("Bhasha (sunne ke liye):", fontSize = 13.sp)
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    FilterChip(
                        selected = languageTag == "en-IN",
                        onClick = { languageTag = "en-IN" },
                        label = { Text("English (India)") }
                    )
                    FilterChip(
                        selected = languageTag == "hi-IN",
                        onClick = { languageTag = "hi-IN" },
                        label = { Text("हिन्दी") }
                    )
                    FilterChip(
                        selected = languageTag == "en-US",
                        onClick = { languageTag = "en-US" },
                        label = { Text("English (US)") }
                    )
                }
                OutlinedButton(
                    onClick = {
                        save(showMsg = false)
                        testing = true
                        testResult = "Test ho raha hai…"
                        val snapshot = SettingsStore.load(context)
                        val client = AiClient(snapshot)
                        client.testConnection(object : AiClient.StreamCallback {
                            override fun onToken(token: String) = Unit
                            override fun onComplete(fullText: String) {
                                scope.launch {
                                    withContext(Dispatchers.Main) {
                                        testing = false
                                        testResult = "✅ Connection ban gaya! AI ka jawab: \"${fullText.trim().take(80)}\""
                                    }
                                }
                            }
                            override fun onError(message: String) {
                                scope.launch {
                                    withContext(Dispatchers.Main) {
                                        testing = false
                                        testResult = "❌ $message"
                                    }
                                }
                            }
                        })
                    },
                    enabled = !testing
                ) {
                    Text(if (testing) "Test ho raha hai…" else "🔌 Connection test karo")
                }
                if (testResult.isNotBlank()) {
                    Text(testResult, fontSize = 13.sp)
                }
            }
        }

        // --- Screen / startup ---
        Card(colors = CardDefaults.cardColors(containerColor = Color(0xFF111827))) {
            Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Text("🖥️ Screen aur shuruaat", fontSize = 15.sp, fontWeight = FontWeight.Bold)
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Column(Modifier.weight(1f)) {
                        Text("Floating bubble + panel", fontSize = 14.sp)
                        Text(
                            "Kisi bhi app ke upar chhota bubble; tap karne par jawab panel khulta hai.",
                            fontSize = 11.sp,
                            color = Color(0xFF94A3B8)
                        )
                    }
                    Switch(checked = overlayEnabled, onCheckedChange = { overlayEnabled = it })
                }
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Column(Modifier.weight(1f)) {
                        Text("Phone on hone par auto-start", fontSize = 14.sp)
                        Text(
                            "Reboot ke baad khud sunna shuru kar dega (microphone permission pehle se honi chahiye).",
                            fontSize = 11.sp,
                            color = Color(0xFF94A3B8)
                        )
                    }
                    Switch(checked = autoStart, onCheckedChange = { autoStart = it })
                }
            }
        }

        Button(
            onClick = { save() },
            modifier = Modifier.fillMaxWidth()
        ) {
            Text("💾 Save karo", fontSize = 16.sp)
        }
        if (savedMsg.isNotBlank()) {
            Text(savedMsg, fontSize = 13.sp, color = Color(0xFF34D399))
        }
        Spacer(Modifier.height(12.dp))
        Text(
            "Yaad rakho: Skydive bolta nahi hai — saare jawab screen par text me likhega. " +
                "Local commands (app kholo, torch, call…) bina internet turant hote hain; " +
                "AI wale sawalon ke liye internet + API key chahiye.",
            fontSize = 12.sp,
            color = Color(0xFF94A3B8)
        )
        Spacer(Modifier.height(24.dp))
    }
}

// --------------------------------------------------------------------------------------
// Permission helpers
// --------------------------------------------------------------------------------------

private fun hasPermission(context: Context, permission: String): Boolean =
    ContextCompat.checkSelfPermission(context, permission) == PackageManager.PERMISSION_GRANTED

/** Overlay permission via AppOps (equivalent to Settings.canDrawOverlays). */
private fun isOverlayGranted(context: Context): Boolean {
    val ops = context.getSystemService(Context.APP_OPS_SERVICE) as android.app.AppOpsManager
    @Suppress("DEPRECATION")
    val mode = ops.checkOpNoThrow(
        android.app.AppOpsManager.OPSTR_SYSTEM_ALERT_WINDOW,
        android.os.Process.myUid(),
        context.packageName
    )
    return mode == android.app.AppOpsManager.MODE_ALLOWED
}

private fun isAccessibilityEnabled(context: Context): Boolean {
    val flat = Settings.Secure.getString(
        context.contentResolver, Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES
    ) ?: return false
    val component = android.content.ComponentName(context, MyAccessibilityService::class.java)
    return flat.split(':').any { it.equals(component.flattenToString(), ignoreCase = true) }
}

private fun isDndAccessGranted(context: Context): Boolean {
    val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as android.app.NotificationManager
    return nm.isNotificationPolicyAccessGranted
}

private fun isBatteryUnrestricted(context: Context): Boolean {
    val pm = context.getSystemService(Context.POWER_SERVICE) as PowerManager
    return pm.isIgnoringBatteryOptimizations(context.packageName)
}

private fun openOverlaySettings(context: Context) {
    val intent = Intent(
        Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
        Uri.parse("package:${context.packageName}")
    ).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    context.startActivity(intent)
}

private fun openAccessibilitySettings(context: Context) {
    context.startActivity(
        Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    )
}

private fun openNotificationListenerSettings(context: Context) {
    context.startActivity(
        Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    )
}

private fun openWriteSettings(context: Context) {
    val intent = Intent(
        Settings.ACTION_MANAGE_WRITE_SETTINGS,
        Uri.parse("package:${context.packageName}")
    ).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    context.startActivity(intent)
}

private fun openDndSettings(context: Context) {
    context.startActivity(
        Intent("android.settings.NOTIFICATION_POLICY_ACCESS_SETTINGS")
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    )
}

private fun openBatterySettings(context: Context) {
    try {
        val intent = Intent(
            Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS,
            Uri.parse("package:${context.packageName}")
        ).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        context.startActivity(intent)
    } catch (_: Exception) {
        context.startActivity(
            Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        )
    }
}
