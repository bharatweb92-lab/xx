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
import androidx.compose.foundation.BorderStroke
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
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AssistChip
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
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
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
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

// --------------------------------------------------------------------------------------
// Design tokens (professional dark theme)
// --------------------------------------------------------------------------------------

private val SkydiveBg = Color(0xFF070B16)
private val SkydiveSurface = Color(0xFF0F172A)
private val SkydiveSurface2 = Color(0xFF1E293B)
private val SkydiveIndigo = Color(0xFF6366F1)
private val SkydiveIndigoLight = Color(0xFFA5B4FC)
private val SkydiveViolet = Color(0xFF8B5CF6)
private val SkydiveTeal = Color(0xFF2DD4BF)
private val SkydiveMuted = Color(0xFF94A3B8)
private val SkydiveFaint = Color(0xFF64748B)
private val SkydiveSuccess = Color(0xFF34D399)
private val SkydiveAmber = Color(0xFFF59E0B)
private val SkydiveBorder = Color(0x1FFFFFFF)

private val cardBorder = BorderStroke(1.dp, SkydiveBorder)
private val cardShape = RoundedCornerShape(20.dp)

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
                    primary = SkydiveIndigo,
                    onPrimary = Color.White,
                    secondary = SkydiveTeal,
                    background = SkydiveBg,
                    surface = SkydiveSurface,
                    surfaceVariant = SkydiveSurface2,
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

    // Recomputed whenever refreshTick changes (ON_RESUME).
    val overlayGranted = isOverlayGranted(context)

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

    // Coming back from the overlay-permission Settings screen: if the user
    // just granted "display over apps", start the bubble immediately.
    LaunchedEffect(refreshTick) {
        if (running) AssistantService.instance?.retryOverlay()
    }

    val listening = running && (status == AssistantBus.Status.LISTENING ||
        status == AssistantBus.Status.HEARD)
    val orbTransition = rememberInfiniteTransition(label = "orb")
    val orbScale by orbTransition.animateFloat(
        initialValue = 1f,
        targetValue = 1.06f,
        animationSpec = infiniteRepeatable(
            animation = tween(durationMillis = 900),
            repeatMode = RepeatMode.Reverse
        ),
        label = "orbScale"
    )

    val statusText = when {
        !running -> "Band hai — neeche se shuru karo"
        status == AssistantBus.Status.LISTENING -> "Sun raha hoon… bolo \"Hey $name\""
        status == AssistantBus.Status.HEARD -> "Sun raha hoon…"
        status == AssistantBus.Status.THINKING -> "Soch raha hai…"
        status == AssistantBus.Status.REPLYING -> "Likha raha hai…"
        status == AssistantBus.Status.ERROR -> "Ek dikkat hai — neeche dekho"
        else -> "Chal raha hai"
    }
    val statusDot = when {
        !running -> SkydiveFaint
        status == AssistantBus.Status.LISTENING ||
            status == AssistantBus.Status.HEARD -> SkydiveSuccess
        status == AssistantBus.Status.THINKING -> SkydiveAmber
        status == AssistantBus.Status.REPLYING -> SkydiveViolet
        status == AssistantBus.Status.ERROR -> Color(0xFFF87171)
        else -> SkydiveTeal
    }

    LazyColumn(
        modifier = Modifier
            .fillMaxSize()
            .background(SkydiveBg),
        contentPadding = PaddingValues(horizontal = 18.dp, vertical = 16.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp)
    ) {
        // ---- Header ----
        item {
            Row(
                modifier = Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically
            ) {
                Box(
                    modifier = Modifier
                        .size(46.dp)
                        .clip(RoundedCornerShape(14.dp))
                        .background(
                            Brush.linearGradient(
                                listOf(SkydiveIndigo, SkydiveTeal)
                            )
                        ),
                    contentAlignment = Alignment.Center
                ) {
                    Icon(
                        painter = painterResource(R.drawable.ic_wave),
                        contentDescription = null,
                        tint = Color.White,
                        modifier = Modifier.size(24.dp)
                    )
                }
                Spacer(Modifier.width(12.dp))
                Column(modifier = Modifier.weight(1f)) {
                    Text(
                        "Skydive",
                        fontSize = 22.sp,
                        fontWeight = FontWeight.Bold,
                        letterSpacing = 0.2.sp
                    )
                    Text(
                        "LISTENS  •  WRITES  •  CONTROLS",
                        fontSize = 10.sp,
                        color = SkydiveMuted,
                        letterSpacing = 1.6.sp
                    )
                }
                IconButton(
                    onClick = onOpenSettings,
                    modifier = Modifier
                        .size(44.dp)
                        .clip(CircleShape)
                        .background(SkydiveSurface)
                        .border(1.dp, SkydiveBorder, CircleShape)
                ) {
                    Icon(
                        painter = painterResource(R.drawable.ic_settings),
                        contentDescription = "Settings",
                        tint = Color(0xFFE2E8F0),
                        modifier = Modifier.size(21.dp)
                    )
                }
            }
        }

        // ---- Orb + status ----
        item {
            Column(
                modifier = Modifier.fillMaxWidth(),
                horizontalAlignment = Alignment.CenterHorizontally
            ) {
                Box(
                    modifier = Modifier.size(178.dp),
                    contentAlignment = Alignment.Center
                ) {
                    Box(
                        Modifier
                            .size(172.dp)
                            .clip(CircleShape)
                            .border(1.dp, Color(0x14FFFFFF), CircleShape)
                    )
                    Box(
                        Modifier
                            .size(150.dp)
                            .clip(CircleShape)
                            .border(1.dp, Color(0x22FFFFFF), CircleShape)
                    )
                    Box(
                        modifier = Modifier
                            .size(124.dp)
                            .graphicsLayer {
                                val s = if (listening) orbScale else 1f
                                scaleX = s
                                scaleY = s
                            }
                            .clip(CircleShape)
                            .background(
                                Brush.radialGradient(
                                    colors = listOf(
                                        Color(0xFF818CF8),
                                        SkydiveIndigo,
                                        Color(0xFF0EA5E9)
                                    )
                                )
                            )
                            .border(
                                width = if (listening) 3.dp else 0.dp,
                                color = SkydiveTeal,
                                shape = CircleShape
                            ),
                        contentAlignment = Alignment.Center
                    ) {
                        Icon(
                            painter = painterResource(
                                if (running) R.drawable.ic_mic else R.drawable.ic_wave
                            ),
                            contentDescription = null,
                            tint = Color.White,
                            modifier = Modifier.size(if (running) 48.dp else 40.dp)
                        )
                    }
                }
                Spacer(Modifier.height(12.dp))
                Row(
                    modifier = Modifier
                        .clip(RoundedCornerShape(50.dp))
                        .background(SkydiveSurface)
                        .border(1.dp, SkydiveBorder, RoundedCornerShape(50.dp))
                        .padding(horizontal = 14.dp, vertical = 8.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Box(
                        Modifier
                            .size(8.dp)
                            .clip(CircleShape)
                            .background(statusDot)
                    )
                    Spacer(Modifier.width(8.dp))
                    Text(statusText, fontSize = 13.sp, fontWeight = FontWeight.Medium)
                }
                if (latency > 0 && reply.isNotBlank()) {
                    Spacer(Modifier.height(8.dp))
                    Text(
                        "⚡ Pichla jawab ${latency} ms me aaya",
                        fontSize = 11.5.sp,
                        color = SkydiveTeal,
                        fontWeight = FontWeight.Medium
                    )
                }
            }
        }

        // ---- Reply card ----
        item {
            Card(
                shape = cardShape,
                colors = CardDefaults.cardColors(containerColor = SkydiveSurface),
                border = cardBorder,
                modifier = Modifier.fillMaxWidth()
            ) {
                Column(Modifier.padding(18.dp)) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Box(
                            modifier = Modifier
                                .size(30.dp)
                                .clip(RoundedCornerShape(9.dp))
                                .background(SkydiveIndigo.copy(alpha = 0.18f)),
                            contentAlignment = Alignment.Center
                        ) {
                            Icon(
                                painter = painterResource(R.drawable.ic_bolt),
                                contentDescription = null,
                                tint = SkydiveIndigoLight,
                                modifier = Modifier.size(17.dp)
                            )
                        }
                        Spacer(Modifier.width(10.dp))
                        Text(
                            "$name likhta hai",
                            fontSize = 14.sp,
                            fontWeight = FontWeight.Bold
                        )
                        Spacer(Modifier.weight(1f))
                        if (streaming) {
                            CircularProgressIndicator(
                                modifier = Modifier.size(16.dp),
                                strokeWidth = 2.dp,
                                color = SkydiveIndigoLight
                            )
                            Spacer(Modifier.width(6.dp))
                            Text("likh raha hai…", fontSize = 11.sp, color = SkydiveMuted)
                        } else if (latency > 0 && reply.isNotBlank()) {
                            Text(
                                "${latency} ms",
                                fontSize = 11.sp,
                                fontWeight = FontWeight.Bold,
                                color = SkydiveTeal
                            )
                        }
                    }
                    Spacer(Modifier.height(10.dp))
                    Text(
                        reply.ifBlank {
                            "Yahan jawab text me dikhega — main bolunga nahi. Try karo: \"Hey $name, tumhara naam kya hai?\" Naam/time jaise sawal milliseconds me jawab paate hain ⚡"
                        },
                        fontSize = 15.sp,
                        lineHeight = 22.sp,
                        color = if (reply.isBlank()) SkydiveFaint else Color(0xFFF8FAFC)
                    )
                }
            }
        }

        // ---- Heard line ----
        if (heard.isNotBlank()) {
            item {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(14.dp))
                        .background(SkydiveSurface.copy(alpha = 0.55f))
                        .padding(horizontal = 14.dp, vertical = 10.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Icon(
                        painter = painterResource(R.drawable.ic_mic),
                        contentDescription = null,
                        tint = SkydiveMuted,
                        modifier = Modifier.size(15.dp)
                    )
                    Spacer(Modifier.width(8.dp))
                    Text(
                        "\"$heard\"",
                        fontSize = 13.sp,
                        color = SkydiveMuted,
                        modifier = Modifier.weight(1f)
                    )
                }
            }
        }

        // ---- Controls ----
        item {
            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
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
                    colors = ButtonDefaults.buttonColors(
                        containerColor = SkydiveIndigo,
                        contentColor = Color.White
                    ),
                    shape = RoundedCornerShape(18.dp),
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(56.dp)
                ) {
                    Icon(
                        painter = painterResource(
                            if (running) R.drawable.ic_stop else R.drawable.ic_mic
                        ),
                        contentDescription = null,
                        tint = Color.White,
                        modifier = Modifier.size(20.dp)
                    )
                    Spacer(Modifier.width(10.dp))
                    Text(
                        if (running) "Sunna band karo" else "Sunna shuru karo",
                        fontSize = 16.sp,
                        fontWeight = FontWeight.Bold
                    )
                }
                OutlinedButton(
                    onClick = { AssistantService.pushToTalk(context) },
                    enabled = running,
                    shape = RoundedCornerShape(16.dp),
                    border = BorderStroke(1.dp, SkydiveIndigo.copy(alpha = 0.55f)),
                    colors = ButtonDefaults.outlinedButtonColors(
                        contentColor = SkydiveIndigoLight
                    ),
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(48.dp)
                ) {
                    Icon(
                        painter = painterResource(R.drawable.ic_mic),
                        contentDescription = null,
                        tint = SkydiveIndigoLight,
                        modifier = Modifier.size(18.dp)
                    )
                    Spacer(Modifier.width(8.dp))
                    Text("Push-to-talk — bina naam bole bolo", fontSize = 14.sp, fontWeight = FontWeight.Medium)
                }
                if (running) {
                    Text(
                        "Background me bhi sunega — kisi bhi app ke upar floating bubble aayega; wahan tap karke jawab padh sakte ho.",
                        fontSize = 12.sp,
                        color = SkydiveMuted
                    )
                }
            }
        }

        // ---- Overlay permission banner ----
        if (!overlayGranted) {
            item {
                Card(
                    shape = cardShape,
                    colors = CardDefaults.cardColors(containerColor = Color(0xFF221C0F)),
                    border = BorderStroke(1.dp, SkydiveAmber.copy(alpha = 0.45f)),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Column(Modifier.padding(16.dp)) {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Icon(
                                painter = painterResource(R.drawable.ic_bolt),
                                contentDescription = null,
                                tint = SkydiveAmber,
                                modifier = Modifier.size(18.dp)
                            )
                            Spacer(Modifier.width(8.dp))
                            Text(
                                "Screen par likhne ki permission baaki hai",
                                fontSize = 14.sp,
                                fontWeight = FontWeight.Bold,
                                color = SkydiveAmber
                            )
                        }
                        Spacer(Modifier.height(6.dp))
                        Text(
                            "Iske bina jawab sirf is app ke andar dikhega. \"Grant\" dabao → Settings me Skydive ke saamne toggle ON karo → wapas aao. Bubble apne aap shuru ho jayega.",
                            fontSize = 12.5.sp,
                            lineHeight = 17.sp,
                            color = Color(0xFFD6CDBB)
                        )
                        Spacer(Modifier.height(10.dp))
                        Button(
                            onClick = { openOverlaySettings(context) },
                            colors = ButtonDefaults.buttonColors(
                                containerColor = SkydiveAmber,
                                contentColor = Color(0xFF1C1503)
                            ),
                            shape = RoundedCornerShape(12.dp)
                        ) {
                            Text("Grant permission", fontSize = 13.sp, fontWeight = FontWeight.Bold)
                        }
                    }
                }
            }
        }

        // ---- Composer ----
        item {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(10.dp),
                verticalAlignment = Alignment.CenterVertically
            ) {
                OutlinedTextField(
                    value = typedCommand,
                    onValueChange = { typedCommand = it },
                    modifier = Modifier.weight(1f),
                    placeholder = { Text("Type karke command bhejo…", color = SkydiveFaint) },
                    singleLine = true,
                    shape = RoundedCornerShape(16.dp),
                    keyboardOptions = KeyboardOptions(imeAction = ImeAction.Send),
                    keyboardActions = KeyboardActions(
                        onSend = {
                            sendCommand(typedCommand)
                            typedCommand = ""
                        }
                    )
                )
                IconButton(
                    onClick = {
                        sendCommand(typedCommand)
                        typedCommand = ""
                    },
                    modifier = Modifier
                        .size(50.dp)
                        .clip(CircleShape)
                        .background(SkydiveIndigo)
                ) {
                    Icon(
                        painter = painterResource(R.drawable.ic_send),
                        contentDescription = "Bhejo",
                        tint = Color.White,
                        modifier = Modifier.size(21.dp)
                    )
                }
            }
        }

        // ---- Quick examples ----
        item {
            Row(
                modifier = Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.Bottom
            ) {
                Text("Try karke dekho", fontSize = 15.sp, fontWeight = FontWeight.Bold)
                Spacer(Modifier.weight(1f))
                Text("tap = turant bhejo", fontSize = 11.sp, color = SkydiveFaint)
            }
            Spacer(Modifier.height(8.dp))
            LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                items(CommandRouter.teachExamples()) { example ->
                    AssistChip(
                        onClick = { sendCommand(example) },
                        label = { Text(example, fontSize = 12.sp) },
                        shape = RoundedCornerShape(50.dp)
                    )
                }
            }
        }

        if (!SpeechEngine.isAvailable(context)) {
            item {
                Card(
                    shape = cardShape,
                    colors = CardDefaults.cardColors(containerColor = Color(0xFF221C0F)),
                    border = BorderStroke(1.dp, SkydiveAmber.copy(alpha = 0.4f)),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Text(
                        "⚠️ Is phone me Google speech recognition available nahi lagta. Google app update/install karo, ya upar type karke command bhejo — typed commands poori tarah chalte hain.",
                        modifier = Modifier.padding(14.dp),
                        fontSize = 13.sp,
                        lineHeight = 18.sp,
                        color = Color(0xFFE7DFCE)
                    )
                }
            }
        }

        item {
            PermissionsCard(refreshTick)
        }

        if (history.isNotEmpty()) {
            item {
                Row(verticalAlignment = Alignment.Bottom) {
                    Text("Baatchit", fontSize = 16.sp, fontWeight = FontWeight.Bold)
                    Spacer(Modifier.weight(1f))
                    Text(
                        "${history.size} messages",
                        fontSize = 11.sp,
                        color = SkydiveFaint
                    )
                }
            }
            items(history.takeLast(14).reversed()) { entry ->
                Column(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalAlignment = if (entry.fromUser) Alignment.End else Alignment.Start
                ) {
                    Box(
                        modifier = Modifier
                            .widthIn(max = 300.dp)
                            .clip(
                                RoundedCornerShape(
                                    topStart = 18.dp,
                                    topEnd = 18.dp,
                                    bottomStart = if (entry.fromUser) 18.dp else 6.dp,
                                    bottomEnd = if (entry.fromUser) 6.dp else 18.dp
                                )
                            )
                            .background(if (entry.fromUser) SkydiveIndigo else SkydiveSurface2)
                            .padding(horizontal = 14.dp, vertical = 10.dp)
                    ) {
                        Text(
                            entry.text,
                            fontSize = 13.5.sp,
                            lineHeight = 18.sp,
                            color = Color.White
                        )
                    }
                    Text(
                        if (entry.fromUser) "Tum" else "$name • text",
                        fontSize = 10.sp,
                        color = SkydiveFaint,
                        modifier = Modifier.padding(top = 3.dp)
                    )
                }
            }
        }

        item { Spacer(Modifier.height(20.dp)) }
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

    val grantedCount = listOf(
        micGranted, overlayGranted, a11yGranted, notifGranted,
        trioGranted, writeGranted, dndGranted, batteryOk
    ).count { it }

    val micLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.RequestPermission()
    ) { }
    val trioLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.RequestMultiplePermissions()
    ) { }

    Card(
        shape = cardShape,
        colors = CardDefaults.cardColors(containerColor = SkydiveSurface),
        border = cardBorder,
        modifier = Modifier.fillMaxWidth()
    ) {
        Column(Modifier.padding(18.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Box(
                    modifier = Modifier
                        .size(36.dp)
                        .clip(RoundedCornerShape(11.dp))
                        .background(SkydiveTeal.copy(alpha = 0.16f)),
                    contentAlignment = Alignment.Center
                ) {
                    Icon(
                        painter = painterResource(R.drawable.ic_shield),
                        contentDescription = null,
                        tint = SkydiveTeal,
                        modifier = Modifier.size(19.dp)
                    )
                }
                Spacer(Modifier.width(11.dp))
                Column(Modifier.weight(1f)) {
                    Text("Permissions", fontSize = 15.sp, fontWeight = FontWeight.Bold)
                    Text(
                        "Ek baar ON karo — phir hands-free chalega",
                        fontSize = 11.5.sp,
                        color = SkydiveMuted
                    )
                }
                Box(
                    modifier = Modifier
                        .clip(RoundedCornerShape(50.dp))
                        .background(SkydiveSurface2)
                        .padding(horizontal = 10.dp, vertical = 5.dp)
                ) {
                    Text(
                        "$grantedCount/8 ON",
                        fontSize = 11.sp,
                        fontWeight = FontWeight.Bold,
                        color = if (grantedCount == 8) SkydiveSuccess else SkydiveMuted
                    )
                }
            }
            Spacer(Modifier.height(10.dp))

            PermissionRow(
                title = "Microphone",
                hint = "Tumhari awaaz sunne ke liye",
                granted = micGranted,
                actionLabel = "Allow"
            ) { micLauncher.launch(Manifest.permission.RECORD_AUDIO) }

            PermissionRow(
                title = "Screen par likhna (floating bubble)",
                hint = "Jawab har app ke upar dikhega. Grant → Settings me toggle ON → wapas aao",
                granted = overlayGranted,
                actionLabel = "Grant"
            ) { openOverlaySettings(context) }

            PermissionRow(
                title = "Accessibility",
                hint = "Home / Back / tap / screenshot ke liye",
                granted = a11yGranted,
                actionLabel = "ON karo"
            ) { openAccessibilitySettings(context) }

            PermissionRow(
                title = "Notification access",
                hint = "\"Meri notifications padho\" ke liye",
                granted = notifGranted,
                actionLabel = "Allow"
            ) { openNotificationListenerSettings(context) }

            PermissionRow(
                title = "Contacts / Call / SMS",
                hint = "Naam bolke call, SMS aur WhatsApp karne ke liye",
                granted = trioGranted,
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
                hint = "\"Brightness 40% karo\" bolne ke liye",
                granted = writeGranted,
                actionLabel = "Allow"
            ) { openWriteSettings(context) }

            PermissionRow(
                title = "Do Not Disturb access",
                hint = "\"DND on karo\" bolne ke liye",
                granted = dndGranted,
                actionLabel = "Allow"
            ) { openDndSettings(context) }

            PermissionRow(
                title = "Battery optimization OFF",
                hint = "Recommended — warna phone service band kar sakta hai",
                granted = batteryOk,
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
            .padding(vertical = 6.dp),
        verticalAlignment = Alignment.CenterVertically
    ) {
        Box(
            modifier = Modifier
                .size(34.dp)
                .clip(CircleShape)
                .background(if (granted) Color(0xFF052E22) else SkydiveSurface2),
            contentAlignment = Alignment.Center
        ) {
            Icon(
                painter = painterResource(
                    if (granted) R.drawable.ic_check else R.drawable.ic_bolt
                ),
                contentDescription = null,
                tint = if (granted) SkydiveSuccess else SkydiveFaint,
                modifier = Modifier.size(17.dp)
            )
        }
        Spacer(Modifier.width(11.dp))
        Column(Modifier.weight(1f)) {
            Text(title, fontSize = 13.5.sp, fontWeight = FontWeight.Medium)
            if (hint.isNotBlank()) {
                Text(hint, fontSize = 11.sp, lineHeight = 14.sp, color = SkydiveMuted)
            }
        }
        Spacer(Modifier.width(8.dp))
        if (!granted) {
            OutlinedButton(
                onClick = onAction,
                shape = RoundedCornerShape(12.dp),
                border = BorderStroke(1.dp, SkydiveIndigo.copy(alpha = 0.55f)),
                colors = ButtonDefaults.outlinedButtonColors(contentColor = SkydiveIndigoLight),
                contentPadding = PaddingValues(horizontal = 12.dp, vertical = 6.dp)
            ) {
                Text(actionLabel, fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
            }
        } else {
            Text("ON", fontSize = 11.sp, fontWeight = FontWeight.Bold, color = SkydiveSuccess)
        }
    }
}

// --------------------------------------------------------------------------------------
// Settings
// --------------------------------------------------------------------------------------

@Composable
private fun SectionCard(
    iconRes: Int,
    title: String,
    subtitle: String?,
    content: @Composable () -> Unit
) {
    Card(
        shape = cardShape,
        colors = CardDefaults.cardColors(containerColor = SkydiveSurface),
        border = cardBorder,
        modifier = Modifier.fillMaxWidth()
    ) {
        Column(Modifier.padding(18.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Box(
                    modifier = Modifier
                        .size(36.dp)
                        .clip(RoundedCornerShape(11.dp))
                        .background(SkydiveIndigo.copy(alpha = 0.18f)),
                    contentAlignment = Alignment.Center
                ) {
                    Icon(
                        painter = painterResource(iconRes),
                        contentDescription = null,
                        tint = SkydiveIndigoLight,
                        modifier = Modifier.size(19.dp)
                    )
                }
                Spacer(Modifier.width(11.dp))
                Column {
                    Text(title, fontSize = 15.sp, fontWeight = FontWeight.Bold)
                    if (!subtitle.isNullOrBlank()) {
                        Text(subtitle, fontSize = 11.5.sp, color = SkydiveMuted)
                    }
                }
            }
            content()
        }
    }
}

@Composable
private fun SwitchRow(
    title: String,
    description: String,
    checked: Boolean,
    onCheckedChange: (Boolean) -> Unit
) {
    Row(
        modifier = Modifier.fillMaxWidth(),
        verticalAlignment = Alignment.CenterVertically
    ) {
        Column(Modifier.weight(1f)) {
            Text(title, fontSize = 14.sp, fontWeight = FontWeight.Medium)
            Text(description, fontSize = 11.5.sp, lineHeight = 15.sp, color = SkydiveMuted)
        }
        Spacer(Modifier.width(10.dp))
        Switch(checked = checked, onCheckedChange = onCheckedChange)
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun PriorityKeyBlock(
    badge: Int,
    badgeColor: Color,
    title: String,
    subtitle: String,
    keyValue: String,
    onKeyChange: (String) -> Unit,
    keyLabel: String,
    keyPlaceholder: String,
    onGetKey: () -> Unit,
    getKeyLabel: String,
    modelValue: String,
    onModelChange: (String) -> Unit,
    modelLabel: String,
    presets: List<String>,
    onTest: () -> Unit,
    testing: Boolean,
    testResult: String
) {
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(18.dp))
            .background(Color(0xFF0B1220))
            .border(1.dp, badgeColor.copy(alpha = 0.4f), RoundedCornerShape(18.dp))
            .padding(14.dp),
        verticalArrangement = Arrangement.spacedBy(9.dp)
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Box(
                modifier = Modifier
                    .size(30.dp)
                    .clip(CircleShape)
                    .background(badgeColor),
                contentAlignment = Alignment.Center
            ) {
                Text(
                    badge.toString(),
                    fontSize = 14.sp,
                    fontWeight = FontWeight.Bold,
                    color = Color.White
                )
            }
            Spacer(Modifier.width(10.dp))
            Column {
                Text(title, fontSize = 14.sp, fontWeight = FontWeight.Bold)
                Text(subtitle, fontSize = 11.sp, color = SkydiveMuted)
            }
        }

        OutlinedTextField(
            value = keyValue,
            onValueChange = onKeyChange,
            label = { Text(keyLabel) },
            placeholder = { Text(keyPlaceholder, color = SkydiveFaint) },
            singleLine = true,
            visualTransformation = PasswordVisualTransformation(),
            shape = RoundedCornerShape(14.dp),
            modifier = Modifier.fillMaxWidth()
        )

        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            OutlinedButton(
                onClick = onGetKey,
                shape = RoundedCornerShape(12.dp),
                border = BorderStroke(1.dp, badgeColor.copy(alpha = 0.6f)),
                colors = ButtonDefaults.outlinedButtonColors(contentColor = badgeColor),
                contentPadding = PaddingValues(horizontal = 12.dp, vertical = 8.dp)
            ) {
                Text(getKeyLabel, fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
            }
            OutlinedButton(
                onClick = onTest,
                enabled = !testing,
                shape = RoundedCornerShape(12.dp),
                contentPadding = PaddingValues(horizontal = 12.dp, vertical = 8.dp)
            ) {
                Text(
                    if (testing) "Test ho raha hai…" else "Test karo",
                    fontSize = 12.sp,
                    fontWeight = FontWeight.SemiBold
                )
            }
        }

        OutlinedTextField(
            value = modelValue,
            onValueChange = onModelChange,
            label = { Text(modelLabel) },
            singleLine = true,
            shape = RoundedCornerShape(14.dp),
            modifier = Modifier.fillMaxWidth()
        )

        Row(
            modifier = Modifier.horizontalScroll(rememberScrollState()),
            horizontalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            presets.forEach { preset ->
                FilterChip(
                    selected = modelValue == preset,
                    onClick = { onModelChange(preset) },
                    label = { Text(preset, fontSize = 11.sp) }
                )
            }
        }

        if (testResult.isNotBlank()) {
            Text(
                testResult,
                fontSize = 12.5.sp,
                lineHeight = 17.sp,
                color = when {
                    testResult.startsWith("✅") -> SkydiveSuccess
                    testResult.startsWith("❌") -> Color(0xFFFCA5A5)
                    else -> SkydiveMuted
                }
            )
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun SettingsScreen(onBack: () -> Unit) {
    val context = LocalContext.current
    val initial = remember { SettingsStore.load(context) }

    var assistantName by remember { mutableStateOf(initial.assistantName) }
    var openAiKey by remember { mutableStateOf(initial.effectiveOpenAiKey()) }
    var openAiModel by remember { mutableStateOf(initial.effectiveOpenAiModel()) }
    var geminiKey by remember { mutableStateOf(initial.effectiveGeminiKey()) }
    var geminiModel by remember { mutableStateOf(initial.effectiveGeminiModel()) }
    var languageTag by remember { mutableStateOf(initial.languageTag) }
    var wakeRequired by remember { mutableStateOf(initial.wakeWordRequired) }
    var followUpSeconds by remember { mutableIntStateOf(initial.followUpSeconds) }
    var overlayEnabled by remember { mutableStateOf(initial.overlayEnabled) }
    var autoStart by remember { mutableStateOf(initial.autoStartOnBoot) }
    var savedMsg by remember { mutableStateOf("") }
    var openAiTestResult by remember { mutableStateOf("") }
    var geminiTestResult by remember { mutableStateOf("") }
    var testingProvider by remember { mutableStateOf("") }
    val scope = rememberCoroutineScope()

    fun save(showMsg: Boolean = true) {
        val primaryIsOpenAi = openAiKey.isNotBlank()
        val toSave = AssistantSettings(
            assistantName = assistantName.trim().ifBlank { "Nova" },
            provider = if (primaryIsOpenAi) SettingsStore.PROVIDER_OPENAI
            else SettingsStore.PROVIDER_GEMINI,
            apiKey = if (primaryIsOpenAi) openAiKey.trim() else geminiKey.trim(),
            model = if (primaryIsOpenAi) openAiModel.trim().ifBlank { SettingsStore.OPENAI_DEFAULT_MODEL }
            else geminiModel.trim().ifBlank { SettingsStore.GEMINI_DEFAULT_MODEL },
            openAiApiKey = openAiKey.trim(),
            openAiModel = openAiModel.trim().ifBlank { SettingsStore.OPENAI_DEFAULT_MODEL },
            geminiApiKey = geminiKey.trim(),
            geminiModel = geminiModel.trim().ifBlank { SettingsStore.GEMINI_DEFAULT_MODEL },
            languageTag = languageTag,
            wakeWordRequired = wakeRequired,
            followUpSeconds = followUpSeconds,
            overlayEnabled = overlayEnabled,
            autoStartOnBoot = autoStart,
            defaultCountryCode = initial.defaultCountryCode
        )
        SettingsStore.save(context, toSave)
        AssistantService.notifySettingsChanged(context)
        if (showMsg) savedMsg = "✅ Save ho gaya — dono keys permanently phone me save hain. Agar service chal rahi hai to nayi settings turant lagu ho gayi."
    }

    fun runTest(provider: String, setResult: (String) -> Unit) {
        save(showMsg = false)
        testingProvider = provider
        setResult("Test ho raha hai…")
        val snapshot = SettingsStore.load(context)
        AiClient(snapshot).testProvider(provider, object : AiClient.StreamCallback {
            override fun onToken(token: String) = Unit
            override fun onComplete(fullText: String) {
                scope.launch {
                    withContext(Dispatchers.Main) {
                        testingProvider = ""
                        setResult("✅ Connection ban gaya! Jawab: \"${fullText.trim().take(60)}\"")
                    }
                }
            }
            override fun onError(message: String) {
                scope.launch {
                    withContext(Dispatchers.Main) {
                        testingProvider = ""
                        setResult("❌ $message")
                    }
                }
            }
        })
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(SkydiveBg)
            .verticalScroll(rememberScrollState())
            .padding(horizontal = 18.dp, vertical = 16.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp)
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            IconButton(
                onClick = onBack,
                modifier = Modifier
                    .size(44.dp)
                    .clip(CircleShape)
                    .background(SkydiveSurface)
                    .border(1.dp, SkydiveBorder, CircleShape)
            ) {
                Icon(
                    painter = painterResource(R.drawable.ic_arrow_back),
                    contentDescription = "Wapas",
                    tint = Color(0xFFE2E8F0),
                    modifier = Modifier.size(21.dp)
                )
            }
            Spacer(Modifier.width(12.dp))
            Column {
                Text("Settings", fontSize = 21.sp, fontWeight = FontWeight.Bold)
                Text(
                    "Assistant, AI keys aur screen",
                    fontSize = 12.sp,
                    color = SkydiveMuted
                )
            }
        }

        // --- Assistant identity ---
        SectionCard(
            iconRes = R.drawable.ic_mic,
            title = "Apna assistant",
            subtitle = "Naam hi wake word hai"
        ) {
            OutlinedTextField(
                value = assistantName,
                onValueChange = { assistantName = it },
                label = { Text("Assistant ka naam (wake word)") },
                singleLine = true,
                shape = RoundedCornerShape(14.dp),
                modifier = Modifier.fillMaxWidth()
            )
            Text(
                "Bolo: \"Hey ${assistantName.trim().ifBlank { "Nova" }}, …\" — naam badalte hi wake word badal jayega. " +
                    "Naam puchoge to turant (milliseconds me) jawab milega ⚡",
                fontSize = 12.sp,
                lineHeight = 16.sp,
                color = SkydiveMuted
            )
            HorizontalDivider(color = Color(0x14FFFFFF))
            SwitchRow(
                title = "Wake word zaroori hai",
                description = "OFF = sab awaaz par react karega (TV se bhi 😅). ON = sirf \"" +
                    "${assistantName.trim().ifBlank { "Nova" }}\" bolne par.",
                checked = wakeRequired,
                onCheckedChange = { wakeRequired = it }
            )
            Text("Jawab ke baad bina naam bole follow-up:", fontSize = 13.sp, fontWeight = FontWeight.Medium)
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

        // --- AI brain: dual keys with priority fallback ---
        SectionCard(
            iconRes = R.drawable.ic_bolt,
            title = "AI dimaag — auto-fallback",
            subtitle = "Pehle ChatGPT/OpenAI, fail par Gemini apne aap"
        ) {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(14.dp))
                    .background(SkydiveIndigo.copy(alpha = 0.12f))
                    .padding(horizontal = 12.dp, vertical = 10.dp),
                verticalAlignment = Alignment.CenterVertically
            ) {
                Icon(
                    painter = painterResource(R.drawable.ic_bolt),
                    contentDescription = null,
                    tint = SkydiveIndigoLight,
                    modifier = Modifier.size(17.dp)
                )
                Spacer(Modifier.width(8.dp))
                Text(
                    "Har sawal pehle Priority‑1 (OpenAI) ko jayega. Agar wo fail ho — network, quota, key error — to Priority‑2 (Gemini) apne aap try hoga. Aapko kuch nahi karna.",
                    fontSize = 12.sp,
                    lineHeight = 16.sp,
                    color = Color(0xFFC7D2FE)
                )
            }

            PriorityKeyBlock(
                badge = 1,
                badgeColor = SkydiveIndigo,
                title = "ChatGPT / OpenAI",
                subtitle = "Priority 1 — hamesha pehle try hoga",
                keyValue = openAiKey,
                onKeyChange = { openAiKey = it },
                keyLabel = "OpenAI API key",
                keyPlaceholder = "sk-…",
                onGetKey = {
                    context.startActivity(
                        Intent(
                            Intent.ACTION_VIEW,
                            Uri.parse("https://platform.openai.com/api-keys")
                        ).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                    )
                },
                getKeyLabel = "OpenAI key lo ↗",
                modelValue = openAiModel,
                onModelChange = { openAiModel = it },
                modelLabel = "OpenAI model",
                presets = listOf("gpt-4o-mini", "gpt-4.1-mini", "gpt-4o"),
                onTest = { runTest(SettingsStore.PROVIDER_OPENAI) { openAiTestResult = it } },
                testing = testingProvider == SettingsStore.PROVIDER_OPENAI,
                testResult = openAiTestResult
            )

            PriorityKeyBlock(
                badge = 2,
                badgeColor = SkydiveTeal,
                title = "Google Gemini (AI Studio)",
                subtitle = "Priority 2 — OpenAI fail par auto-fallback",
                keyValue = geminiKey,
                onKeyChange = { geminiKey = it },
                keyLabel = "Gemini API key",
                keyPlaceholder = "AIza…",
                onGetKey = {
                    context.startActivity(
                        Intent(
                            Intent.ACTION_VIEW,
                            Uri.parse("https://aistudio.google.com/apikey")
                        ).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                    )
                },
                getKeyLabel = "Free Gemini key lo ↗",
                modelValue = geminiModel,
                onModelChange = { geminiModel = it },
                modelLabel = "Gemini model",
                presets = listOf("gemini-2.5-flash-lite", "gemini-2.5-flash", "gemini-2.0-flash"),
                onTest = { runTest(SettingsStore.PROVIDER_GEMINI) { geminiTestResult = it } },
                testing = testingProvider == SettingsStore.PROVIDER_GEMINI,
                testResult = geminiTestResult
            )

            Row(verticalAlignment = Alignment.Top) {
                Icon(
                    painter = painterResource(R.drawable.ic_shield),
                    contentDescription = null,
                    tint = SkydiveTeal,
                    modifier = Modifier.size(16.dp)
                )
                Spacer(Modifier.width(8.dp))
                Text(
                    "Dono keys permanently is phone me save hoti hain (sirf app ke andar). " +
                        "Inhe chat, WhatsApp ya GitHub par kabhi share mat karo — sirf yahan paste karo.",
                    fontSize = 11.5.sp,
                    lineHeight = 16.sp,
                    color = SkydiveMuted,
                    modifier = Modifier.weight(1f)
                )
            }

            HorizontalDivider(color = Color(0x14FFFFFF))
            Text("Sunne ki bhasha", fontSize = 13.sp, fontWeight = FontWeight.Medium)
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
        }

        // --- Screen / startup ---
        SectionCard(
            iconRes = R.drawable.ic_wave,
            title = "Screen aur shuruaat",
            subtitle = "Floating jawab aur auto-start"
        ) {
            SwitchRow(
                title = "Floating bubble + panel",
                description = "Kisi bhi app ke upar chhota bubble; tap karne par jawab panel khulta hai. (Iske liye Home screen par \"Screen par likhna\" permission ON karo.)",
                checked = overlayEnabled,
                onCheckedChange = { overlayEnabled = it }
            )
            HorizontalDivider(color = Color(0x14FFFFFF))
            SwitchRow(
                title = "Phone on hone par auto-start",
                description = "Reboot ke baad khud sunna shuru kar dega (microphone permission pehle se honi chahiye).",
                checked = autoStart,
                onCheckedChange = { autoStart = it }
            )
        }

        Button(
            onClick = { save() },
            colors = ButtonDefaults.buttonColors(
                containerColor = SkydiveIndigo,
                contentColor = Color.White
            ),
            shape = RoundedCornerShape(18.dp),
            modifier = Modifier
                .fillMaxWidth()
                .height(54.dp)
        ) {
            Icon(
                painter = painterResource(R.drawable.ic_check),
                contentDescription = null,
                tint = Color.White,
                modifier = Modifier.size(20.dp)
            )
            Spacer(Modifier.width(8.dp))
            Text("Save karo", fontSize = 16.sp, fontWeight = FontWeight.Bold)
        }
        if (savedMsg.isNotBlank()) {
            Text(savedMsg, fontSize = 13.sp, lineHeight = 18.sp, color = SkydiveSuccess)
        }
        Text(
            "Yaad rakho: Skydive bolta nahi hai — saare jawab screen par text me likhega. " +
                "Local commands (app kholo, torch, call…) bina internet turant hote hain; " +
                "AI wale sawalon ke liye internet + upar wali keys chahiye.",
            fontSize = 12.sp,
            lineHeight = 17.sp,
            color = SkydiveMuted
        )
        Spacer(Modifier.height(16.dp))
    }
}

// --------------------------------------------------------------------------------------
// Permission helpers
// --------------------------------------------------------------------------------------

private fun hasPermission(context: Context, permission: String): Boolean =
    ContextCompat.checkSelfPermission(context, permission) == PackageManager.PERMISSION_GRANTED

/**
 * "Display over other apps" check — the official API.
 * This is the permission that lets Skydive write its text replies on screen
 * over any app (floating bubble + panel).
 */
private fun isOverlayGranted(context: Context): Boolean =
    try {
        Settings.canDrawOverlays(context)
    } catch (_: Exception) {
        false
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

/**
 * Opens the "Display over other apps" screen for Skydive.
 * Some OEMs (Xiaomi/Oppo/Vivo/Realme…) don't honour the package-specific
 * intent, so fall back gracefully: generic overlay screen → app details.
 */
private fun openOverlaySettings(context: Context) {
    val packageUri = Uri.parse("package:${context.packageName}")
    val attempts = listOf(
        Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, packageUri),
        Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION),
        Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, packageUri)
    )
    for (intent in attempts) {
        try {
            context.startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
            return
        } catch (_: Exception) {
        }
    }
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
