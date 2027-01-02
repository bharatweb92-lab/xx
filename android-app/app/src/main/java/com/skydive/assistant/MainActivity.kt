package com.skydive.assistant

import com.skydive.assistant.brain.CommandSession
import com.skydive.assistant.brain.Profile
import com.skydive.assistant.brain.ToolDesk
import com.skydive.assistant.brain.ToolsPlan
import com.skydive.assistant.brain.ToolsPlan.Mode
import com.skydive.assistant.brain.LocalVision
import com.skydive.assistant.brain.DeskAi
import com.skydive.assistant.data.Places
import com.skydive.assistant.speech.Health
import com.skydive.assistant.data.NovaBackup
import com.skydive.assistant.data.BackupEnvelope
import android.Manifest
import com.skydive.assistant.data.PersonalStore as Personal
import com.skydive.assistant.receiver.Reminders
import com.skydive.assistant.brain.MyNova
import androidx.compose.material3.TextButton
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Bundle
import android.os.Build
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

    LaunchedEffect(refreshKey) {
        if(refreshKey>0) runCatching { com.skydive.assistant.receiver.Reminders.restore(context) }
    }
    // refreshKey is passed down so permission rows re-read their state on resume.
    androidx.activity.compose.BackHandler(enabled = screen == "permissions") { screen = "home" }
    val homeState = androidx.compose.runtime.saveable.rememberSaveableStateHolder()
    val desk=collectFlow(ToolDesk.current)
    desk?.let { entry -> androidx.compose.runtime.key(entry) { NovaTools(entry) };return }
    when (screen) {
        "personal" -> PersonalScreen(refreshKey, onBack={screen="home"}, onRun={name ->
            screen="home"
            CommandSession.run(context,"Run routine "+name)
        })
        "health" -> HealthScreen {screen="home"}
        "settings" -> SettingsScreen(onBack = { screen = "home" })
        "permissions" -> PermissionsScreen(
            onBack = { screen = "home" },
            refreshTick = refreshKey
        )
        else -> homeState.SaveableStateProvider("home") { HomeScreen(
            onPersonal = {screen="personal"},
            onHealth = {screen="health"},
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
    onHealth:()->Unit,
    onPersonal: () -> Unit,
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
    val engine = collectFlow(AssistantBus.engine)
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
        else if(com.skydive.assistant.brain.NovaPlan.power(text.removePrefix("Nova ").removePrefix("Nova, " ))=="off") {
            AssistantService.stop(context)
            CommandSession.clear()
            context.getSystemService(android.app.ActivityManager::class.java)?.appTasks?.forEach { it.finishAndRemoveTask() }
        } else CommandSession.run(context, text)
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
        engine.isNotEmpty() && status == AssistantBus.Status.LISTENING -> engine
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
            catalog = quickCommands + com.skydive.assistant.brain.Daily.examples.map { (label,command) ->
                Triple(R.drawable.ic_layers,label,command)
            } + listOf(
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
                androidx.compose.material3.TextButton(onClick=onPersonal,contentPadding=PaddingValues(horizontal=0.dp)) {
                    Text("My Nova  ·  Memory & reminders  →",color=RustDark,fontSize=14.sp,fontWeight=FontWeight.SemiBold)
                }
                OutlinedButton(onClick={ToolDesk.current.value=ToolDesk.Entry(ToolsPlan.Request(Mode.RIDES))},modifier=Modifier.fillMaxWidth()){Text("Nova Tools  ·  Travel, scan and research",color=RustDark)}
                OutlinedButton(onClick=onHealth,modifier=Modifier.fillMaxWidth()){Text("Listener health & backup",color=RustDark)}
                NearbyCard(refreshTick)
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
                        Text("Review action", fontWeight = FontWeight.Bold, color = Ink)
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
    var geminiKey by remember { mutableStateOf(initial.effectiveGeminiKey()) }
    var geminiModel by remember { mutableStateOf(initial.effectiveGeminiModel()) }
    var showGeminiKey by remember { mutableStateOf(false) }
    var automaticAI by remember { mutableStateOf(SettingsStore.prefs(context).getBoolean("automaticAI",false)) }
    var business by remember { mutableStateOf(SettingsStore.prefs(context).getBoolean("business",false)) }
    var favoriteSong by remember { mutableStateOf(SettingsStore.prefs(context).getString("favoriteSong","").orEmpty()) }
    var liteWake by remember { mutableStateOf(SettingsStore.prefs(context).getBoolean("liteWake",true)) }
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

    var googleModels by remember { mutableStateOf(listOf("gemini-3.5-flash-lite","gemini-3.1-flash-lite","gemini-2.5-flash-lite")) }
    var catalogMsg by remember { mutableStateOf("") }
    fun save(showMsg: Boolean = true):Boolean {
        val toSave = AssistantSettings(
            assistantName = assistantName.trim().ifBlank { "Nova" },
            provider = SettingsStore.PROVIDER_GEMINI,
            apiKey = geminiKey.trim(),
            model = geminiModel.trim().ifBlank { SettingsStore.GEMINI_DEFAULT_MODEL },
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
        SettingsStore.prefs(context).edit().putBoolean("business",business).putString("favoriteSong",favoriteSong.trim()).putBoolean("liteWake",liteWake).putBoolean("automaticAI",automaticAI).apply()
        AssistantService.notifySettingsChanged(context)
        if (showMsg) savedMsg = "Saved · API keys encrypted on this phone."
        return true
    }

    fun runTest(provider: String) {
        if (!save(showMsg = false)) return
        testingProvider = provider
        val label = "Gemini"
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
                SwitchRowLight(title="Hybrid Lite · offline wake",
                    description="Say Nova, pause for Speak now, then give your command. Turn off for single-sentence recognition. Requires Nova as the wake word.",
                    checked=liteWake,onCheckedChange={liteWake=it})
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

            SectionCardLight(iconRes=R.drawable.ic_layers,title="Screen navigation") {
                Text("Say “Describe screen” to list controls in the open app. Say “More options” or “Choose 2” within 30 seconds.",color=Ink,fontSize=15.sp)
                Spacer(Modifier.height(8.dp))
                Text("Try “Find button Downloads” then “Tap that one”. Nova checks the list again before tapping. Screen navigation needs Accessibility.",fontSize=13.sp,color=MutedWarm)
                TextButton(onClick={ context.startActivity(Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS)) }) {
                    Text("Accessibility settings",color=RustDark)
                }
            }
            SectionCardLight(iconRes=R.drawable.ic_layers,title="Voice tasks") {
                SwitchRowLight(title="Use WhatsApp Business",description="Use the Business app for WhatsApp chats and drafts. Save to apply.",checked=business,onCheckedChange={business=it})
                HorizontalDivider(color=BorderWarm)
                InlineTextRow(label="Favourite song",sublabel="MetroList track title",value=favoriteSong,onValueChange={favoriteSong=it.take(100)})
                HorizontalDivider(color=BorderWarm)
                Text("Use the exact title shown by MetroList. Say “Play my favourite song”. Enable Notification access to check the track before changing volume.",fontSize=13.sp,color=MutedWarm)
                Text("Say Wait to pause a task, Continue to resume or Stop to discard remaining steps. WhatsApp edits need fresh approval.",fontSize=13.sp,color=MutedWarm)
            }
            SectionCardLight(iconRes = R.drawable.ic_sparkle, title = "AI connection") {
                SwitchRowLight(title="Automatic Gemini fallback",
                    description="Off by default. Say Ask Gemini to send a question. When on, unrecognized speech and typed requests can go to Google. Avoid personal details.",
                    checked=automaticAI,onCheckedChange={automaticAI=it})
                HorizontalDivider(color=BorderWarm)
                KeyRow(
                    label = "Gemini API key",
                    sublabel = "Google AI Studio",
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
                            for (provider in listOf(SettingsStore.PROVIDER_GEMINI)) {
                                val label = "Gemini"
                                try {
                                    val found = client.discover(provider)
                                    if (found.isNotEmpty()) {
                                        googleModels=found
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
                    label = "Model",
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
                        "Gemini handles AI requests. Keep your Google AI Studio key private.",
                        fontSize = 12.5.sp,
                        lineHeight = 17.sp,
                        color = MutedWarm,
                        modifier = Modifier.weight(1f)
                    )
                }
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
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
                            if (testingProvider == SettingsStore.PROVIDER_GEMINI) "Testing…" else "Test Gemini",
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

@Composable
private fun PersonalScreen(refresh:Int,onBack:()->Unit,onRun:(String)->Unit) {
    val c=LocalContext.current
    androidx.activity.compose.BackHandler(onBack=onBack)
    var tab by remember { mutableStateOf("memory") }
    var personalize by remember { mutableStateOf(false) }
    if(personalize) { ProfileScreen(refresh) { personalize=false }; return }
    var draft by remember(tab) { mutableStateOf("") }
    var feedback by remember(tab) { mutableStateOf("") }
    var remove by remember { mutableStateOf<Pair<String,()->Unit>?>(null) }
    val revision=collectFlow(Personal.revision)
    val facts=remember(refresh,revision){runCatching{Personal.entries(c)}.getOrNull()}
    val reminders=remember(refresh,revision){Personal.list(c)}
    val routines=c.getSharedPreferences("nova_routines",0)
    val routineList=remember(refresh,revision){routines.all.toSortedMap()}
    val nicknames=c.getSharedPreferences("voice_aliases",0)
    val names=remember(refresh,revision){nicknames.all.toSortedMap()}
    var enabled by remember(refresh){mutableStateOf(Reminders.enabled(c))}
    val request=rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()){
        enabled=Reminders.enabled(c)
        if(enabled) Reminders.restore(c)
    }
    fun itemRemove(label:String,action:()->Unit) { remove=label to action }
    remove?.let{ (label,action) ->
        androidx.compose.material3.AlertDialog(onDismissRequest={remove=null},title={Text("Remove $label?")},
            text={Text("This deletes the saved item from this phone.")},
            confirmButton={TextButton(onClick={
                feedback=runCatching {action();Personal.changed();"Removed."}.getOrDefault("Unable to remove this item.")
                draft=""
                remove=null
            }){Text("Remove",color=RustDark)}},
            dismissButton={TextButton(onClick={remove=null}){Text("Cancel")}})
    }
    val memory=tab=="memory"
    val timing=tab=="reminders"
    Scaffold(containerColor=Cream,topBar={AviTopBar(brandText="NOVA",leftIcon=R.drawable.ic_arrow_back,onLeft=onBack,rightIcon=null,onRight={})}) { pad ->
        Column(Modifier.fillMaxSize().padding(pad).verticalScroll(rememberScrollState()).padding(horizontal=20.dp,vertical=12.dp),
            verticalArrangement=Arrangement.spacedBy(14.dp)) {
            Text("My Nova",fontSize=36.sp,fontFamily=Serif,color=Ink,fontWeight=FontWeight.Bold)
            Text("Saved on this phone",color=MutedWarm,fontSize=14.sp)
            OutlinedButton(onClick={personalize=true},modifier=Modifier.fillMaxWidth()){Text("Personalize  ·  Style, habits and places",color=RustDark)}
            SegmentedOptions(options=listOf("Memories" to "memory","Reminders" to "reminders","Routines" to "routines"), selected=tab,onSelect={tab=it})
            val sample=when(tab) {
                "memory" -> "Remember my city is Jamshedpur"
                "reminders" -> "Remind me tomorrow at 5 PM to call Rahul"
                else -> "Learn routine study means brightness 45% then volume 20%"
            }
            SectionCardLight(iconRes=if(timing) R.drawable.ic_settings else R.drawable.ic_sparkle,
                title=if(memory) "Save a fact" else if(timing) "New reminder" else "Build a routine") {
                if(timing) {
                    if(!enabled) {
                        Text("Allow Nova to show silent reminders.",color=Ink)
                        TextButton(onClick={
                            if(Build.VERSION.SDK_INT>=33 && !hasPermission(c,Manifest.permission.POST_NOTIFICATIONS))
                                request.launch(Manifest.permission.POST_NOTIFICATIONS)
                            else runCatching { c.startActivity(Intent("android.settings.APP_NOTIFICATION_SETTINGS").putExtra("android.provider.extra.APP_PACKAGE",c.packageName)) }
                        }){Text("Enable notifications")}
                    }
                    if(!Reminders.precise(c)) {
                        Text("Delivery may be late without exact alarm access.",fontSize=13.sp,color=MutedWarm)
                        TextButton(onClick={runCatching {c.startActivity(Intent("android.settings.REQUEST_SCHEDULE_EXACT_ALARM",Uri.parse("package:"+c.packageName)))}.onFailure{feedback="Open Alarms & reminders in Android settings."}}){Text("Allow exact alarms")}
                    }
                }
                Text(if(memory) "Use a label and a value. Avoid passwords and codes." else if(timing) "Try in 10 minutes, daily at 9 AM, or every Friday at 4 PM." else "Join up to five steps with “then”. For voice setup, say “Teach routine study”.",color=MutedWarm,fontSize=13.sp,lineHeight=19.sp)
                androidx.compose.material3.OutlinedTextField(value=draft,onValueChange={draft=it.take(275)},placeholder={Text(sample,fontSize=14.sp)},modifier=Modifier.fillMaxWidth().padding(top=10.dp),shape=RoundedCornerShape(16.dp),maxLines=5)
                Row(verticalAlignment=Alignment.CenterVertically,modifier=Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.SpaceBetween) {
                    TextButton(onClick={draft=sample}){Text("Use example",color=RustDark)}
                    Button(enabled=draft.isNotBlank() && (!timing || enabled),colors=ButtonDefaults.buttonColors(containerColor=Ink),
                        onClick={
                            val cmd=draft.trim()
                            feedback=runCatching {
                                when {
                                    MyNova.teaching() -> "Finish or cancel your voice lesson first."
                                    memory && com.skydive.assistant.brain.PersonalPlan.fact(cmd)!=null -> MyNova.handle(c,cmd) ?: sample
                                    timing && com.skydive.assistant.brain.PersonalPlan.parse(cmd)!=null -> MyNova.handle(c,cmd) ?: sample
                                    tab=="routines" && com.skydive.assistant.brain.LiteCommands.routine(cmd)!=null -> {
                                        CommandSession.run(c,cmd)
                                        AssistantBus.replyText.value
                                    }
                                    else -> "Try “$sample”."
                                }
                            }.getOrDefault("Unable to save this item.")
                            if(feedback.startsWith("Saved") || feedback.startsWith("Reminder #")) draft=""
                        }) {Text("Save",color=Color.White)}
                }
                if(feedback.isNotBlank()) Text(feedback,color=RustDark,fontSize=13.sp)
            }
            SectionCardLight(iconRes=R.drawable.ic_layers,title=if(memory)"Memories" else if(timing)"Upcoming" else "Saved routines") {
                if(memory) {
                    if(facts==null) Text("Unlock this phone to access your memories.",color=MutedWarm)
                    else if(facts.isEmpty()) Text("No saved facts yet.",color=MutedWarm)
                    facts?.forEach { (k,v) ->
                        Text(k.replaceFirstChar{it.uppercase()},fontWeight=FontWeight.Bold,color=Ink)
                        Text(v,color=MutedWarm)
                        Row {
                            TextButton(onClick={draft="Remember my $k is $v";feedback="Edit the value above and save."}){Text("Edit")}
                            TextButton(onClick={itemRemove(k){Personal.write(c,k,null)}}){Text("Forget")}
                        }
                        HorizontalDivider(color=BorderWarm)
                    }
                    if(!facts.isNullOrEmpty()) TextButton(onClick={itemRemove("all saved facts"){Personal.erase(c);CommandSession.clear()}}){Text("Delete all memories",color=RustDark)}
                } else if(timing) {
                    if(reminders.isEmpty()) Text("No upcoming reminders.",color=MutedWarm)
                    reminders.forEach { (id,r) ->
                        Text(r.text,fontWeight=FontWeight.Bold,color=Ink)
                        Text("#$id · "+Personal.label(r),fontSize=13.sp,color=MutedWarm)
                        TextButton(onClick={itemRemove("reminder #$id"){Reminders.remove(c,id)}}){Text("Cancel reminder")}
                        HorizontalDivider(color=BorderWarm)
                    }
                } else {
                    if(routineList.isEmpty()) Text("No routines yet.",color=MutedWarm)
                    routineList.forEach { (k,v) ->
                        Text(k,fontWeight=FontWeight.Bold,color=Ink)
                        Text(v.toString(),color=MutedWarm)
                        Row {
                            TextButton(onClick={onRun(k)}){Text("Run")}
                            TextButton(onClick={draft="Learn routine $k means $v"}){Text("Edit")}
                            TextButton(onClick={itemRemove(k){Profile.forget(c,k);routines.edit().remove(k).apply()}}){Text("Remove")}
                        }
                        HorizontalDivider(color=BorderWarm)
                    }
                }
            }
            if(memory && names.isNotEmpty()) SectionCardLight(iconRes=R.drawable.ic_chat,title="Contact nicknames"){
                names.forEach { (k,v) ->
                    Text("$k · $v",color=Ink)
                    TextButton(onClick={itemRemove(k){nicknames.edit().remove(k).apply()}}){Text("Remove")}
                }
            }
            Spacer(Modifier.height(12.dp))
        }
    }
}

@Composable
private fun NearbyCard(refresh:Int) {
    val c=LocalContext.current
    if(!Places.enabled(c)) return
    var nearby by remember(refresh){mutableStateOf("")}
    val activity=c as? ComponentActivity
    DisposableEffect(refresh) {
        var signal:android.os.CancellationSignal?=null
        fun start() {
            signal?.cancel()
            if(hasPermission(c,Manifest.permission.ACCESS_FINE_LOCATION)) {
                signal=Places.check(c){fix,error ->
                    nearby=if(fix==null) error else runCatching { Places.near(c,fix).joinToString("\n") }.getOrDefault("Cannot read places.")
                }
            } else nearby="Place reminders paused · precise location unavailable."
        }
        val observer=LifecycleEventObserver{_,event->
            if(event==Lifecycle.Event.ON_PAUSE){signal?.cancel();nearby=""}
        }
        activity?.lifecycle?.addObserver(observer)
        if(activity?.lifecycle?.currentState==Lifecycle.State.RESUMED) start()
        onDispose { signal?.cancel();activity?.lifecycle?.removeObserver(observer) }
    }
    if(nearby.isNotBlank()) Text(nearby,color=RustDark,fontSize=15.sp)
}

@Composable
private fun ProfileScreen(refresh:Int,onBack:()->Unit) {
    androidx.activity.compose.BackHandler(onBack=onBack)
    val c=LocalContext.current
    val revision=collectFlow(Personal.revision)
    val style=remember(revision){Profile.style(c)}
    val enabled=remember(revision){Profile.learning(c)}
    val briefing=remember(refresh,revision){Personal.list(c).firstOrNull { it.second.briefing }}
    var message by remember { mutableStateOf("") }
    var slot by remember { mutableStateOf("Home") }
    var note by remember(slot) { mutableStateOf("") }
    var status by remember(slot) { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    var signal by remember { mutableStateOf<android.os.CancellationSignal?>(null) }
    val activity=c as? ComponentActivity
    DisposableEffect(activity) {
        val observer=LifecycleEventObserver{_,event ->
            if(event==Lifecycle.Event.ON_PAUSE && busy){signal?.cancel();busy=false;status="Location check cancelled."}
        }
        activity?.lifecycle?.addObserver(observer)
        onDispose { signal?.cancel();activity?.lifecycle?.removeObserver(observer) }
    }
    val permission=rememberLauncherForActivityResult(ActivityResultContracts.RequestMultiplePermissions()){
        status=if(it[Manifest.permission.ACCESS_FINE_LOCATION]==true) "Tap Save here to capture this location." else "Precise location is needed to save a place."
    }
    Scaffold(containerColor=Cream,topBar={AviTopBar(brandText="NOVA",leftIcon=R.drawable.ic_arrow_back,onLeft=onBack,rightIcon=null,onRight={})}) { pad ->
        Column(Modifier.fillMaxSize().padding(pad).verticalScroll(rememberScrollState()).padding(18.dp),
            verticalArrangement=Arrangement.spacedBy(14.dp)){
            Text("Personalize",fontSize=36.sp,fontFamily=Serif,color=Ink)
            SectionCardLight(iconRes=R.drawable.ic_sparkle,title="Reply style") {
                SegmentedOptions(Profile.styles.map { it to it },style,{
                    Profile.prefs(c).edit().putString("style",it).apply()
                    Personal.changed()
                })
                Text(Profile.instruction(style)+" Applies to Gemini and your briefing. Replies stay silent.",color=MutedWarm,fontSize=13.sp,modifier=Modifier.padding(top=10.dp))
            }
            SectionCardLight(iconRes=R.drawable.ic_clock,title="Daily briefing") {
                Text("Battery, today’s reminders and an optional routine suggestion. Allow notifications in My Nova → Reminders.",color=MutedWarm,fontSize=13.sp)
                if(briefing==null) {
                    TextButton(onClick={
                        android.app.TimePickerDialog(c,{_,h,m->
                            message=runCatching { Profile.schedule(c,"$h:"+m.toString().padStart(2,'0')) }.getOrDefault("Could not schedule.")
                        },8,0,false).show()
                    }){Text("Choose daily time",color=RustDark)}
                } else {
                    Text("Next · "+Personal.label(briefing.second),color=Ink)
                    TextButton(onClick={ Reminders.remove(c,briefing.first);message="Schedule off." }){Text("Cancel briefing")}
                }
                if(message.isNotBlank() && briefing==null) Text(message,color=RustDark)
            }
            SectionCardLight(iconRes=R.drawable.ic_layers,title="Habit suggestions") {
                SwitchRowLight("Learn my routines","Count requests for saved routines by time of day on this phone. Turning this off clears counts.",enabled,{Profile.enable(c,it)})
                if(enabled) {
                    val suggestion=remember(revision,refresh){Profile.suggestion(c)}
                    Text(suggestion?.let{"Try “Run routine $it”."} ?: "After three requests in the same part of the day, Nova can suggest a routine. Nothing runs automatically.",color=MutedWarm,fontSize=13.sp)
                    TextButton(onClick={Profile.reset(c)}){Text("Reset counts")}
                }
            }
            SectionCardLight(iconRes=R.drawable.ic_chat,title="Conversation memory") {
                Text("Say “Save conversation as revision” after a Gemini answer. Nova saves a short excerpt in Memories. Say “Recall chat revision” to read it. Saved excerpts are excluded from future Gemini requests.",color=MutedWarm,fontSize=14.sp)
                Text("The last five Gemini exchanges can be included in new questions during this session. Clear the chat on Home to reset this context.",color=MutedWarm,fontSize=13.sp,modifier=Modifier.padding(top=10.dp))
            }
            SectionCardLight(iconRes=R.drawable.ic_layers,title="Place reminders") {
                Text("Save a reminder where you are. When you return to Nova Home within about 250 m, the note appears there. Checks use precise location only while Home is visible. Remove all places to stop checks.",color=MutedWarm,fontSize=13.sp)
                Spacer(Modifier.height(10.dp))
                SegmentedOptions(Places.keys.map{it to it},slot,{if(!busy)slot=it})
                val current=remember(slot,revision){runCatching { Places.read(c,slot) }.getOrNull()}
                if(current!=null) {
                    Text(current.note,color=Ink,modifier=Modifier.padding(top=10.dp))
                    TextButton(onClick={Places.put(c,slot,null);status="Removed."}){Text("Remove this place")}
                } else {
                    androidx.compose.material3.OutlinedTextField(value=note,onValueChange={note=it.take(120)},label={Text("Reminder at this place")},enabled=!busy,modifier=Modifier.fillMaxWidth())
                    Button(enabled=!busy && note.isNotBlank(),colors=ButtonDefaults.buttonColors(containerColor=Ink),onClick={
                        if(com.skydive.assistant.brain.PersonalPlan.sensitive(note)) status="Avoid passwords and codes."
                        else if(!hasPermission(c,Manifest.permission.ACCESS_FINE_LOCATION))
                            permission.launch(arrayOf(Manifest.permission.ACCESS_COARSE_LOCATION,Manifest.permission.ACCESS_FINE_LOCATION))
                        else {
                            busy=true
                            status=""
                            signal=Places.check(c){fix,error->
                                busy=false
                                status=if(fix==null) error else runCatching {
                                    Places.put(c,slot,Places.Place(fix.latitude,fix.longitude,note.trim()))
                                    note=""
                                    "Saved here."
                                }.getOrDefault("Unable to save this place.")
                            }
                        }
                    }){Text(if(busy)"Checking location…" else "Save here",color=Color.White)}
                }
                if(status.isNotBlank()) Text(status,color=RustDark,fontSize=13.sp)
            }
        }
    }
}

@Composable
private fun NovaTools(entry:ToolDesk.Entry){
    val c=LocalContext.current
    val request=entry.request
    val mode=request.mode
    val scope=rememberCoroutineScope()
    val scroll=rememberScrollState()
    var input by remember {mutableStateOf(request.value.take(16000))}
    var amount by remember{mutableStateOf(request.extra)}
    var recipient by remember{mutableStateOf("")}
    var busy by remember{mutableStateOf(false)}
    var status by remember{mutableStateOf(if(request.capture && entry.image==null) "Screen unavailable. Choose a saved screenshot." else "")}
    var answer by remember{mutableStateOf(DeskAi.Result(""))}
    var confirm by remember{mutableStateOf(false)}
    var provider by remember {mutableStateOf(request.provider.ifBlank{when(mode){
        Mode.RIDES -> "Rapido"
        Mode.FOOD -> "Swiggy"
        Mode.TRANSLATE -> "Hindi"
        else -> "Friendly"
    }})}
    var hindi by remember{mutableStateOf(mode==Mode.TRANSLATE && provider=="English")}
    val scan=mode in setOf(Mode.SCAN,Mode.TRANSLATE,Mode.CAMERA,Mode.SUMMARY,Mode.FORM)
    val web=mode==Mode.RESEARCH || mode==Mode.COMPARE
    val ai=web || mode==Mode.SUMMARY || mode==Mode.WRITE || mode==Mode.FORM
    val clipboard=c.getSystemService(android.content.ClipboardManager::class.java)
    fun copy(text:String){
        clipboard?.setPrimaryClip(android.content.ClipData.newPlainText("Nova",text))
        status="Copied. Paste where needed."
    }
    fun launchIntent(intent:Intent){
        status=try{c.startActivity(intent);"Request opened. Review the details in the other app."}
        catch(_:Exception){"No compatible app opened. Check that the app is installed."}
    }
    fun view(link:String)=launchIntent(Intent(Intent.ACTION_VIEW,Uri.parse(link)))
    fun execute(label:String,operation:suspend ()->Unit) {
        if(busy) return
        busy=true
        status=label
        answer=DeskAi.Result("")
        scope.launch {
            try {
                operation()
                if(status==label) status=""
            } catch(e:kotlinx.coroutines.CancellationException){throw e}
            catch(_:Exception){status="Unable to complete this step. Check your input, permissions and network."}
            finally {busy=false}
        }
    }
    fun load(uri:Uri?,b:android.graphics.Bitmap?) {
        if(uri==null && b==null) return
        execute("Reading on this phone…"){
            val text=LocalVision.scan(c,uri,b,hindi,mode==Mode.CAMERA)
            if(mode==Mode.CAMERA) answer=DeskAi.Result(text)
            else {
                input=text
                status=if(text.isBlank()) "No text detected. Switch script or choose a clearer image." else "Extracted "+text.length+" characters. Check for OCR errors."
            }
        }
    }
    val open=rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()){ uri->if(uri!=null)load(uri,null)}
    val camera=rememberLauncherForActivityResult(ActivityResultContracts.TakePicturePreview()){ b->if(b!=null)load(null,b)}
    fun startCamera(){runCatching{camera.launch(null)}.onFailure{status="No compatible camera."}}
    val permission=rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()){
        if(it) startCamera() else status="Camera permission declined. Choose an image instead."
    }
    LaunchedEffect(entry){if(entry.image!=null)load(null,entry.image)}
    DisposableEffect(mode) {
        val window=(c as? ComponentActivity)?.window
        val secure=mode==Mode.PAY || mode==Mode.FORM
        val flag=android.view.WindowManager.LayoutParams.FLAG_SECURE
        val already=((window?.attributes?.flags ?: 0) and flag)!=0
        if(secure) window?.addFlags(flag)
        onDispose {if(secure && !already) window?.clearFlags(flag)}
    }
    androidx.activity.compose.BackHandler { ToolDesk.close() }
    if(confirm) androidx.compose.material3.AlertDialog(onDismissRequest={confirm=false},
        title={Text("Review UPI request")},
        text={Text("₹"+ToolsPlan.amount(amount)+"\n"+recipient.trim()+"\n"+input.trim()+"\n\nCheck the verified name in your UPI app. Nova cannot verify this ID or confirm payment.")},
        confirmButton={TextButton(onClick={
            confirm=false
            val uri=Uri.Builder().scheme("upi").authority("pay")
                .appendQueryParameter("pa",input.trim()).appendQueryParameter("pn",recipient.trim())
                .appendQueryParameter("am",ToolsPlan.amount(amount)).appendQueryParameter("cu","INR")
                .appendQueryParameter("tr",java.util.UUID.randomUUID().toString().replace("-","")).build()
            launchIntent(Intent.createChooser(Intent(Intent.ACTION_VIEW,uri),"Choose UPI app"))
        }){Text("Choose UPI app")}},dismissButton={TextButton(onClick={confirm=false}){Text("Cancel")}})
    Scaffold(containerColor=Cream,topBar={AviTopBar(brandText="NOVA",leftIcon=R.drawable.ic_arrow_back,onLeft={ToolDesk.close()},rightIcon=null,onRight={})}) { pad->
        Column(Modifier.fillMaxSize().padding(pad).verticalScroll(scroll).padding(18.dp),verticalArrangement=Arrangement.spacedBy(10.dp)){
            Text("Nova Tools",color=Ink,fontFamily=Serif,fontSize=34.sp)
            Mode.values().toList().chunked(3).forEach { group->
                SegmentedOptions(group.map{it.title to it.name},mode.name,{if(it!=mode.name && !busy) ToolDesk.current.value=ToolDesk.Entry(ToolsPlan.Request(Mode.valueOf(it)))})
            }
            SectionCardLight(iconRes=R.drawable.ic_layers,title=mode.title) {
                Text(when(mode){
                    Mode.RIDES -> "Copy your destination and open the ride app. Select an empty destination box and say “Paste destination” within two minutes, or paste manually. Check pickup, fare and destination."
                    Mode.FOOD -> "Focus an empty search box and say “Paste dish” within two minutes, or paste manually. Review the restaurant, items and delivery address yourself."
                    Mode.NEAR -> "Search for services around you in Maps."
                    Mode.PAY -> "Prepare a request only. Use a known UPI ID. Never enter a UPI PIN or one-time code in Nova."
                    Mode.COMPARE -> "Compare models and listed prices in India. Check the exact variant, seller and final price."
                    Mode.SCAN -> "Read a screenshot, photo, TXT or the first five pages of a PDF. Up to 16,000 characters."
                    Mode.TRANSLATE -> "English ↔ Hindi on this phone. First use downloads a language model. Check names and numbers."
                    Mode.CAMERA -> "Identify likely objects from a camera preview or chosen image on your phone. Labels are estimates."
                    Mode.SUMMARY -> "Use a public HTTPS page, pasted text or a file. PDF scanning covers at most five pages and 16,000 characters."
                    Mode.RESEARCH -> "Ask a question and review the linked web sources."
                    Mode.WRITE -> "Paste a message to draft a reply. Nothing is sent to your contact."
                    Mode.FORM -> "Scan a blank form or paste a field label. Remove all personal data before asking Gemini. Write your answer below and copy it yourself."
                },color=MutedWarm,fontSize=14.sp)
                Spacer(Modifier.height(8.dp))
                val choices=when(mode){
                    Mode.RIDES->listOf("Rapido","Uber")
                    Mode.FOOD->listOf("Swiggy","Zomato")
                    Mode.TRANSLATE->listOf("Hindi","English")
                    Mode.WRITE->listOf("Friendly","Formal","Short")
                    else->emptyList()
                }
                if(choices.isNotEmpty()){
                    if(mode==Mode.TRANSLATE) Text("Translate into",color=Ink)
                    SegmentedOptions(choices.map{it to it},provider,{if(!busy){provider=it;answer=DeskAi.Result("");if(mode==Mode.TRANSLATE)hindi=it=="English"}})
                }
                if(scan) {
                    if(mode!=Mode.CAMERA){
                        Text("Source text",color=Ink,modifier=Modifier.padding(top=8.dp))
                        SegmentedOptions(listOf("English" to "en","हिन्दी" to "hi"),if(hindi)"hi" else "en",{hindi=it=="hi"})
                    }
                    Row {
                        TextButton(enabled=!busy,onClick={runCatching{open.launch(if(mode==Mode.CAMERA) arrayOf("image/*") else arrayOf("image/*","application/pdf","text/plain"))}.onFailure{status="File picker unavailable."}}){Text("Choose file")}
                        TextButton(enabled=!busy,onClick={if(hasPermission(c,Manifest.permission.CAMERA)) startCamera() else permission.launch(Manifest.permission.CAMERA)}){Text("Camera")}
                        if(entry.image!=null) TextButton(enabled=!busy,onClick={load(null,entry.image)}){Text("Rescan")}
                    }
                }
                if(mode!=Mode.CAMERA){
                    androidx.compose.material3.OutlinedTextField(value=input,onValueChange={
                        input=it.take(if(mode==Mode.PAY) 192 else 16000);answer=DeskAi.Result("");status=""
                    },label={Text(when(mode){
                        Mode.RIDES->"Destination"
                        Mode.FOOD->"Dish or restaurant"
                        Mode.NEAR->"Service or place"
                        Mode.PAY->"Recipient UPI ID"
                        Mode.COMPARE->"Product or models"
                        Mode.FORM->"Field instructions"
                        Mode.RESEARCH->"Question"
                        else->"Text"
                    })},enabled=!busy,modifier=Modifier.fillMaxWidth(),maxLines=7)
                    if(mode!=Mode.PAY) Row {
                        TextButton(enabled=!busy,onClick={
                            val t=clipboard?.primaryClip?.takeIf{it.itemCount>0}?.getItemAt(0)?.text?.toString().orEmpty()
                            if(t.isBlank())status="No plain text available." else {input=t.take(16000);answer=DeskAi.Result("");status=""}
                        }){Text("Paste")}
                        TextButton(enabled=!busy && input.isNotBlank(),onClick={copy(input)}){Text("Copy")}
                        TextButton(enabled=!busy,onClick={input="";status="";answer=DeskAi.Result("")}){Text("Clear")}
                    }
                }
                when(mode) {
                    Mode.RIDES,Mode.FOOD -> {
                        Button(enabled=input.isNotBlank(),onClick={
                            val pkg=when(provider){"Rapido"->"com.rapido.passenger";"Uber"->"com.ubercab";"Swiggy"->"in.swiggy.android";else->"com.application.zomato"}
                            val intent=c.packageManager.getLaunchIntentForPackage(pkg)
                            if(intent==null) status="$provider unavailable. Check installation."
                            else {
                                copy(input.trim())
                                ToolDesk.remember(pkg,input.trim(),mode==Mode.RIDES)
                                launchIntent(intent)
                            }
                        }){Text("Copy and open $provider")}
                    }
                    Mode.PAY -> {
                        androidx.compose.material3.OutlinedTextField(recipient,{recipient=it.take(60)},label={Text("Recipient name")},singleLine=true,modifier=Modifier.fillMaxWidth())
                        androidx.compose.material3.OutlinedTextField(amount,{amount=it.take(12)},label={Text("Amount in ₹")},singleLine=true,modifier=Modifier.fillMaxWidth())
                        Button(onClick={
                            when{
                                !ToolsPlan.vpa(input)->status="Check the UPI ID format."
                                recipient.isBlank()->status="Enter a recipient name."
                                ToolsPlan.amount(amount)==null->status="Use a positive amount, up to two decimals, without commas."
                                else->confirm=true
                            }
                        }){Text("Review request")}
                    }
                    Mode.TRANSLATE -> Button(enabled=!busy && input.isNotBlank(),onClick={
                        execute("Preparing offline translation…"){answer=DeskAi.Result(LocalVision.translate(input,provider=="Hindi"))}
                    }){Text("Translate to $provider")}
                    Mode.SUMMARY -> if(!input.trim().startsWith("https://")) OutlinedButton(enabled=!busy && input.isNotBlank(),
                        onClick={answer=DeskAi.Result(ToolsPlan.localSummary(input))}){Text("Extract highlights offline")}
                    else -> Unit
                }
                if(mode==Mode.NEAR || mode==Mode.RIDES || mode==Mode.FOOD)
                    OutlinedButton(enabled=input.isNotBlank(),onClick={view("geo:0,0?q="+Uri.encode(input.trim()+if(mode==Mode.NEAR)" near me" else ""))}){Text("Check in Maps")}
                if(web) OutlinedButton(enabled=input.isNotBlank(),onClick={
                    view("https://www.google.com/search?q="+Uri.encode(input.trim()+if(mode==Mode.COMPARE)" India price" else ""))
                }){Text("Search in browser")}
                if(ai){
                    Text("Gemini receives the field above when you tap below. Search and AI usage may count toward your quota or incur charges.",fontSize=13.sp,color=MutedWarm)
                    Button(enabled=input.isNotBlank() && !busy,onClick={
                        execute("Waiting for Gemini…"){
                            answer=DeskAi.request(SettingsStore.load(c),mode,input.trim(),provider)
                        }
                    },colors=ButtonDefaults.buttonColors(containerColor=Ink)){
                        Text(if(web)"Search with Gemini" else "Ask Gemini",color=Color.White)
                    }
                }
                if(status.isNotBlank()) Text(status,color=RustDark,modifier=Modifier.padding(top=8.dp))
            }
            if(answer.text.isNotBlank()) SectionCardLight(iconRes=R.drawable.ic_sparkle,title="Result") {
                androidx.compose.foundation.text.selection.SelectionContainer {Text(answer.text,color=Ink)}
                TextButton(onClick={copy(answer.text)}){Text("Copy result")}
                answer.links.forEachIndexed { i,link->
                    TextButton(onClick={view(link.second)}){Text((i+1).toString()+". "+link.first)}
                }
                if(answer.suggestions.isNotBlank()) androidx.compose.runtime.key(answer.suggestions) {
                    androidx.compose.ui.viewinterop.AndroidView(factory={ctx->
                        android.webkit.WebView(ctx).apply{
                            settings.allowFileAccess=false
                            settings.allowContentAccess=false
                            settings.javaScriptEnabled=false
                            webViewClient=object:android.webkit.WebViewClient(){
                                override fun shouldOverrideUrlLoading(v:android.webkit.WebView?,r:android.webkit.WebResourceRequest?):Boolean {
                                    if(r?.url?.scheme=="https") view(r.url.toString())
                                    return true
                                }
                            }
                            loadDataWithBaseURL("https://www.google.com",answer.suggestions,"text/html","UTF-8",null)
                        }
                    },modifier=Modifier.fillMaxWidth().height(130.dp))
                }
            }
            if(mode==Mode.WRITE || mode==Mode.FORM) SectionCardLight(iconRes=R.drawable.ic_chat,title="Writing help") {
                var draft by remember { mutableStateOf("") }
                androidx.compose.material3.OutlinedTextField(draft,{draft=it.take(4000)},label={Text("Your draft")},modifier=Modifier.fillMaxWidth(),maxLines=6)
                if(answer.success) TextButton(onClick={draft=answer.text}){Text("Edit result")}
                TextButton(enabled=draft.isNotBlank(),onClick={copy(draft)}){Text("Copy draft")}
                if(mode==Mode.WRITE) {
                    Text("Optional Nova Keyboard · Select editable text, preview it, then ask Gemini. Move the cursor before inserting. Only enable a keyboard you trust.",color=MutedWarm,fontSize=13.sp)
                    TextButton(onClick={launchIntent(Intent(Settings.ACTION_INPUT_METHOD_SETTINGS))}){Text("Keyboard settings")}
                    TextButton(onClick={c.getSystemService(android.view.inputmethod.InputMethodManager::class.java)?.showInputMethodPicker()}){Text("Switch keyboard")}
                }
            }
            Spacer(Modifier.height(16.dp))
        }
    }
}

@Composable
private fun HealthScreen(onBack:()->Unit){
    val c=LocalContext.current
    val scope=rememberCoroutineScope()
    val prefs=SettingsStore.prefs(c)
    val engine=collectFlow(AssistantBus.engine)
    val times=collectFlow(CommandSession.timings)
    var eco by remember {mutableStateOf(prefs.getBoolean("eco",false))}
    var password by remember {mutableStateOf("")}
    var busy by remember {mutableStateOf(false)}
    var result by remember {mutableStateOf("")}
    var revision by remember {mutableStateOf(0)}
    var selected by remember {mutableStateOf<android.net.Uri?>(null)}
    fun transfer(uri:android.net.Uri,restore:Boolean){
        val pass=password
        if(pass.length<12 || busy){result="Enter your passphrase and choose the file again.";return}
        busy=true
        password=""
        result="Working…"
        scope.launch {
            try {
                result=withContext(Dispatchers.IO) {
                    if(restore){
                        val bytes=requireNotNull(c.contentResolver.openInputStream(uri)).use { input ->
                            val sink=java.io.ByteArrayOutputStream()
                            val buf=ByteArray(8192)
                            while(true){
                                val n=input.read(buf)
                                if(n<0) break
                                require(sink.size()+n<=BackupEnvelope.LIMIT)
                                sink.write(buf,0,n)
                            }
                            sink.toByteArray()
                        }
                        val count=NovaBackup.restore(c,BackupEnvelope.open(pass,bytes))
                        "Restored settings and added $count memories."
                    } else {
                        val data=BackupEnvelope.seal(pass,NovaBackup.snapshot(c))
                        requireNotNull(c.contentResolver.openOutputStream(uri,"wt")).use {it.write(data)}
                        "Encrypted backup saved."
                    }
                }
                if(restore){eco=prefs.getBoolean("eco",false);AssistantService.notifySettingsChanged(c)}
            } catch(e:Exception){
                result=if(restore)"Check the file, passphrase and 100-memory limit." else "Could not save. Try another folder."
            } finally {busy=false}
        }
    }
    val create=rememberLauncherForActivityResult(ActivityResultContracts.CreateDocument("application/octet-stream")){it?.let {uri->transfer(uri,false)}}
    val pick=rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()){selected=it}
    androidx.activity.compose.BackHandler {if(!busy)onBack()}
    selected?.let {uri->
        androidx.compose.material3.AlertDialog(onDismissRequest={selected=null},title={Text("Restore this backup?")},
            text={Text("Replace language, follow-up time and Eco mode. Existing memories win if names match.")},
            confirmButton={TextButton(onClick={selected=null;transfer(uri,true)}){Text("Restore")}},
            dismissButton={TextButton(onClick={selected=null}){Text("Cancel")}})
    }
    Scaffold(containerColor=Cream,topBar={AviTopBar(brandText="NOVA",leftIcon=R.drawable.ic_arrow_back,onLeft={if(!busy)onBack()},rightIcon=null,onRight={})}) { pad ->
        Column(Modifier.fillMaxSize().padding(pad).verticalScroll(rememberScrollState()).padding(18.dp),
            verticalArrangement=Arrangement.spacedBy(14.dp)){
            Text("Listener health",fontSize=36.sp,fontFamily=Serif,color=Ink)
            SectionCardLight(iconRes=R.drawable.ic_mic_outline,title="This session"){
                Text(engine.ifBlank {"Listener off"},color=RustDark)
                val report=remember(revision,engine){
                    val info=android.app.ActivityManager.MemoryInfo()
                    c.getSystemService(android.app.ActivityManager::class.java)?.getMemoryInfo(info)
                    val heap=Runtime.getRuntime().run {(totalMemory()-freeMemory())/1048576}
                    val ready=if(Health.readyMs==0L) "—" else "${Health.readyMs} ms"
                    val battery=c.getSystemService(android.os.BatteryManager::class.java)?.getIntProperty(4)
                    "Offline wakes  ${Health.wakes}   ·   Retries  ${Health.retries}\nWake to ready  $ready\nSpeech starts  ${Health.starts}   ·   Errors  ${Health.errors}\nLast error  ${Health.lastError.takeIf{it!=0}?:"—"}\nBattery  ${battery?.takeIf{it in 0..100}?:"—"}%   ·   Java heap  $heap MiB\nPhone available  ${info.availMem/1048576} MiB"
                }
                Text(report,color=Ink,lineHeight=24.sp)
                Row {
                    TextButton(onClick={revision++}){Text("Refresh",color=RustDark)}
                    TextButton(onClick={Health.reset();revision++}){Text("Reset counts",color=RustDark)}
                }
                times.take(3).forEach {Text(it,color=MutedWarm)}
            }
            SectionCardLight(iconRes=R.drawable.ic_layers,title="Phone controls"){
                SwitchRowLight("Eco mode","Limit normal follow-ups to 8 seconds and skip blur on new panels.",eco,{
                    eco=it;prefs.edit().putBoolean("eco",it).apply()
                })
                Text("For one-tap listening, edit Quick Settings and drag Nova into your active tiles.",color=MutedWarm)
            }
            SectionCardLight(iconRes=R.drawable.ic_settings,title="Encrypted backup"){
                Text("Includes memories, language, follow-up time and Eco mode only. Keep the passphrase safe. It cannot be recovered.",color=MutedWarm)
                InlineTextRow("Passphrase","12–256 characters",password,{if(!busy && it.length<=256) password=it},true)
                Row{
                    OutlinedButton(enabled=!busy && password.length>=12,onClick={create.launch("Nova.nova")}){Text("Save file")}
                    Spacer(Modifier.width(10.dp))
                    OutlinedButton(enabled=!busy && password.length>=12,onClick={pick.launch(arrayOf("*/*"))}){Text("Restore")}
                }
                if(result.isNotBlank()) Text(result,color=RustDark)
            }
        }
    }
}
