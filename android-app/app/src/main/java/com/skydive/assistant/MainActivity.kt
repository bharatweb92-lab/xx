package com.skydive.assistant

import com.skydive.assistant.brain.CommandSession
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
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.Text
import androidx.compose.material3.lightColorScheme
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
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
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
import kotlin.math.abs
import kotlin.math.sin

// --------------------------------------------------------------------------------------
// NOVA design tokens — warm cream / ink / rust (matches supplied mockups)
// --------------------------------------------------------------------------------------

private val Cream = Color(0xFFFAF6F2)
private val CardWhite = Color(0xFFFFFFFF)
private val Ink = Color(0xFF17130E)
private val MutedWarm = Color(0xFF625B58)
private val FaintWarm = Color(0xFFA99E92)
private val RustAccent = Color(0xFFD65D32)
private val RustDark = Color(0xFFC2410C)
private val Peach = Color(0xFFFCE9DC)
private val BorderWarm = Color(0xFFEDE3D8)
private val BorderWarmStrong = Color(0xFFDDD0BF)
private val SegmentEmpty = Color(0xFFE9E0D4)
private val GreenDark = Color(0xFF15803D)
private val GreenDot = Color(0xFF16A34A)

private val cardShape = RoundedCornerShape(24.dp)
private val Serif = FontFamily.Serif

/**
 * Skydive / NOVA home, permissions and settings.
 *
 * Design rule from the owner: NOVA NEVER speaks. It listens, and writes its
 * replies as text — here on this screen and in the floating overlay over
 * any app.
 */
class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        // Auto-listen: if the owner left listening enabled, start the
        // foreground service right away whenever the app is opened — from
        // then on "Hey Avi" works even with this screen closed.
        try {
            val settings = SettingsStore.load(this)
            val micGranted = ContextCompat.checkSelfPermission(
                this, Manifest.permission.RECORD_AUDIO
            ) == PackageManager.PERMISSION_GRANTED
            if (settings.autoListenOnOpen && micGranted && AssistantService.instance == null) {
                AssistantService.start(this)
            }
        } catch (_: Exception) {
        }
        setContent {
            MaterialTheme(
                colorScheme = lightColorScheme(
                    primary = RustAccent,
                    onPrimary = Color.White,
                    secondary = RustDark,
                    background = Cream,
                    surface = CardWhite,
                    surfaceVariant = Peach,
                    onBackground = Ink,
                    onSurface = Ink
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
    androidx.activity.compose.BackHandler(enabled = screen == "permissions") { screen = "home" }
    val homeState = androidx.compose.runtime.saveable.rememberSaveableStateHolder()
    when (screen) {
        "settings" -> SettingsScreen(onBack = { screen = "home" })
        "permissions" -> PermissionsScreen(
            onBack = { screen = "home" },
            refreshTick = refreshKey
        )
        else -> homeState.SaveableStateProvider("home") { HomeScreen(
            onOpenSettings = { screen = "settings" },
            onOpenPermissions = { screen = "permissions" },
            refreshTick = refreshKey
        ) }
    }
}

// --------------------------------------------------------------------------------------
// Shared chrome: top bar, waveform logo, composer
// --------------------------------------------------------------------------------------

/**
 * Minimal top bar from the mockups: icon left, spaced brand name centre,
 * waveform (or action icon) right. No background colour — sits on Cream.
 */
@Composable
private fun AviTopBar(
    brandText: String,
    leftIcon: Int,
    onLeft: () -> Unit,
    rightIcon: Int?,
    onRight: () -> Unit,
    leftBadge: Boolean = false
) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .background(Cream)
            .padding(horizontal = 14.dp, vertical = 6.dp),
        verticalAlignment = Alignment.CenterVertically
    ) {
        Box(modifier = Modifier.size(44.dp), contentAlignment = Alignment.Center) {
            IconButton(onClick = onLeft, modifier = Modifier.size(44.dp)) {
                Icon(
                    painter = painterResource(leftIcon),
                    contentDescription = null,
                    tint = Ink,
                    modifier = Modifier.size(25.dp)
                )
            }
            if (leftBadge) {
                Box(
                    Modifier
                        .align(Alignment.TopEnd)
                        .padding(top = 7.dp, end = 7.dp)
                        .size(9.dp)
                        .clip(CircleShape)
                        .background(RustAccent)
                        .border(1.5.dp, Cream, CircleShape)
                )
            }
        }
        Spacer(Modifier.weight(1f))
        Text(
            brandText.uppercase().toCharArray().joinToString(" ") { it.toString() },
            fontSize = 17.sp,
            fontWeight = FontWeight.ExtraBold,
            color = Ink,
            letterSpacing = 1.sp
        )
        Spacer(Modifier.weight(1f))
        Box(modifier = Modifier.size(44.dp), contentAlignment = Alignment.Center) {
            if (rightIcon != null) {
                IconButton(onClick = onRight, modifier = Modifier.size(44.dp)) {
                    Icon(
                        painter = painterResource(rightIcon),
                        contentDescription = null,
                        tint = Ink,
                        modifier = Modifier.size(25.dp)
                    )
                }
            } else {
                Icon(
                    painter = painterResource(R.drawable.ic_wave),
                    contentDescription = null,
                    tint = RustAccent,
                    modifier = Modifier.size(34.dp)
                )
            }
        }
    }
}

/** Animated orange waveform (mockup logo). Bars dance while listening. */
@Composable
private fun WaveformLogo(listening: Boolean, modifier: Modifier = Modifier) {
    val volume = if (listening) collectFlow(AssistantBus.level) else 0f
    val transition = rememberInfiniteTransition(label = "wave")
    val progress by transition.animateFloat(
        initialValue = 0f,
        targetValue = 1f,
        animationSpec = infiniteRepeatable(
            animation = tween(durationMillis = 900),
            repeatMode = RepeatMode.Reverse
        ),
        label = "waveProgress"
    )
    Canvas(modifier = modifier.size(width = 96.dp, height = 46.dp)) {
        val bars = 7
        val gap = size.width * 0.045f
        val barW = (size.width - gap * (bars - 1)) / bars
        val base = listOf(0.34f, 0.58f, 0.82f, 1f, 0.78f, 0.55f, 0.34f)
        for (i in 0 until bars) {
            val scale = if (listening) {
                val s = sin(progress * 6.28318f + i * 0.9f)
                (0.50f + 0.28f * abs(s) + 0.40f * volume).coerceAtMost(1.08f)
            } else {
                1f
            }
            val h = (size.height * base[i] * scale).coerceAtMost(size.height)
            drawRoundRect(
                color = RustAccent,
                topLeft = Offset(x = i * (barW + gap), y = (size.height - h) / 2f),
                size = Size(barW, h),
                cornerRadius = CornerRadius(barW / 2f, barW / 2f)
            )
        }
    }
}

/** Bottom pill composer from the mockup: [+] | Ask NOVA [mic / send]. */
@Composable
private fun ComposerBar(
    assistantName: String,
    value: String,
    onValueChange: (String) -> Unit,
    onPlus: () -> Unit,
    onMic: () -> Unit,
    onSend: () -> Unit,
    focusRequester: FocusRequester
) {
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .background(Cream)
            .navigationBarsPadding()
            .padding(horizontal = 16.dp, vertical = 10.dp)
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .clip(RoundedCornerShape(32.dp))
                .background(CardWhite)
                .border(1.dp, BorderWarm, RoundedCornerShape(32.dp))
                .padding(horizontal = 6.dp, vertical = 5.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            IconButton(onClick = onPlus, modifier = Modifier.size(40.dp)) {
                Icon(
                    painter = painterResource(R.drawable.ic_plus),
                    contentDescription = "Browse commands",
                    tint = Ink,
                    modifier = Modifier.size(22.dp)
                )
            }
            Box(
                Modifier
                    .width(1.dp)
                    .height(26.dp)
                    .background(BorderWarm)
            )
            BasicTextField(
                value = value,
                onValueChange = onValueChange,
                modifier = Modifier
                    .weight(1f)
                    .padding(horizontal = 12.dp)
                    .focusRequester(focusRequester),
                textStyle = TextStyle(color = Ink, fontSize = 15.sp),
                singleLine = true,
                keyboardOptions = KeyboardOptions(imeAction = ImeAction.Send),
                keyboardActions = KeyboardActions(onSend = { onSend() }),
                decorationBox = { inner ->
                    Box {
                        if (value.isEmpty()) {
                            Text("Ask $assistantName", color = MutedWarm, fontSize = 15.sp)
                        }
                        inner()
                    }
                }
            )
            if (value.isNotBlank()) {
                IconButton(
                    onClick = onSend,
                    modifier = Modifier
                        .size(42.dp)
                        .clip(CircleShape)
                        .background(Ink)
                ) {
                    Icon(
                        painter = painterResource(R.drawable.ic_arrow_up),
                        contentDescription = "Send",
                        tint = Color.White,
                        modifier = Modifier.size(20.dp)
                    )
                }
            } else {
                IconButton(onClick = onMic, modifier = Modifier.size(42.dp)) {
                    Icon(
                        painter = painterResource(R.drawable.ic_mic_outline),
                        contentDescription = "Push to talk",
                        tint = RustAccent,
                        modifier = Modifier.size(24.dp)
                    )
                }
            }
        }
    }
}

// --------------------------------------------------------------------------------------
// Home
// --------------------------------------------------------------------------------------

/** Persist only catalog entries. Recent personal commands stay in AssistantBus. */
@Composable
private fun CommandPicker(
    catalog: List<Triple<Int, String, String>>,
    recent: List<String>,
    onPick: (String) -> Unit,
    onClose: () -> Unit
) {
    val context = LocalContext.current
    val prefs = remember(context) {
        context.getSharedPreferences("avi_shortcuts", Context.MODE_PRIVATE)
    }
    var pins by remember { mutableStateOf(prefs.getStringSet("pins", emptySet()).orEmpty().toSet()) }
    var query by remember { mutableStateOf("") }
    val term = query.trim()
    val shortcuts = catalog.filter { (_, title, command) ->
        title.contains(term, true) || command.contains(term, true)
    }.sortedByDescending { it.third in pins }
    val matches = recent.filter { text ->
        text.contains(term, true) && catalog.none { it.third.equals(text, true) }
    }
    androidx.compose.ui.window.Dialog(onDismissRequest = onClose) {
        Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(24.dp))
            .background(Cream).padding(16.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text("Commands", fontSize = 24.sp, fontWeight = FontWeight.Bold,
                    color = Ink, modifier = Modifier.weight(1f))
                androidx.compose.material3.TextButton(onClick = onClose) {
                    Text("Close", color = Ink)
                }
            }
            androidx.compose.material3.OutlinedTextField(
                value = query, onValueChange = { query = it },
                label = { Text("Search commands") }, singleLine = true,
                shape = RoundedCornerShape(16.dp), modifier = Modifier.fillMaxWidth()
            )
            Text("Select to edit before sending.", color = MutedWarm, fontSize = 13.sp,
                modifier = Modifier.padding(vertical = 10.dp))
            LazyColumn(Modifier.fillMaxWidth().weight(1f, fill = false)
                .clip(RoundedCornerShape(16.dp)).background(CardWhite)) {
                items(shortcuts) { shortcut ->
                    val (_, label, command) = shortcut
                    val pinned = command in pins
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Text(label, color = Ink, fontSize = 15.sp,
                            modifier = Modifier.weight(1f).clickable { onPick(command) }
                                .padding(horizontal = 12.dp, vertical = 16.dp))
                        androidx.compose.material3.TextButton(onClick = {
                            pins = if (pinned) pins - command else pins + command
                            prefs.edit().putStringSet("pins", pins).apply()
                        }) {
                            Text(if (pinned) "Unpin" else "Pin", color = Color(0xFF983D18))
                        }
                    }
                    HorizontalDivider(color = BorderWarm)
                }
                if (matches.isNotEmpty()) {
                    item {
                        Text("Recent", fontWeight = FontWeight.Bold, color = MutedWarm,
                            modifier = Modifier.padding(12.dp))
                    }
                    items(matches) { text ->
                        Text(text, color = Ink, fontSize = 15.sp, maxLines = 3,
                            overflow = androidx.compose.ui.text.style.TextOverflow.Ellipsis,
                            modifier = Modifier.fillMaxWidth().clickable { onPick(text) }
                                .padding(horizontal = 12.dp, vertical = 16.dp))
                        HorizontalDivider(color = BorderWarm)
                    }
                } else if (shortcuts.isEmpty()) {
                    item { Text("No matches. Try a shorter search.", color = Ink,
                        modifier = Modifier.padding(16.dp)) }
                }
            }
        }
    }
}

@Composable
private fun HomeScreen(
    onOpenSettings: () -> Unit,
    onOpenPermissions: () -> Unit,
    refreshTick: Int
) {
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

    var showCommands by remember { mutableStateOf(false) }
    var typedCommand by androidx.compose.runtime.saveable.rememberSaveable { mutableStateOf("") }
    var pushRequested by remember { mutableStateOf(false) }
    val proposed = collectFlow(CommandSession.proposal)
    val timings = collectFlow(CommandSession.timings)
    var showTimings by remember { mutableStateOf(false) }
    var confirmClear by remember { mutableStateOf(false) }
    val focusRequester = remember { FocusRequester() }

    val micGranted = hasPermission(context, Manifest.permission.RECORD_AUDIO)
    val overlayGranted = isOverlayGranted(context)
    val allPermissions = permissionStates(context)
    val permissionsComplete = allPermissions.all { it }

    val micLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.RequestPermission()
    ) { granted ->
        if (granted) {
            if (pushRequested) AssistantService.pushToTalk(context) else AssistantService.start(context)
        } else {
            android.widget.Toast.makeText(context, "Microphone denied. You can still type.",
                android.widget.Toast.LENGTH_SHORT).show()
        }
        pushRequested = false
    }

    fun startPush() {
        if (hasPermission(context, Manifest.permission.RECORD_AUDIO)) AssistantService.pushToTalk(context)
        else {
            pushRequested = true
            micLauncher.launch(Manifest.permission.RECORD_AUDIO)
        }
    }

    fun sendCommand(text: String) {
        val svc = AssistantService.instance
        if (svc != null && running) svc.processTypedCommand(text)
        else CommandSession.run(context, text)
    }

    if (confirmClear) androidx.compose.material3.AlertDialog(
        onDismissRequest = { confirmClear = false },
        title = { Text("Clear this session?") },
        text = { Text("Remove the conversation, AI context and timings from this phone. Notes and pinned commands stay.") },
        confirmButton = { androidx.compose.material3.TextButton(onClick = {
            CommandSession.clear()
            confirmClear = false
        }) { Text("Clear") } },
        dismissButton = { androidx.compose.material3.TextButton(onClick = { confirmClear = false }) { Text("Cancel") } }
    )

    // Coming back from the overlay-permission Settings screen: if the user
    // just granted "display over apps", start the bubble immediately.
    LaunchedEffect(refreshTick) {
        if (running) AssistantService.instance?.retryOverlay()
    }

    val listening = running && (status == AssistantBus.Status.LISTENING ||
        status == AssistantBus.Status.HEARD)

    val statusText = when {
        streaming -> "Writing reply…"
        !running -> "Listening is off"
        status == AssistantBus.Status.LISTENING -> "Listening… say \"Hey $name\""
        status == AssistantBus.Status.HEARD -> "Listening…"
        status == AssistantBus.Status.THINKING -> "Thinking…"
        status == AssistantBus.Status.REPLYING -> "Writing reply…"
        status == AssistantBus.Status.ERROR -> "There's a problem — see below"
        else -> "Listening…"
    }
    val statusDot = when {
        !running -> FaintWarm
        status == AssistantBus.Status.LISTENING ||
            status == AssistantBus.Status.HEARD -> GreenDot
        status == AssistantBus.Status.THINKING -> Color(0xFFD97706)
        status == AssistantBus.Status.REPLYING -> RustAccent
        status == AssistantBus.Status.ERROR -> Color(0xFFDC2626)
        else -> RustAccent
    }

    val quickCommands = listOf(
        Triple(R.drawable.ic_chat, "Open WhatsApp", "Open WhatsApp"),
        Triple(R.drawable.ic_flashlight, "Turn on flashlight", "Flashlight on"),
        Triple(R.drawable.ic_sun, "Set brightness to 40%", "Brightness 40%"),
        Triple(R.drawable.ic_clock, "What time is it?", "What time is it?")
    )

    if (showCommands) {
        CommandPicker(
            catalog = quickCommands + listOf(
                Triple(R.drawable.ic_flashlight, "Turn off flashlight", "Flashlight off"),
                Triple(R.drawable.ic_bolt, "Battery level", "Battery kitni hai?"),
                Triple(R.drawable.ic_clock, "Open YouTube", "Open YouTube"),
                Triple(R.drawable.ic_clock, "Five-minute timer", "5 minute ka timer lagao"),
                Triple(R.drawable.ic_chat, "Show notes", "Mere notes batao"),
                Triple(R.drawable.ic_bolt, "Command guide", "Help")
            ),
            recent = history.asReversed().filter { it.fromUser }.map { it.text }
                .distinctBy { it.lowercase() }.take(10),
            onPick = {
                typedCommand = it
                showCommands = false
                focusRequester.requestFocus()
            },
            onClose = { showCommands = false }
        )
    }
    Scaffold(
        containerColor = Cream,
        topBar = {
            AviTopBar(
                brandText = name,
                leftIcon = R.drawable.ic_shield,
                onLeft = onOpenPermissions,
                rightIcon = R.drawable.ic_settings,
                onRight = onOpenSettings,
                leftBadge = !permissionsComplete
            )
        },
        bottomBar = {
            ComposerBar(
                assistantName = name,
                value = typedCommand,
                onValueChange = { typedCommand = it },
                onPlus = { showCommands = true },
                onMic = { startPush() },
                onSend = {
                    sendCommand(typedCommand)
                    typedCommand = ""
                },
                focusRequester = focusRequester
            )
        }
    ) { scaffoldPadding ->
        LazyColumn(
            modifier = Modifier
                .fillMaxSize()
                .background(Cream)
                .padding(scaffoldPadding),
            contentPadding = PaddingValues(horizontal = 20.dp, vertical = 14.dp),
            verticalArrangement = Arrangement.spacedBy(14.dp)
        ) {
            item {
                WaveformLogo(listening = listening)
                Spacer(Modifier.height(10.dp))
                Text(
                    "What can I do\nfor you?",
                    fontSize = 37.sp,
                    lineHeight = 41.sp,
                    fontFamily = Serif,
                    fontWeight = FontWeight.Bold,
                    color = Ink
                )
                Spacer(Modifier.height(10.dp))
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Box(
                        Modifier
                            .size(9.dp)
                            .clip(CircleShape)
                            .background(statusDot)
                    )
                    Spacer(Modifier.width(8.dp))
                    Text(
                        statusText,
                        fontSize = 14.sp,
                        color = MutedWarm,
                        fontWeight = FontWeight.Medium
                    )
                    if (latency > 0 && reply.isNotBlank()) {
                        Spacer(Modifier.width(10.dp))
                        Text(
                            "⚡ ${latency} ms",
                            fontSize = 12.sp,
                            fontWeight = FontWeight.Bold,
                            color = RustDark
                        )
                    }
                }
                if (heard.isNotBlank()) {
                    Spacer(Modifier.height(6.dp))
                    Text(
                        "You said: \"$heard\"",
                        fontSize = 13.sp,
                        color = FaintWarm
                    )
                }
            }

            item {
                Card(
                    shape = cardShape,
                    colors = CardDefaults.cardColors(containerColor = CardWhite),
                    border = androidx.compose.foundation.BorderStroke(1.dp, BorderWarm),
                    elevation = CardDefaults.cardElevation(defaultElevation = 0.dp),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Column(Modifier.padding(20.dp)) {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Icon(
                                painter = painterResource(R.drawable.ic_chat),
                                contentDescription = null,
                                tint = RustAccent,
                                modifier = Modifier.size(26.dp)
                            )
                            Spacer(Modifier.width(10.dp))
                            Text(
                                "${name} replies in text",
                                fontSize = 16.sp,
                                fontWeight = FontWeight.Bold,
                                color = Ink
                            )
                            Spacer(Modifier.weight(1f))
                            if (streaming) {
                                CircularProgressIndicator(
                                    modifier = Modifier.size(16.dp),
                                    strokeWidth = 2.dp,
                                    color = RustAccent
                                )
                            }
                        }
                        Spacer(Modifier.height(12.dp))
                        HorizontalDivider(color = BorderWarm)
                        Spacer(Modifier.height(12.dp))
                        androidx.compose.foundation.text.selection.SelectionContainer {
                            Text(
                            reply.ifBlank {
                                "Your answer will appear here. Try: \"Hey $name, what's your name?\""
                            },
                            fontSize = 15.sp,
                            lineHeight = 21.sp,
                            color = if (reply.isBlank()) MutedWarm else Ink
                            )
                        }
                    }
                }
            }

            proposed?.let { action ->
                item {
                    Column(Modifier.fillMaxWidth().background(Peach, RoundedCornerShape(18.dp)).padding(16.dp)) {
                        Text("Suggested by AI", fontWeight = FontWeight.Bold, color = Ink)
                        Text(listOf(action.action.name, action.arg, action.arg2)
                            .filter { it.isNotBlank() }.joinToString(" · "), color = Ink)
                        Row {
                            Button(onClick = { CommandSession.decide(context, action, true) }) { Text("Run") }
                            androidx.compose.material3.TextButton(onClick = {
                                CommandSession.decide(context, action, false)
                            }) { Text("Cancel") }
                        }
                    }
                }
            }
            item {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Button(
                        onClick = {
                            if (running) {
                                AssistantService.stop(context)
                            } else if (micGranted) {
                                AssistantService.start(context)
                            } else {
                                micLauncher.launch(Manifest.permission.RECORD_AUDIO)
                            }
                        },
                        colors = ButtonDefaults.buttonColors(
                            containerColor = Ink,
                            contentColor = Color.White
                        ),
                        shape = RoundedCornerShape(50.dp),
                        elevation = ButtonDefaults.buttonElevation(defaultElevation = 0.dp),
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(58.dp)
                    ) {
                        Icon(
                            painter = painterResource(
                                if (running) R.drawable.ic_stop else R.drawable.ic_mic_outline
                            ),
                            contentDescription = null,
                            tint = Color.White,
                            modifier = Modifier.size(22.dp)
                        )
                        Spacer(Modifier.width(10.dp))
                        Text(
                            if (running) "Stop listening" else "Start listening",
                            fontSize = 16.sp,
                            fontWeight = FontWeight.Bold
                        )
                    }
                    OutlinedButton(
                        onClick = { startPush() },
                        shape = RoundedCornerShape(50.dp),
                        border = androidx.compose.foundation.BorderStroke(1.dp, BorderWarmStrong),
                        colors = ButtonDefaults.outlinedButtonColors(
                            containerColor = CardWhite,
                            contentColor = Ink
                        ),
                        elevation = ButtonDefaults.buttonElevation(defaultElevation = 0.dp),
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(56.dp)
                    ) {
                        Icon(
                            painter = painterResource(R.drawable.ic_mic_outline),
                            contentDescription = null,
                            tint = Ink,
                            modifier = Modifier.size(22.dp)
                        )
                        Spacer(Modifier.width(10.dp))
                        Text("Push to talk", fontSize = 15.sp, fontWeight = FontWeight.Bold)
                    }
                    Text(
                        "No wake word needed",
                        fontSize = 12.sp,
                        color = MutedWarm,
                        textAlign = TextAlign.Center,
                        modifier = Modifier.fillMaxWidth()
                    )
                }
            }

            if (settings.overlayEnabled && !overlayGranted) {
                item {
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(18.dp))
                            .background(Peach)
                            .clickable { openOverlaySettings(context) }
                            .padding(horizontal = 16.dp, vertical = 14.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Icon(
                            painter = painterResource(R.drawable.ic_squares),
                            contentDescription = null,
                            tint = RustDark,
                            modifier = Modifier.size(24.dp)
                        )
                        Spacer(Modifier.width(12.dp))
                        Text(
                            "Floating replies are off",
                            fontSize = 15.sp,
                            fontWeight = FontWeight.Medium,
                            color = Ink,
                            modifier = Modifier.weight(1f)
                        )
                        Text(
                            "Set up ›",
                            fontSize = 15.sp,
                            fontWeight = FontWeight.Bold,
                            color = RustDark
                        )
                    }
                }
            }

            item {
                Card(
                    shape = cardShape,
                    colors = CardDefaults.cardColors(containerColor = CardWhite),
                    border = androidx.compose.foundation.BorderStroke(1.dp, BorderWarm),
                    elevation = CardDefaults.cardElevation(defaultElevation = 0.dp),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Column(Modifier.padding(horizontal = 18.dp, vertical = 8.dp)) {
                        Row(
                            modifier = Modifier.padding(vertical = 10.dp),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Icon(
                                painter = painterResource(R.drawable.ic_bolt),
                                contentDescription = null,
                                tint = RustAccent,
                                modifier = Modifier.size(22.dp)
                            )
                            Spacer(Modifier.width(10.dp))
                            Text(
                                "Quick commands",
                                fontSize = 15.sp,
                                fontWeight = FontWeight.Bold,
                                color = Ink
                            )
                        }
                        HorizontalDivider(color = BorderWarm)
                        quickCommands.forEachIndexed { index, (iconRes, label, command) ->
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .clip(RoundedCornerShape(12.dp))
                                    .clickable { sendCommand(command) }
                                    .padding(vertical = 13.dp),
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Icon(
                                    painter = painterResource(iconRes),
                                    contentDescription = null,
                                    tint = Ink,
                                    modifier = Modifier.size(24.dp)
                                )
                                Spacer(Modifier.width(16.dp))
                                Text(
                                    label,
                                    fontSize = 15.sp,
                                    color = Ink,
                                    modifier = Modifier.weight(1f)
                                )
                                Icon(
                                    painter = painterResource(R.drawable.ic_arrow_trend),
                                    contentDescription = null,
                                    tint = Ink,
                                    modifier = Modifier.size(19.dp)
                                )
                            }
                            if (index < quickCommands.lastIndex) {
                                HorizontalDivider(color = BorderWarm)
                            }
                        }
                    }
                }
            }

            if (!SpeechEngine.isAvailable(context)) {
                item {
                    Text(
                        "⚠️ Google speech recognition is not available on this phone. Update the Google app, or type commands in the box below — typed commands work fully.",
                        fontSize = 13.sp,
                        lineHeight = 18.sp,
                        color = RustDark,
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(16.dp))
                            .background(Peach)
                            .padding(14.dp)
                    )
                }
            }

            if (history.isNotEmpty()) {
                item {
                    Row {
                        androidx.compose.material3.TextButton(onClick = { showTimings = !showTimings }) {
                            Text(if (showTimings) "Hide timings" else "Response times", color = RustDark)
                        }
                        androidx.compose.material3.TextButton(onClick = { confirmClear = true }) {
                            Text("Clear session", color = RustDark)
                        }
                    }
                }
                if (showTimings) items(timings) { Text(it, color = MutedWarm, fontSize = 14.sp) }
                item {
                    Text(
                        "Conversation",
                        fontSize = 15.sp,
                        fontWeight = FontWeight.Bold,
                        color = Ink
                    )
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
                                .background(if (entry.fromUser) Ink else CardWhite)
                                .border(
                                    1.dp,
                                    if (entry.fromUser) Ink else BorderWarm,
                                    RoundedCornerShape(
                                        topStart = 18.dp,
                                        topEnd = 18.dp,
                                        bottomStart = if (entry.fromUser) 18.dp else 6.dp,
                                        bottomEnd = if (entry.fromUser) 6.dp else 18.dp
                                    )
                                )
                                .padding(horizontal = 14.dp, vertical = 10.dp)
                        ) {
                            Text(
                                entry.text,
                                fontSize = 13.5.sp,
                                lineHeight = 18.sp,
                                color = if (entry.fromUser) Color.White else Ink
                            )
                        }
                        Text(
                            if (entry.fromUser) "You" else name,
                            fontSize = 10.sp,
                            color = FaintWarm,
                            modifier = Modifier.padding(top = 3.dp)
                        )
                    }
                }
            }

            item { Spacer(Modifier.height(10.dp)) }
        }
    }
}

// --------------------------------------------------------------------------------------
// Permissions screen (mockup 1)
// --------------------------------------------------------------------------------------

/** All 8 permission states, in mockup order. */
private fun permissionStates(context: Context): List<Boolean> = listOf(
    hasPermission(context, Manifest.permission.RECORD_AUDIO),
    isOverlayGranted(context),
    isAccessibilityEnabled(context),
    NotificationManagerCompat.getEnabledListenerPackages(context).contains(context.packageName),
    hasPermission(context, Manifest.permission.READ_CONTACTS) &&
        hasPermission(context, Manifest.permission.CALL_PHONE) &&
        hasPermission(context, Manifest.permission.SEND_SMS),
    Settings.System.canWrite(context),
    isDndAccessGranted(context),
    isBatteryUnrestricted(context)
)

@Composable
private fun PermissionRowLight(
    iconRes: Int,
    title: String,
    description: String,
    granted: Boolean,
    showDivider: Boolean,
    onAction: () -> Unit
) {
    Column {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(vertical = 13.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            Icon(
                painter = painterResource(iconRes),
                contentDescription = null,
                tint = Ink,
                modifier = Modifier.size(26.dp)
            )
            Spacer(Modifier.width(15.dp))
            Column(Modifier.weight(1f)) {
                Text(title, fontSize = 15.sp, fontWeight = FontWeight.Bold, color = Ink)
                Text(
                    description,
                    fontSize = 12.5.sp,
                    lineHeight = 16.sp,
                    color = MutedWarm
                )
            }
            Spacer(Modifier.width(10.dp))
            if (granted) {
                Icon(
                    painter = painterResource(R.drawable.ic_check),
                    contentDescription = "Enabled",
                    tint = GreenDark,
                    modifier = Modifier.size(22.dp)
                )
            } else {
                Button(
                    onClick = onAction,
                    colors = ButtonDefaults.buttonColors(
                        containerColor = Peach,
                        contentColor = RustDark
                    ),
                    shape = RoundedCornerShape(50.dp),
                    elevation = ButtonDefaults.buttonElevation(defaultElevation = 0.dp),
                    contentPadding = PaddingValues(horizontal = 18.dp, vertical = 8.dp)
                ) {
                    Text("Allow", fontSize = 13.sp, fontWeight = FontWeight.Bold)
                }
            }
        }
        if (showDivider) {
            HorizontalDivider(color = BorderWarm)
        }
    }
}

@Composable
private fun PermissionsScreen(onBack: () -> Unit, refreshTick: Int) {
    @Suppress("UNUSED_VARIABLE") val tick = refreshTick
    val context = LocalContext.current
    val settings = remember { SettingsStore.load(context) }
    val states = permissionStates(context)
    val grantedCount = states.count { it }

    val micLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.RequestPermission()
    ) { }
    val trioLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.RequestMultiplePermissions()
    ) { }

    Scaffold(
        containerColor = Cream,
        topBar = {
            AviTopBar(
                brandText = settings.assistantName,
                leftIcon = R.drawable.ic_arrow_back,
                onLeft = onBack,
                rightIcon = null,
                onRight = {}
            )
        }
    ) { scaffoldPadding ->
        Column(
            modifier = Modifier
                .fillMaxSize()
                .background(Cream)
                .verticalScroll(rememberScrollState())
                .padding(scaffoldPadding)
                .padding(horizontal = 20.dp, vertical = 12.dp),
            verticalArrangement = Arrangement.spacedBy(14.dp)
        ) {
            Text(
                "Permissions",
                fontSize = 34.sp,
                fontFamily = Serif,
                fontWeight = FontWeight.Bold,
                color = Ink
            )
            Text(
                "Choose what ${settings.assistantName} can access.",
                fontSize = 15.sp,
                color = MutedWarm
            )
            Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                repeat(8) { index ->
                    Box(
                        Modifier
                            .weight(1f)
                            .height(6.dp)
                            .clip(RoundedCornerShape(50.dp))
                            .background(if (index < grantedCount) RustAccent else SegmentEmpty)
                    )
                }
            }
            Text(
                "$grantedCount of 8 enabled",
                fontSize = 13.sp,
                color = MutedWarm
            )

            Card(
                shape = cardShape,
                colors = CardDefaults.cardColors(containerColor = CardWhite),
                border = androidx.compose.foundation.BorderStroke(1.dp, BorderWarm),
                elevation = CardDefaults.cardElevation(defaultElevation = 0.dp),
                modifier = Modifier.fillMaxWidth()
            ) {
                Column(Modifier.padding(horizontal = 18.dp, vertical = 4.dp)) {
                    PermissionRowLight(
                        iconRes = R.drawable.ic_mic_outline,
                        title = "Microphone",
                        description = "Listen to voice commands",
                        granted = states[0],
                        showDivider = true
                    ) { micLauncher.launch(Manifest.permission.RECORD_AUDIO) }

                    PermissionRowLight(
                        iconRes = R.drawable.ic_layers,
                        title = "Display over apps",
                        description = "Show floating replies on screen",
                        granted = states[1],
                        showDivider = true
                    ) { openOverlaySettings(context) }

                    PermissionRowLight(
                        iconRes = R.drawable.ic_accessibility,
                        title = "Accessibility",
                        description = "Tap, go back or take screenshots",
                        granted = states[2],
                        showDivider = true
                    ) { openAccessibilitySettings(context) }

                    PermissionRowLight(
                        iconRes = R.drawable.ic_bell,
                        title = "Notification access",
                        description = "Read notifications on request",
                        granted = states[3],
                        showDivider = true
                    ) { openNotificationListenerSettings(context) }

                    PermissionRowLight(
                        iconRes = R.drawable.ic_phone,
                        title = "Contacts, calls & SMS",
                        description = "Call or message by name",
                        granted = states[4],
                        showDivider = true
                    ) {
                        trioLauncher.launch(
                            arrayOf(
                                Manifest.permission.READ_CONTACTS,
                                Manifest.permission.CALL_PHONE,
                                Manifest.permission.SEND_SMS
                            )
                        )
                    }

                    PermissionRowLight(
                        iconRes = R.drawable.ic_sun,
                        title = "Brightness",
                        description = "Adjust screen brightness by voice",
                        granted = states[5],
                        showDivider = true
                    ) { openWriteSettings(context) }

                    PermissionRowLight(
                        iconRes = R.drawable.ic_moon,
                        title = "Do Not Disturb",
                        description = "Change focus settings",
                        granted = states[6],
                        showDivider = true
                    ) { openDndSettings(context) }

                    PermissionRowLight(
                        iconRes = R.drawable.ic_battery,
                        title = "Battery optimization",
                        description = "Keep ${settings.assistantName} running in background",
                        granted = states[7],
                        showDivider = false
                    ) { openBatterySettings(context) }
                }
            }

            Text(
                "Tip: leave the app and say \"Hey ${settings.assistantName}\" — listening keeps working in the background once it's started.",
                fontSize = 12.5.sp,
                lineHeight = 17.sp,
                color = MutedWarm
            )
            Spacer(Modifier.height(12.dp))
        }
    }
}

// --------------------------------------------------------------------------------------
// Settings (mockups 3) — light minimal sections with inline fields
// --------------------------------------------------------------------------------------

@Composable
private fun SectionCardLight(
    iconRes: Int,
    title: String,
    content: @Composable () -> Unit
) {
    Card(
        shape = cardShape,
        colors = CardDefaults.cardColors(containerColor = CardWhite),
        border = androidx.compose.foundation.BorderStroke(1.dp, BorderWarm),
        elevation = CardDefaults.cardElevation(defaultElevation = 0.dp),
        modifier = Modifier.fillMaxWidth()
    ) {
        Column(Modifier.padding(18.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Icon(
                    painter = painterResource(iconRes),
                    contentDescription = null,
                    tint = RustAccent,
                    modifier = Modifier.size(23.dp)
                )
                Spacer(Modifier.width(10.dp))
                Text(title, fontSize = 16.sp, fontWeight = FontWeight.Bold, color = Ink)
            }
            Spacer(Modifier.height(10.dp))
            HorizontalDivider(color = BorderWarm)
            Spacer(Modifier.height(6.dp))
            content()
        }
    }
}

@Composable
private fun InlineTextRow(
    label: String,
    sublabel: String?,
    value: String,
    onValueChange: (String) -> Unit,
    password: Boolean = false
) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .padding(vertical = 10.dp),
        verticalAlignment = Alignment.CenterVertically
    ) {
        Column(Modifier.width(150.dp)) {
            Text(label, fontSize = 15.sp, fontWeight = FontWeight.SemiBold, color = Ink)
            if (!sublabel.isNullOrBlank()) {
                Text(sublabel, fontSize = 11.sp, color = MutedWarm)
            }
        }
        BasicTextField(
            value = value,
            onValueChange = onValueChange,
            modifier = Modifier.weight(1f),
            textStyle = TextStyle(
                color = Ink,
                fontSize = 15.sp,
                fontWeight = FontWeight.Medium,
                textAlign = TextAlign.End
            ),
            singleLine = true,
            visualTransformation = if (password) PasswordVisualTransformation() else VisualTransformation.None,
            keyboardOptions = KeyboardOptions(
                keyboardType = if (password) KeyboardType.Password else KeyboardType.Text
            )
        )
    }
}

@Composable
private fun KeyRow(
    label: String,
    sublabel: String,
    value: String,
    onValueChange: (String) -> Unit,
    visible: Boolean,
    onToggleVisible: () -> Unit
) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .padding(vertical = 10.dp),
        verticalAlignment = Alignment.CenterVertically
    ) {
        Column(Modifier.width(150.dp)) {
            Text(label, fontSize = 15.sp, fontWeight = FontWeight.SemiBold, color = Ink)
            Text(sublabel, fontSize = 11.sp, color = MutedWarm)
        }
        BasicTextField(
            value = value,
            onValueChange = onValueChange,
            modifier = Modifier.weight(1f),
            textStyle = TextStyle(
                color = Ink,
                fontSize = 15.sp,
                fontWeight = FontWeight.Medium,
                textAlign = TextAlign.End
            ),
            singleLine = true,
            visualTransformation = if (visible) VisualTransformation.None else PasswordVisualTransformation(),
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password)
        )
        IconButton(onClick = onToggleVisible, modifier = Modifier.size(38.dp)) {
            Icon(
                painter = painterResource(if (visible) R.drawable.ic_eye else R.drawable.ic_eye_off),
                contentDescription = if (visible) "Hide key" else "Show key",
                tint = MutedWarm,
                modifier = Modifier.size(21.dp)
            )
        }
    }
}

@Composable
private fun ModelRow(
    label: String,
    sublabel: String,
    value: String,
    presets: List<String>,
    onSelect: (String) -> Unit
) {
    var expanded by remember { mutableStateOf(false) }
    Box(modifier = Modifier.fillMaxWidth()) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .clickable { expanded = true }
                .padding(vertical = 12.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            Column(Modifier.width(150.dp)) {
                Text(label, fontSize = 15.sp, fontWeight = FontWeight.SemiBold, color = Ink)
                Text(sublabel, fontSize = 11.sp, color = MutedWarm)
            }
            Text(
                value,
                fontSize = 15.sp,
                color = Ink,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                textAlign = TextAlign.End,
                modifier = Modifier.weight(1f)
            )
            Spacer(Modifier.width(6.dp))
            Icon(
                painter = painterResource(R.drawable.ic_chevron_down),
                contentDescription = "Choose model",
                tint = MutedWarm,
                modifier = Modifier.size(20.dp)
            )
        }
        DropdownMenu(
            expanded = expanded,
            onDismissRequest = { expanded = false },
            modifier = Modifier.background(CardWhite)
        ) {
            presets.forEach { preset ->
                DropdownMenuItem(
                    text = { Text(preset, fontSize = 14.sp, color = Ink) },
                    onClick = {
                        onSelect(preset)
                        expanded = false
                    }
                )
            }
        }
    }
}

@Composable
private fun SegmentedOptions(
    options: List<Pair<String, String>>,
    selected: String,
    onSelect: (String) -> Unit
) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(14.dp))
            .background(CardWhite)
            .border(1.dp, BorderWarm, RoundedCornerShape(14.dp)),
        verticalAlignment = Alignment.CenterVertically
    ) {
        options.forEachIndexed { index, (label, value) ->
            if (index > 0) {
                Box(
                    Modifier
                        .width(1.dp)
                        .height(22.dp)
                        .background(BorderWarm)
                )
            }
            Box(
                modifier = Modifier
                    .weight(1f)
                    .background(if (selected == value) Ink else Color.Transparent)
                    .clickable { onSelect(value) }
                    .padding(vertical = 11.dp),
                contentAlignment = Alignment.Center
            ) {
                Text(
                    label,
                    color = if (selected == value) Color.White else Ink,
                    fontSize = 13.sp,
                    fontWeight = if (selected == value) FontWeight.Bold else FontWeight.Medium,
                    maxLines = 1
                )
            }
        }
    }
}

@Composable
private fun SwitchRowLight(
    title: String,
    description: String,
    checked: Boolean,
    onCheckedChange: (Boolean) -> Unit
) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .padding(vertical = 10.dp),
        verticalAlignment = Alignment.CenterVertically
    ) {
        Column(Modifier.weight(1f)) {
            Text(title, fontSize = 15.sp, fontWeight = FontWeight.SemiBold, color = Ink)
            Text(description, fontSize = 12.sp, lineHeight = 16.sp, color = MutedWarm)
        }
        Spacer(Modifier.width(10.dp))
        Switch(
            checked = checked,
            onCheckedChange = onCheckedChange,
            colors = SwitchDefaults.colors(
                checkedTrackColor = RustAccent,
                checkedThumbColor = Color.White,
                uncheckedTrackColor = SegmentEmpty,
                uncheckedThumbColor = Color.White,
                uncheckedBorderColor = Color.Transparent
            )
        )
    }
}

@Composable
private fun SettingsScreen(onBack: () -> Unit) {
    androidx.activity.compose.BackHandler(onBack = onBack)
    val context = LocalContext.current
    val initial = remember { SettingsStore.load(context) }

    var assistantName by remember { mutableStateOf(initial.assistantName) }
    var openAiKey by remember { mutableStateOf(initial.effectiveOpenAiKey()) }
    var openAiModel by remember { mutableStateOf(initial.effectiveOpenAiModel()) }
    var geminiKey by remember { mutableStateOf(initial.effectiveGeminiKey()) }
    var geminiModel by remember { mutableStateOf(initial.effectiveGeminiModel()) }
    var showOpenAiKey by remember { mutableStateOf(false) }
    var showGeminiKey by remember { mutableStateOf(false) }
    var offline by remember { mutableStateOf(initial.offlineOnly) }
    val optionalAccess = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { }
    var languageTag by remember { mutableStateOf(initial.languageTag) }
    var wakeRequired by remember { mutableStateOf(initial.wakeWordRequired) }
    var followUpSeconds by remember { mutableIntStateOf(initial.followUpSeconds) }
    var overlayEnabled by remember { mutableStateOf(initial.overlayEnabled) }
    var autoStart by remember { mutableStateOf(initial.autoStartOnBoot) }
    var savedMsg by remember { mutableStateOf("") }
    var aiTestResult by remember { mutableStateOf("") }
    var testingProvider by remember { mutableStateOf("") }
    val scope = rememberCoroutineScope()

    var openModels by remember { mutableStateOf(listOf("gpt-4o-mini", "gpt-4.1-mini","gpt-4o")) }
    var googleModels by remember { mutableStateOf(listOf("gemini-3.5-flash-lite","gemini-3.1-flash-lite","gemini-2.5-flash-lite")) }
    var catalogMsg by remember { mutableStateOf("") }
    fun save(showMsg: Boolean = true):Boolean {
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
            offlineOnly = offline,
            languageTag = languageTag,
            wakeWordRequired = wakeRequired,
            followUpSeconds = followUpSeconds,
            overlayEnabled = overlayEnabled,
            autoStartOnBoot = autoStart,
            autoListenOnOpen = SettingsStore.load(context).autoListenOnOpen,
            defaultCountryCode = initial.defaultCountryCode
        )
        try { SettingsStore.save(context, toSave) } catch (_:Exception) {
            savedMsg = "Device encryption unavailable. Settings were not saved."
            return false
        }
        AssistantService.notifySettingsChanged(context)
        if (showMsg) savedMsg = "Saved · API keys encrypted on this phone."
        return true
    }

    fun runTest(provider: String) {
        if (!save(showMsg = false)) return
        testingProvider = provider
        val label = if (provider == SettingsStore.PROVIDER_OPENAI) "OpenAI" else "Gemini"
        aiTestResult = "Testing $label…"
        val snapshot = SettingsStore.load(context)
        AiClient(snapshot).testProvider(provider, object : AiClient.StreamCallback {
            override fun onToken(token: String) = Unit
            override fun onComplete(fullText: String) {
                scope.launch {
                    withContext(Dispatchers.Main) {
                        testingProvider = ""
                        aiTestResult = "✅ $label connected. Reply: \"${fullText.trim().take(50)}\""
                    }
                }
            }
            override fun onError(message: String) {
                scope.launch {
                    withContext(Dispatchers.Main) {
                        testingProvider = ""
                        aiTestResult = message
                    }
                }
            }
        })
    }

    fun openUrl(url: String) {
        try {
            context.startActivity(
                Intent(Intent.ACTION_VIEW, Uri.parse(url))
                    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            )
        } catch (_: Exception) {
        }
    }

    Scaffold(
        containerColor = Cream,
        topBar = {
            AviTopBar(
                brandText = initial.assistantName,
                leftIcon = R.drawable.ic_arrow_back,
                onLeft = onBack,
                rightIcon = null,
                onRight = {}
            )
        }
    ) { scaffoldPadding ->
        Column(
            modifier = Modifier
                .fillMaxSize()
                .background(Cream)
                .verticalScroll(rememberScrollState())
                .padding(scaffoldPadding)
                .padding(horizontal = 20.dp, vertical = 12.dp),
            verticalArrangement = Arrangement.spacedBy(14.dp)
        ) {
            Text(
                "Settings",
                fontSize = 34.sp,
                fontFamily = Serif,
                fontWeight = FontWeight.Bold,
                color = Ink
            )

            // Assistant identity
            SectionCardLight(iconRes = R.drawable.ic_mic_outline, title = "Assistant") {
                InlineTextRow(
                    label = "Name",
                    sublabel = "Wake word",
                    value = assistantName,
                    onValueChange = { assistantName = it }
                )
                Text(
                    "Say \"Hey ${assistantName.trim().ifBlank { "Nova" }}\" — asking its name answers in milliseconds ⚡",
                    fontSize = 12.sp,
                    lineHeight = 16.sp,
                    color = MutedWarm
                )
                HorizontalDivider(color = BorderWarm)
                SwitchRowLight(
                    title = "Wake word required",
                    description = "Only react when \"${assistantName.trim().ifBlank { "Nova" }}\" is said",
                    checked = wakeRequired,
                    onCheckedChange = { wakeRequired = it }
                )
                HorizontalDivider(color = BorderWarm)
                Text(
                    "Follow-up window (no wake word needed)",
                    fontSize = 13.sp,
                    fontWeight = FontWeight.Medium,
                    color = Ink,
                    modifier = Modifier.padding(top = 10.dp, bottom = 8.dp)
                )
                SegmentedOptions(
                    options = listOf("6s" to "6", "12s" to "12", "20s" to "20", "30s" to "30"),
                    selected = followUpSeconds.toString(),
                    onSelect = { followUpSeconds = it.toIntOrNull() ?: 12 }
                )
            }

            // AI connection — dual keys, OpenAI first with Gemini fallback
            SectionCardLight(iconRes = R.drawable.ic_sparkle, title = "AI connection") {
                KeyRow(
                    label = "API key 1",
                    sublabel = "OpenAI · Priority 1",
                    value = openAiKey,
                    onValueChange = { openAiKey = it },
                    visible = showOpenAiKey,
                    onToggleVisible = { showOpenAiKey = !showOpenAiKey }
                )
                KeyRow(
                    label = "API key 2",
                    sublabel = "Gemini · Priority 2",
                    value = geminiKey,
                    onValueChange = { geminiKey = it },
                    visible = showGeminiKey,
                    onToggleVisible = { showGeminiKey = !showGeminiKey }
                )
                HorizontalDivider(color = BorderWarm)
                androidx.compose.material3.TextButton(enabled = testingProvider.isBlank(), onClick = {
                    if (save(false)) {
                        val client = AiClient(SettingsStore.load(context))
                        testingProvider = "catalog"
                        catalogMsg = "Checking available models…"
                        scope.launch {
                            val reports = mutableListOf<String>()
                            for (provider in listOf(SettingsStore.PROVIDER_OPENAI,SettingsStore.PROVIDER_GEMINI)) {
                                val label = if(provider == SettingsStore.PROVIDER_OPENAI) "OpenAI" else "Gemini"
                                try {
                                    val found = client.discover(provider)
                                    if (found.isNotEmpty()) {
                                        if(provider==SettingsStore.PROVIDER_OPENAI) openModels=found else googleModels=found
                                    }
                                    reports.add("$label · " + found.size + " candidates. Select a model and test it.")
                                } catch(e: Exception) {
                                    reports.add("$label · " + if(e is IllegalStateException) e.message else "Could not load models. Check network and key.")
                                }
                            }
                            catalogMsg = reports.joinToString("\n")
                            testingProvider = ""
                        }
                    }
                }) { Text("Refresh available models", color = RustDark) }
                if(catalogMsg.isNotEmpty()) Text(catalogMsg, color=MutedWarm, fontSize=13.sp)
                ModelRow(
                    label = "Model 1",
                    sublabel = "OpenAI",
                    value = openAiModel,
                    presets = openModels,
                    onSelect = { openAiModel = it }
                )
                ModelRow(
                    label = "Model 2",
                    sublabel = "Gemini",
                    value = geminiModel,
                    presets = googleModels,
                    onSelect = { geminiModel = it }
                )
                HorizontalDivider(color = BorderWarm)
                Row(
                    modifier = Modifier.padding(vertical = 10.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Icon(
                        painter = painterResource(R.drawable.ic_shield),
                        contentDescription = null,
                        tint = MutedWarm,
                        modifier = Modifier.size(18.dp)
                    )
                    Spacer(Modifier.width(8.dp))
                    Text(
                        "Keep your keys private. ChatGPT (key 1) is tried first — if it fails, Gemini (key 2) answers automatically.",
                        fontSize = 12.5.sp,
                        lineHeight = 17.sp,
                        color = MutedWarm,
                        modifier = Modifier.weight(1f)
                    )
                }
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedButton(
                        onClick = { openUrl("https://platform.openai.com/api-keys") },
                        shape = RoundedCornerShape(50.dp),
                        border = androidx.compose.foundation.BorderStroke(1.dp, BorderWarmStrong),
                        colors = ButtonDefaults.outlinedButtonColors(
                            containerColor = CardWhite,
                            contentColor = RustDark
                        ),
                        contentPadding = PaddingValues(horizontal = 14.dp, vertical = 8.dp)
                    ) {
                        Text("Get OpenAI key ↗", fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
                    }
                    OutlinedButton(
                        onClick = { openUrl("https://aistudio.google.com/apikey") },
                        shape = RoundedCornerShape(50.dp),
                        border = androidx.compose.foundation.BorderStroke(1.dp, BorderWarmStrong),
                        colors = ButtonDefaults.outlinedButtonColors(
                            containerColor = CardWhite,
                            contentColor = RustDark
                        ),
                        contentPadding = PaddingValues(horizontal = 14.dp, vertical = 8.dp)
                    ) {
                        Text("Get Gemini key ↗", fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
                    }
                }
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedButton(
                        onClick = { runTest(SettingsStore.PROVIDER_OPENAI) },
                        enabled = testingProvider.isEmpty(),
                        shape = RoundedCornerShape(50.dp),
                        border = androidx.compose.foundation.BorderStroke(1.dp, BorderWarmStrong),
                        colors = ButtonDefaults.outlinedButtonColors(
                            containerColor = CardWhite,
                            contentColor = Ink
                        ),
                        contentPadding = PaddingValues(horizontal = 14.dp, vertical = 8.dp)
                    ) {
                        Text(
                            if (testingProvider == SettingsStore.PROVIDER_OPENAI) "Testing…" else "Test key 1",
                            fontSize = 12.sp,
                            fontWeight = FontWeight.SemiBold
                        )
                    }
                    OutlinedButton(
                        onClick = { runTest(SettingsStore.PROVIDER_GEMINI) },
                        enabled = testingProvider.isEmpty(),
                        shape = RoundedCornerShape(50.dp),
                        border = androidx.compose.foundation.BorderStroke(1.dp, BorderWarmStrong),
                        colors = ButtonDefaults.outlinedButtonColors(
                            containerColor = CardWhite,
                            contentColor = Ink
                        ),
                        contentPadding = PaddingValues(horizontal = 14.dp, vertical = 8.dp)
                    ) {
                        Text(
                            if (testingProvider == SettingsStore.PROVIDER_GEMINI) "Testing…" else "Test key 2",
                            fontSize = 12.sp,
                            fontWeight = FontWeight.SemiBold
                        )
                    }
                }
                if (aiTestResult.isNotBlank()) {
                    Text(
                        aiTestResult,
                        fontSize = 12.5.sp,
                        lineHeight = 17.sp,
                        color = when {
                            aiTestResult.startsWith("✅") -> GreenDark
                            !aiTestResult.startsWith("Testing") && !aiTestResult.startsWith("✅") -> Color(0xFFB91C1C)
                            else -> MutedWarm
                        }
                    )
                }
            }

            // Listening language
            SectionCardLight(iconRes = R.drawable.ic_globe, title = "Listening language") {
                SegmentedOptions(
                    options = listOf(
                        "English (India)" to "en-IN",
                        "हिन्दी" to "hi-IN",
                        "English (US)" to "en-US"
                    ),
                    selected = languageTag,
                    onSelect = { languageTag = it }
                )
                SwitchRowLight(
                    title = "On-device speech only",
                    description = "Requires Android 12+ and a supported language pack. AI questions still use the internet.",
                    checked = offline, onCheckedChange = { offline = it }
                )
            }

            // Display & startup
            SectionCardLight(iconRes = R.drawable.ic_layers, title = "Display & startup") {
                SwitchRowLight(
                    title = "Floating bubble",
                    description = "Show replies over other apps",
                    checked = overlayEnabled,
                    onCheckedChange = { overlayEnabled = it }
                )
                HorizontalDivider(color = BorderWarm)
                SwitchRowLight(
                    title = "Start after reboot",
                    description = "Some phones require tapping a notification to resume.",
                    checked = autoStart,
                    onCheckedChange = { autoStart = it }
                )
                val maker = android.os.Build.MANUFACTURER
                val guide = when (maker.lowercase()) {
                    "xiaomi", "redmi", "poco" -> "Look for Background autostart and No restrictions."
                    "oppo", "vivo", "realme", "oneplus" -> "Check Auto launch and Allow background activity."
                    "samsung" -> "Check Background usage limits and Never sleeping apps."
                    else -> "Check app battery settings if listening stops unexpectedly."
                }
                Text("$maker · ${android.os.Build.MODEL}\n$guide", color = MutedWarm, fontSize = 13.sp)
                androidx.compose.material3.TextButton(onClick = {
                    context.startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:${context.packageName}")))
                }) { Text("Open Skydive app settings", color = RustDark) }
                if (android.os.Build.VERSION.SDK_INT >= 33 &&
                    !hasPermission(context, Manifest.permission.POST_NOTIFICATIONS)) {
                    androidx.compose.material3.TextButton(onClick = {
                        optionalAccess.launch(Manifest.permission.POST_NOTIFICATIONS)
                    }) { Text("Allow reboot reminders", color = RustDark) }
                }
                if (!hasPermission(context, Manifest.permission.CAMERA)) {
                    androidx.compose.material3.TextButton(onClick = {
                        optionalAccess.launch(Manifest.permission.CAMERA)
                    }) { Text("Allow camera for flashlight", color = RustDark) }
                }
            }

            Button(
                onClick = { save() },
                colors = ButtonDefaults.buttonColors(
                    containerColor = Ink,
                    contentColor = Color.White
                ),
                shape = RoundedCornerShape(50.dp),
                elevation = ButtonDefaults.buttonElevation(defaultElevation = 0.dp),
                modifier = Modifier
                    .fillMaxWidth()
                    .height(56.dp)
            ) {
                Icon(
                    painter = painterResource(R.drawable.ic_check),
                    contentDescription = null,
                    tint = Color.White,
                    modifier = Modifier.size(20.dp)
                )
                Spacer(Modifier.width(9.dp))
                Text("Save settings", fontSize = 16.sp, fontWeight = FontWeight.Bold)
            }
            if (savedMsg.isNotBlank()) {
                Text(savedMsg, fontSize = 13.sp, lineHeight = 18.sp, color = GreenDark)
            }
            Text(
                "${initial.assistantName} never speaks — every answer is written as text on screen. " +
                    "Local commands (open app, torch, call…) work instantly without internet; AI questions need internet + the keys above.",
                fontSize = 12.sp,
                lineHeight = 17.sp,
                color = MutedWarm
            )
            Spacer(Modifier.height(14.dp))
        }
    }
}

// --------------------------------------------------------------------------------------
// Permission helpers
// --------------------------------------------------------------------------------------

private fun hasPermission(context: Context, permission: String): Boolean =
    ContextCompat.checkSelfPermission(context, permission) == PackageManager.PERMISSION_GRANTED

/**
 * "Display over other apps" check — the official API.
 * This is the permission that lets the assistant write its text replies on
 * screen over any app (floating bubble + panel).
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
 * Opens the "Display over other apps" screen for this app.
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
