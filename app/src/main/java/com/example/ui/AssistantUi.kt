package com.example.ui

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.speech.RecognizerIntent
import android.widget.Toast
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.animation.*
import androidx.compose.animation.core.*
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.*
import androidx.compose.material.icons.outlined.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.platform.LocalSoftwareKeyboardController
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.example.R
import com.example.BuildConfig
import com.example.data.ChatMessage
import com.example.data.Note
import com.example.data.Task
import java.text.SimpleDateFormat
import java.util.*
import kotlinx.coroutines.launch

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun AssistantScreen(
    viewModel: AssistantViewModel,
    modifier: Modifier = Modifier
) {
    val context = LocalContext.current
    val tasks by viewModel.tasks.collectAsStateWithLifecycle()
    val notes by viewModel.notes.collectAsStateWithLifecycle()
    val chatHistory by viewModel.chatHistory.collectAsStateWithLifecycle()
    val isApiLoading = viewModel.isAssistantLoading

    var selectedTab by remember { mutableStateOf(AssistantTab.DASHBOARD) }

    // Init custom dual-way voice assistant manager
    val voiceManager = remember { AssistantVoiceManager(context) }
    DisposableEffect(Unit) {
        onDispose {
            voiceManager.shutdown()
        }
    }

    var isVoicePortalActive by remember { mutableStateOf(false) }
    var userVoiceQuery by remember { mutableStateOf("") }
    var auraVoiceResponse by remember { mutableStateOf("") }
    var voiceStatusStr by remember { mutableStateOf("Tap the microphone or tap below to say a command.") }
    var isVoiceProcessing by remember { mutableStateOf(false) }
    val scope = rememberCoroutineScope()

    val globalVoiceLauncher = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.StartActivityForResult()
    ) { result ->
        if (result.resultCode == Activity.RESULT_OK) {
            val spokenText = result.data?.getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS)?.firstOrNull()
            if (!spokenText.isNullOrBlank()) {
                userVoiceQuery = spokenText
                voiceStatusStr = "AURA is thinking..."
                isVoiceProcessing = true
                scope.launch {
                    val response = viewModel.executeVoiceQuery(spokenText)
                    auraVoiceResponse = response
                    voiceStatusStr = "AURA speaking response..."
                    isVoiceProcessing = false
                    voiceManager.speak(response) {
                        voiceStatusStr = "Command complete. Say another command!"
                    }
                }
            }
        } else {
            isVoiceProcessing = false
            voiceStatusStr = "Voice request canceled or not heard."
        }
    }

    val triggerVoiceCommandPass = {
        try {
            voiceManager.stop()
            userVoiceQuery = ""
            auraVoiceResponse = ""
            val intent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
                putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
                putExtra(RecognizerIntent.EXTRA_PROMPT, "Say a command to AURA assistant...")
            }
            globalVoiceLauncher.launch(intent)
            isVoicePortalActive = true
            voiceStatusStr = "AURA is listening..."
        } catch (e: Exception) {
            Toast.makeText(context, "Voice command interface not fully loaded.", Toast.LENGTH_SHORT).show()
        }
    }

    // Observers for action toasts when database values change
    var lastTaskCount by remember { mutableStateOf(-1) }
    var lastNoteCount by remember { mutableStateOf(-1) }

    LaunchedEffect(tasks.size) {
        if (lastTaskCount != -1 && tasks.size > lastTaskCount) {
            Toast.makeText(context, "Task created successfully!", Toast.LENGTH_SHORT).show()
        }
        lastTaskCount = tasks.size
    }

    LaunchedEffect(notes.size) {
        if (lastNoteCount != -1 && notes.size > lastNoteCount) {
            Toast.makeText(context, "Note recorded successfully!", Toast.LENGTH_SHORT).show()
        }
        lastNoteCount = notes.size
    }

    Scaffold(
        topBar = {
            CenterAlignedTopAppBar(
                title = {
                    Row(
                        modifier = Modifier.padding(horizontal = 4.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Icon(
                            imageVector = Icons.Filled.AutoAwesome,
                            contentDescription = "Assistant logo",
                            tint = MaterialTheme.colorScheme.primary,
                            modifier = Modifier.size(24.dp)
                        )
                        Spacer(modifier = Modifier.width(8.dp))
                        Text(
                            text = "AURA",
                            fontWeight = FontWeight.Bold,
                            letterSpacing = 1.2.sp
                        )
                    }
                },
                navigationIcon = {
                    IconButton(onClick = {
                        Toast.makeText(context, "AURA Assistant active and listening.", Toast.LENGTH_SHORT).show()
                    }) {
                        Icon(
                            imageVector = Icons.Default.Assistant,
                            contentDescription = "Status info"
                        )
                    }
                },
                actions = {
                    // Universal Glowing Dynamic Voice Command Portal action
                    IconButton(
                        onClick = { triggerVoiceCommandPass() },
                        modifier = Modifier.testTag("global_voice_button")
                    ) {
                        Icon(
                            imageVector = Icons.Filled.Mic,
                            contentDescription = "Activate AURA Voice Command Control",
                            tint = MaterialTheme.colorScheme.primary,
                            modifier = Modifier.size(24.dp)
                        )
                    }
                    Spacer(modifier = Modifier.width(4.dp))
                    if (selectedTab == AssistantTab.CHAT) {
                        IconButton(onClick = { viewModel.clearChatHistory() }) {
                            Icon(
                                imageVector = Icons.Default.DeleteOutline,
                                contentDescription = "Clear conversation history"
                            )
                        }
                    } else if (selectedTab == AssistantTab.DASHBOARD) {
                        IconButton(onClick = {
                            val keyStatus = if (BuildConfig.GEMINI_API_KEY.isNotEmpty() && BuildConfig.GEMINI_API_KEY != "MY_GEMINI_API_KEY") {
                                "Connected to Gemini Cloud!"
                            } else {
                                "API Key missing. Enter key in AI Studio secrets panel."
                            }
                            Toast.makeText(context, keyStatus, Toast.LENGTH_LONG).show()
                        }) {
                            Icon(
                                imageVector = if (BuildConfig.GEMINI_API_KEY.isNotEmpty() && BuildConfig.GEMINI_API_KEY != "MY_GEMINI_API_KEY") {
                                    Icons.Default.CloudQueue
                                } else {
                                    Icons.Default.CloudOff
                                },
                                contentDescription = "API Status"
                            )
                        }
                    }
                },
                colors = TopAppBarDefaults.centerAlignedTopAppBarColors(
                    containerColor = MaterialTheme.colorScheme.background
                )
            )
        },
        bottomBar = {
            AssistantBottomBar(
                selectedTab = selectedTab,
                onTabSelected = { selectedTab = it }
            )
        },
        modifier = modifier.fillMaxSize()
    ) { innerPadding ->
        Box(
            modifier = Modifier
                .padding(innerPadding)
                .fillMaxSize()
                .background(
                    Brush.verticalGradient(
                        colors = listOf(
                            MaterialTheme.colorScheme.background,
                            MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.2f)
                        )
                    )
                )
        ) {
            AnimatedContent(
                targetState = selectedTab,
                transitionSpec = {
                    (fadeIn(animationSpec = tween(220, delayMillis = 90)) +
                            scaleIn(initialScale = 0.92f, animationSpec = tween(220, delayMillis = 90)))
                        .togetherWith(fadeOut(animationSpec = tween(90)))
                },
                label = "TabTransition"
            ) { targetTab ->
                when (targetTab) {
                    AssistantTab.DASHBOARD -> DashboardView(
                        tasks = tasks,
                        notes = notes,
                        chatHistory = chatHistory,
                        onNavigateToTab = { selectedTab = it },
                        onStartVoiceCommand = { triggerVoiceCommandPass() },
                        viewModel = viewModel
                    )
                    AssistantTab.CHAT -> ChatView(
                        chatHistory = chatHistory,
                        isLoading = isApiLoading,
                        viewModel = viewModel
                    )
                    AssistantTab.PLANNER -> PlannerView(
                        tasks = tasks,
                        notes = notes,
                        viewModel = viewModel
                    )
                }
            }

            // GORGEOUS SLIDE-UP VOICE OVERLAY
            AnimatedVisibility(
                visible = isVoicePortalActive,
                enter = slideInVertically(
                    initialOffsetY = { it },
                    animationSpec = spring(dampingRatio = 0.82f, stiffness = Spring.StiffnessLow)
                ) + fadeIn(),
                exit = slideOutVertically(
                    targetOffsetY = { it },
                    animationSpec = spring(dampingRatio = 0.82f, stiffness = Spring.StiffnessLow)
                ) + fadeOut(),
                modifier = Modifier.align(Alignment.BottomCenter)
            ) {
                AuraVoicePortalOverlay(
                    statusText = voiceStatusStr,
                    userQuery = userVoiceQuery,
                    auraReply = auraVoiceResponse,
                    isProcessing = isVoiceProcessing,
                    isUserSpeaking = voiceStatusStr.contains("listening", ignoreCase = true),
                    onClose = {
                        voiceManager.stop()
                        isVoicePortalActive = false
                    },
                    onRecordAgain = {
                        triggerVoiceCommandPass()
                    }
                )
            }
        }
    }
}

// ==========================================
// NAVIGATION / BOTTOM BAR
// ==========================================

enum class AssistantTab {
    DASHBOARD, CHAT, PLANNER
}

@Composable
fun AssistantBottomBar(
    selectedTab: AssistantTab,
    onTabSelected: (AssistantTab) -> Unit
) {
    NavigationBar(
        modifier = Modifier.testTag("app_navigation_bar"),
        tonalElevation = 8.dp
    ) {
        NavigationBarItem(
            selected = selectedTab == AssistantTab.DASHBOARD,
            onClick = { onTabSelected(AssistantTab.DASHBOARD) },
            icon = {
                Icon(
                    imageVector = if (selectedTab == AssistantTab.DASHBOARD) Icons.Filled.Dashboard else Icons.Outlined.Dashboard,
                    contentDescription = "Dashboard"
                )
            },
            label = { Text("Overview") }
        )
        NavigationBarItem(
            selected = selectedTab == AssistantTab.CHAT,
            onClick = { onTabSelected(AssistantTab.CHAT) },
            modifier = Modifier.testTag("nav_chat_button"),
            icon = {
                Icon(
                    imageVector = if (selectedTab == AssistantTab.CHAT) Icons.Filled.SmartToy else Icons.Outlined.SmartToy,
                    contentDescription = "AI Assistant Chat"
                )
            },
            label = { Text("Aura Chat") }
        )
        NavigationBarItem(
            selected = selectedTab == AssistantTab.PLANNER,
            onClick = { onTabSelected(AssistantTab.PLANNER) },
            modifier = Modifier.testTag("nav_planner_button"),
            icon = {
                Icon(
                    imageVector = if (selectedTab == AssistantTab.PLANNER) Icons.Filled.TaskAlt else Icons.Outlined.TaskAlt,
                    contentDescription = "Plan & Notes"
                )
            },
            label = { Text("Plan & Note") }
        )
    }
}

// ==========================================
// SCREEN 1: DASHBOARD / OVERVIEW VIEW
// ==========================================

@Composable
fun DashboardView(
    tasks: List<Task>,
    notes: List<Note>,
    chatHistory: List<ChatMessage>,
    onNavigateToTab: (AssistantTab) -> Unit,
    onStartVoiceCommand: () -> Unit,
    viewModel: AssistantViewModel
) {
    val context = LocalContext.current
    val pendingTasksCount = tasks.count { !it.isCompleted }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .padding(16.dp)
            .background(Color.Transparent),
        verticalArrangement = Arrangement.spacedBy(16.dp)
    ) {
        // Hero Image and Greeting Card
        Card(
            modifier = Modifier
                .fillMaxWidth()
                .height(180.dp),
            shape = RoundedCornerShape(24.dp),
            colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.primaryContainer),
            elevation = CardDefaults.cardElevation(defaultElevation = 4.dp)
        ) {
            Box(modifier = Modifier.fillMaxSize()) {
                Image(
                    painter = painterResource(id = R.drawable.assistant_banner),
                    contentDescription = "Workspace banner",
                    contentScale = ContentScale.Crop,
                    modifier = Modifier.fillMaxSize()
                )
                // Overlay gradient for text readability
                Box(
                    modifier = Modifier
                        .fillMaxSize()
                        .background(
                            Brush.verticalGradient(
                                colors = listOf(Color.Transparent, Color.Black.copy(alpha = 0.65f))
                            )
                        )
                )

                // Welcoming texts
                Column(
                    modifier = Modifier
                        .align(Alignment.BottomStart)
                        .padding(16.dp)
                ) {
                    val hour = Calendar.getInstance().get(Calendar.HOUR_OF_DAY)
                    val greeting = when {
                        hour < 12 -> "Good morning"
                        hour < 17 -> "Good afternoon"
                        else -> "Good evening"
                    }
                    Text(
                        text = "$greeting, Friend",
                        color = Color.White,
                        fontSize = 20.sp,
                        fontWeight = FontWeight.Bold
                    )
                    Text(
                        text = "I am AURA, your smart day organizer. Ask me anything!",
                        color = Color.White.copy(alpha = 0.85f),
                        fontSize = 12.sp
                    )
                }
            }
        }

        // Warning banner if API key is not configured
        if (BuildConfig.GEMINI_API_KEY.isEmpty() || BuildConfig.GEMINI_API_KEY == "MY_GEMINI_API_KEY") {
            Card(
                modifier = Modifier.fillMaxWidth(),
                shape = RoundedCornerShape(16.dp),
                colors = CardDefaults.cardColors(
                    containerColor = MaterialTheme.colorScheme.errorContainer.copy(alpha = 0.85f)
                )
            ) {
                Row(
                    modifier = Modifier.padding(16.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Icon(
                        imageVector = Icons.Filled.Warning,
                        contentDescription = "Warning",
                        tint = MaterialTheme.colorScheme.error
                    )
                    Spacer(modifier = Modifier.width(12.dp))
                    Column {
                        Text(
                            text = "Gemini API Key Needed",
                            fontWeight = FontWeight.Bold,
                            color = MaterialTheme.colorScheme.onErrorContainer,
                            fontSize = 14.sp
                        )
                        Text(
                            text = "Configure your GEMINI_API_KEY in the Secrets panel inside the AI Studio console to unlock assistant features.",
                            color = MaterialTheme.colorScheme.onErrorContainer.copy(alpha = 0.85f),
                            fontSize = 12.sp
                        )
                    }
                }
            }
        }

        // Stats Row
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            DashboardStatsCard(
                title = "Pending Tasks",
                value = "$pendingTasksCount active",
                icon = Icons.Default.FactCheck,
                color = MaterialTheme.colorScheme.secondaryContainer,
                modifier = Modifier
                    .weight(1f)
                    .clickable { onNavigateToTab(AssistantTab.PLANNER) }
            )
            DashboardStatsCard(
                title = "Sticky Notes",
                value = "${notes.size} memos",
                icon = Icons.Default.StickyNote2,
                color = MaterialTheme.colorScheme.tertiaryContainer,
                modifier = Modifier
                    .weight(1f)
                    .clickable { onNavigateToTab(AssistantTab.PLANNER) }
            )
        }

        // Automatic triggering of the Gemini insights when dashboard mounts
        LaunchedEffect(tasks, notes) {
            if (viewModel.dailyInsightText == null) {
                viewModel.refreshDailyInsight()
            }
        }

        // Daily Productivity Insights Card
        Card(
            modifier = Modifier
                .fillMaxWidth()
                .testTag("daily_insights_card"),
            shape = RoundedCornerShape(20.dp),
            colors = CardDefaults.cardColors(
                containerColor = MaterialTheme.colorScheme.secondaryContainer.copy(alpha = 0.35f)
            ),
            elevation = CardDefaults.cardElevation(defaultElevation = 2.dp)
        ) {
            Column(
                modifier = Modifier.padding(16.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp)
            ) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Icon(
                            imageVector = Icons.Default.TipsAndUpdates,
                            contentDescription = "Tips icon",
                            tint = MaterialTheme.colorScheme.primary,
                            modifier = Modifier.size(20.dp)
                        )
                        Spacer(modifier = Modifier.width(8.dp))
                        Text(
                            text = "AURA Smart Workspace Coaching",
                            fontWeight = FontWeight.Bold,
                            fontSize = 13.sp,
                            letterSpacing = 0.5.sp,
                            color = MaterialTheme.colorScheme.onSecondaryContainer
                        )
                    }

                    if (viewModel.isGeneratingInsight) {
                        CircularProgressIndicator(
                            modifier = Modifier.size(16.dp),
                            strokeWidth = 2.dp,
                            color = MaterialTheme.colorScheme.primary
                        )
                    } else {
                        IconButton(
                            onClick = { viewModel.refreshDailyInsight() },
                            modifier = Modifier.size(24.dp)
                        ) {
                            Icon(
                                imageVector = Icons.Default.Refresh,
                                contentDescription = "Refresh Insights",
                                tint = MaterialTheme.colorScheme.primary,
                                modifier = Modifier.size(16.dp)
                            )
                        }
                    }
                }

                if (viewModel.isGeneratingInsight && viewModel.dailyInsightText == null) {
                    Text(
                        text = "Analyzing your active tasks and custom notes with Gemini to build personalized productivity advice...",
                        fontSize = 12.sp,
                        color = MaterialTheme.colorScheme.onSecondaryContainer.copy(alpha = 0.7f)
                    )
                } else {
                    val insight = viewModel.dailyInsightText
                    if (insight.isNullOrBlank()) {
                        Text(
                            text = "No custom analytics compiled yet. Tap 'Refresh' above to make AURA generate smart workspace recommendations powered by Gemini API!",
                            fontSize = 12.sp,
                            color = MaterialTheme.colorScheme.onSecondaryContainer.copy(alpha = 0.7f)
                        )
                    } else {
                        // Display the generated insight tips beautifully
                        Column(
                            verticalArrangement = Arrangement.spacedBy(8.dp)
                        ) {
                            val lines = insight.lines().filter { it.isNotBlank() }
                            lines.take(5).forEach { line ->
                                val cleanLine = line.trimStart('-', '*', '•', ' ').trim()
                                if (cleanLine.isNotEmpty()) {
                                    Row(
                                        verticalAlignment = Alignment.Top,
                                        modifier = Modifier.fillMaxWidth()
                                    ) {
                                        Text(
                                            text = "✨",
                                            fontSize = 11.sp,
                                            modifier = Modifier.padding(end = 6.dp, top = 2.dp)
                                        )
                                        Text(
                                            text = cleanLine,
                                            fontSize = 12.sp,
                                            color = MaterialTheme.colorScheme.onSecondaryContainer,
                                            lineHeight = 16.sp
                                        )
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }

        // Voice Mode Portal Quick Trigger Card
        Card(
            modifier = Modifier
                .fillMaxWidth()
                .clickable { onStartVoiceCommand() }
                .testTag("dashboard_voice_card"),
            shape = RoundedCornerShape(20.dp),
            colors = CardDefaults.cardColors(
                containerColor = MaterialTheme.colorScheme.primaryContainer.copy(alpha = 0.5f)
            ),
            elevation = CardDefaults.cardElevation(defaultElevation = 2.dp)
        ) {
            Row(
                modifier = Modifier.padding(16.dp),
                verticalAlignment = Alignment.CenterVertically
            ) {
                Box(
                    modifier = Modifier
                        .size(44.dp)
                        .background(
                            Brush.linearGradient(
                                colors = listOf(MaterialTheme.colorScheme.primary, MaterialTheme.colorScheme.secondary)
                            ),
                            CircleShape
                        ),
                    contentAlignment = Alignment.Center
                ) {
                    Icon(
                        imageVector = Icons.Default.Mic,
                        contentDescription = "Voice Command Control",
                        tint = Color.White,
                        modifier = Modifier.size(22.dp)
                    )
                }
                Spacer(modifier = Modifier.width(16.dp))
                Column(modifier = Modifier.weight(1f)) {
                    Text(
                        text = "Talk to AURA",
                        fontWeight = FontWeight.Bold,
                        fontSize = 15.sp,
                        color = MaterialTheme.colorScheme.onPrimaryContainer
                    )
                    Text(
                        text = "Tap to speak. Organize tasks, create quick memos, or ask questions hands-free!",
                        fontSize = 12.sp,
                        color = MaterialTheme.colorScheme.onPrimaryContainer.copy(alpha = 0.8f)
                    )
                }
                Icon(
                    imageVector = Icons.Default.ArrowForwardIos,
                    contentDescription = null,
                    tint = MaterialTheme.colorScheme.onPrimaryContainer,
                    modifier = Modifier.size(16.dp)
                )
            }
        }

        // Smart suggestions dashboard
        Text(
            text = "Smart Prompts to Try",
            fontWeight = FontWeight.SemiBold,
            fontSize = 16.sp,
            color = MaterialTheme.colorScheme.onBackground,
            modifier = Modifier.padding(top = 8.dp)
        )

        val prompts = listOf(
            "Add a Shopping task: Buy organic peanut butter & whole wheat bread.",
            "Write an Ideas note about a solar-powered smartphone cover.",
            "List my high-priority schedules for today."
        )

        LazyColumn(
            verticalArrangement = Arrangement.spacedBy(8.dp),
            modifier = Modifier.weight(1f)
        ) {
            items(prompts) { prompt ->
                Card(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clickable {
                            viewModel.updateChatInput(prompt)
                            onNavigateToTab(AssistantTab.CHAT)
                        },
                    shape = RoundedCornerShape(12.dp),
                    colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface)
                ) {
                    Row(
                        modifier = Modifier.padding(12.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Box(
                            modifier = Modifier
                                .size(32.dp)
                                .background(
                                    MaterialTheme.colorScheme.primaryContainer,
                                    CircleShape
                                ),
                            contentAlignment = Alignment.Center
                        ) {
                            Icon(
                                imageVector = Icons.Default.ChatBubbleOutline,
                                contentDescription = "Prompt",
                                size = 16.dp,
                                tint = MaterialTheme.colorScheme.onPrimaryContainer
                            )
                        }
                        Spacer(modifier = Modifier.width(12.dp))
                        Text(
                            text = prompt,
                            fontSize = 13.sp,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun Icon(imageVector: androidx.compose.ui.graphics.vector.ImageVector, contentDescription: String, size: androidx.compose.ui.unit.Dp, tint: Color) {
    Icon(
        imageVector = imageVector,
        contentDescription = contentDescription,
        tint = tint,
        modifier = Modifier.size(size)
    )
}

@Composable
fun DashboardStatsCard(
    title: String,
    value: String,
    icon: androidx.compose.ui.graphics.vector.ImageVector,
    color: Color,
    modifier: Modifier = Modifier
) {
    Card(
        modifier = modifier,
        shape = RoundedCornerShape(20.dp),
        colors = CardDefaults.cardColors(containerColor = color)
    ) {
        Column(modifier = Modifier.padding(16.dp)) {
            Icon(
                imageVector = icon,
                contentDescription = null,
                tint = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.size(24.dp)
            )
            Spacer(modifier = Modifier.height(16.dp))
            Text(
                text = value,
                fontWeight = FontWeight.Bold,
                fontSize = 18.sp,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
            Text(
                text = title,
                fontSize = 12.sp,
                color = MaterialTheme.colorScheme.onSurfaceVariant.copy(alpha = 0.7f)
            )
        }
    }
}

// ==========================================
// SCREEN 2: CHAT CONVERSATION VIEW
// ==========================================

@Composable
fun ChatView(
    chatHistory: List<ChatMessage>,
    isLoading: Boolean,
    viewModel: AssistantViewModel
) {
    val listState = rememberLazyListState()
    val focusManager = LocalFocusManager.current
    val keyboardController = LocalSoftwareKeyboardController.current
    val context = LocalContext.current

    // Launcher for Android native Speech Recognizer (Dictate function)
    val speechRecognizerLauncher = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.StartActivityForResult()
    ) { result ->
        if (result.resultCode == Activity.RESULT_OK) {
            val spokenText = result.data?.getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS)?.firstOrNull()
            if (!spokenText.isNullOrBlank()) {
                viewModel.updateChatInput(spokenText)
                Toast.makeText(context, "Voice transcribed successfully!", Toast.LENGTH_SHORT).show()
            }
        }
    }

    LaunchedEffect(chatHistory.size) {
        if (chatHistory.isNotEmpty()) {
            listState.animateScrollToItem(chatHistory.size - 1)
        }
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .padding(horizontal = 16.dp)
    ) {
        // Chat messages section
        LazyColumn(
            state = listState,
            modifier = Modifier
                .weight(1f)
                .fillMaxWidth(),
            verticalArrangement = Arrangement.spacedBy(10.dp),
            contentPadding = PaddingValues(vertical = 12.dp)
        ) {
            items(chatHistory) { message ->
                ChatBubble(message = message)
            }

            if (isLoading) {
                item {
                    TypingIndicatorBubble()
                }
            }
        }

        // Suggestions pills
        SuggestionsRow { prompt ->
            viewModel.sendDirectMessage(prompt)
        }

        // Input text row
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(vertical = 8.dp)
                .navigationBarsPadding(),
            verticalAlignment = Alignment.CenterVertically
        ) {
            TextField(
                value = viewModel.currentChatInput,
                onValueChange = { viewModel.updateChatInput(it) },
                placeholder = { Text("Ask, schedule tasks, write notes...", fontSize = 14.sp) },
                modifier = Modifier
                    .weight(1f)
                    .testTag("chat_input_field"),
                shape = RoundedCornerShape(24.dp),
                colors = TextFieldDefaults.colors(
                    focusedIndicatorColor = Color.Transparent,
                    unfocusedIndicatorColor = Color.Transparent,
                    disabledIndicatorColor = Color.Transparent
                ),
                maxLines = 3,
                keyboardOptions = KeyboardOptions(imeAction = ImeAction.Send),
                keyboardActions = KeyboardActions(
                    onSend = {
                        viewModel.sendMessage()
                        focusManager.clearFocus()
                        keyboardController?.hide()
                    }
                )
            )

            Spacer(modifier = Modifier.width(8.dp))

            // Dictation / Microphone button representing STT
            IconButton(
                onClick = {
                    try {
                        val speechIntent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
                            putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
                            putExtra(RecognizerIntent.EXTRA_PROMPT, "Dictate to AURA assistant...")
                        }
                        speechRecognizerLauncher.launch(speechIntent)
                    } catch (e: Exception) {
                        Toast.makeText(context, "Voice dictation not fully configured on this device.", Toast.LENGTH_SHORT).show()
                    }
                },
                modifier = Modifier
                    .size(48.dp)
                    .background(MaterialTheme.colorScheme.secondaryContainer, CircleShape)
            ) {
                Icon(
                    imageVector = Icons.Filled.Mic,
                    contentDescription = "Voice Dictate",
                    tint = MaterialTheme.colorScheme.onSecondaryContainer
                )
            }

            Spacer(modifier = Modifier.width(6.dp))

            // Send button
            IconButton(
                onClick = {
                    viewModel.sendMessage()
                    focusManager.clearFocus()
                    keyboardController?.hide()
                },
                enabled = viewModel.currentChatInput.isNotBlank() && !isLoading,
                modifier = Modifier
                    .size(48.dp)
                    .background(
                        if (viewModel.currentChatInput.isNotBlank() && !isLoading) {
                            MaterialTheme.colorScheme.primary
                        } else {
                            MaterialTheme.colorScheme.primary.copy(alpha = 0.4f)
                        },
                        CircleShape
                    )
            ) {
                Icon(
                    imageVector = Icons.Default.Send,
                    contentDescription = "Send",
                    tint = Color.White
                )
            }
        }
    }
}

@Composable
fun ChatBubble(message: ChatMessage) {
    val alignEnd = message.isUser
    val bubbleShape = if (alignEnd) {
        RoundedCornerShape(topStart = 16.dp, topEnd = 16.dp, bottomStart = 16.dp, bottomEnd = 2.dp)
    } else {
        RoundedCornerShape(topStart = 16.dp, topEnd = 16.dp, bottomStart = 2.dp, bottomEnd = 16.dp)
    }

    val containerColor = if (alignEnd) {
        MaterialTheme.colorScheme.primary
    } else {
        MaterialTheme.colorScheme.surface
    }

    val textColor = if (alignEnd) {
        MaterialTheme.colorScheme.onPrimary
    } else {
        MaterialTheme.colorScheme.onSurface
    }

    val alignment = if (alignEnd) Alignment.End else Alignment.Start

    Column(
        modifier = Modifier.fillMaxWidth(),
        horizontalAlignment = alignment
    ) {
        Card(
            shape = bubbleShape,
            colors = CardDefaults.cardColors(containerColor = containerColor),
            elevation = CardDefaults.cardElevation(defaultElevation = 1.dp),
            modifier = Modifier
                .widthIn(max = 290.dp)
                .testTag(if (alignEnd) "user_message" else "assistant_message")
        ) {
            Column(modifier = Modifier.padding(12.dp)) {
                // Main content
                Text(
                    text = message.text,
                    color = textColor,
                    fontSize = 14.sp,
                    lineHeight = 20.sp
                )
                Spacer(modifier = Modifier.height(4.dp))
                // Formatted timestamp
                val timeStr = SimpleDateFormat("h:mm a", Locale.getDefault()).format(Date(message.timestamp))
                Text(
                    text = timeStr,
                    fontSize = 9.sp,
                    color = textColor.copy(alpha = 0.6f),
                    modifier = Modifier.align(Alignment.End)
                )
            }
        }
    }
}

@Composable
fun TypingIndicatorBubble() {
    val infiniteTransition = rememberInfiniteTransition(label = "pulse_dots")
    val alphaAnim by infiniteTransition.animateFloat(
        initialValue = 0.2f,
        targetValue = 0.9f,
        animationSpec = infiniteRepeatable(
            animation = tween(600, easing = FastOutSlowInEasing),
            repeatMode = RepeatMode.Reverse
        ),
        label = "PulseAlpha"
    )

    Row(
        modifier = Modifier
            .fillMaxWidth()
            .padding(4.dp),
        horizontalArrangement = Arrangement.Start
    ) {
        Card(
            shape = RoundedCornerShape(12.dp),
            colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface)
        ) {
            Row(
                modifier = Modifier
                    .padding(horizontal = 14.dp, vertical = 10.dp)
                    .alpha(alphaAnim),
                verticalAlignment = Alignment.CenterVertically
            ) {
                Icon(
                    imageVector = Icons.Filled.AutoAwesome,
                    contentDescription = null,
                    tint = MaterialTheme.colorScheme.primary,
                    modifier = Modifier.size(16.dp)
                )
                Spacer(modifier = Modifier.width(8.dp))
                Text(
                    text = "AURA is planning...",
                    fontSize = 12.sp,
                    fontWeight = FontWeight.Medium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
            }
        }
    }
}

@Composable
fun SuggestionsRow(onSuggestionClick: (String) -> Unit) {
    val suggestions = listOf(
        "Remind me: Buy whole milk today.",
        "Write a General note about my morning workout goals.",
        "Complete last shopping list."
    )

    Row(
        modifier = Modifier
            .fillMaxWidth()
            .padding(vertical = 4.dp),
        horizontalArrangement = Arrangement.spacedBy(8.dp),
        verticalAlignment = Alignment.CenterVertically
    ) {
        suggestions.forEach { suggest ->
            SuggestionChip(
                onClick = { onSuggestionClick(suggest) },
                label = {
                    Text(
                        text = suggest,
                        fontSize = 11.sp,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                },
                shape = RoundedCornerShape(16.dp)
            )
        }
    }
}

// ==========================================
// SCREEN 3: PLANNER (TASKS & QUICK NOTES) VIEW
// ==========================================

@Composable
fun PlannerView(
    tasks: List<Task>,
    notes: List<Note>,
    viewModel: AssistantViewModel
) {
    var plannerSubTab by remember { mutableStateOf(PlannerSubTab.TASKS) }
    var showAddTaskDialog by remember { mutableStateOf(false) }
    var showAddNoteDialog by remember { mutableStateOf(false) }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .padding(horizontal = 16.dp)
    ) {
        // Planner sub tabs row
        TabRow(
            selectedTabIndex = plannerSubTab.ordinal,
            modifier = Modifier.padding(vertical = 8.dp),
            containerColor = Color.Transparent
        ) {
            Tab(
                selected = plannerSubTab == PlannerSubTab.TASKS,
                onClick = { plannerSubTab = PlannerSubTab.TASKS },
                modifier = Modifier.testTag("planner_tasks_tab"),
                text = { Text("Task Organizer (${tasks.size})", fontWeight = FontWeight.Bold) }
            )
            Tab(
                selected = plannerSubTab == PlannerSubTab.NOTES,
                onClick = { plannerSubTab = PlannerSubTab.NOTES },
                modifier = Modifier.testTag("planner_notes_tab"),
                text = { Text("Quick Notes (${notes.size})", fontWeight = FontWeight.Bold) }
            )
        }

        Box(
            modifier = Modifier
                .weight(1f)
                .fillMaxWidth()
        ) {
            if (plannerSubTab == PlannerSubTab.TASKS) {
                TasksListSection(
                    tasks = tasks,
                    onToggleComplete = { viewModel.toggleTaskCompletion(it) },
                    onDeleteTask = { viewModel.deleteTask(it) },
                    onAddTaskClick = { showAddTaskDialog = true }
                )
            } else {
                NotesListSection(
                    notes = notes,
                    onDeleteNote = { viewModel.deleteNote(it) },
                    onAddNoteClick = { showAddNoteDialog = true }
                )
            }
        }
    }

    if (showAddTaskDialog) {
        AddTaskDialog(
            onDismiss = { showAddTaskDialog = false },
            onTaskConfirm = { title, category, description ->
                viewModel.addTask(title, category, description)
                showAddTaskDialog = false
            }
        )
    }

    if (showAddNoteDialog) {
        AddNoteDialog(
            onDismiss = { showAddNoteDialog = false },
            onNoteConfirm = { title, content, category ->
                viewModel.addNote(title, content, category)
                showAddNoteDialog = false
            }
        )
    }
}

enum class PlannerSubTab {
    TASKS, NOTES
}

// --- Tasks Tab Component ---
@Composable
fun TasksListSection(
    tasks: List<Task>,
    onToggleComplete: (Task) -> Unit,
    onDeleteTask: (Task) -> Unit,
    onAddTaskClick: () -> Unit
) {
    Box(modifier = Modifier.fillMaxSize()) {
        if (tasks.isEmpty()) {
            EmptyListPlaceholder(
                message = "Your task list is clean! Ask AURA to add tasks for you, e.g. \"Add a Personal task: Call Mom back.\"",
                icon = Icons.Outlined.CheckCircle
            )
        } else {
            LazyColumn(
                verticalArrangement = Arrangement.spacedBy(8.dp),
                contentPadding = PaddingValues(top = 8.dp, bottom = 80.dp),
                modifier = Modifier.fillMaxSize()
            ) {
                items(tasks) { task ->
                    TaskItemRow(
                        task = task,
                        onToggle = { onToggleComplete(task) },
                        onDelete = { onDeleteTask(task) }
                    )
                }
            }
        }

        // Floating Action Button to add task
        FloatingActionButton(
            onClick = onAddTaskClick,
            modifier = Modifier
                .align(Alignment.BottomEnd)
                .padding(bottom = 16.dp, end = 8.dp)
                .testTag("add_task_fab"),
            containerColor = MaterialTheme.colorScheme.primary,
            contentColor = Color.White
        ) {
            Icon(Icons.Filled.Add, contentDescription = "Add Task")
        }
    }
}

@Composable
fun TaskItemRow(
    task: Task,
    onToggle: () -> Unit,
    onDelete: () -> Unit
) {
    Card(
        modifier = Modifier
            .fillMaxWidth()
            .testTag("task_item_card"),
        shape = RoundedCornerShape(12.dp),
        colors = CardDefaults.cardColors(
            containerColor = if (task.isCompleted) {
                MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.5f)
            } else {
                MaterialTheme.colorScheme.surface
            }
        )
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(12.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            Checkbox(
                checked = task.isCompleted,
                onCheckedChange = { onToggle() },
                modifier = Modifier.testTag("task_checkbox")
            )

            Spacer(modifier = Modifier.width(8.dp))

            Column(modifier = Modifier.weight(1f)) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text(
                        text = task.title,
                        fontWeight = FontWeight.SemiBold,
                        fontSize = 14.sp,
                        color = if (task.isCompleted) {
                            MaterialTheme.colorScheme.onSurfaceVariant.copy(alpha = 0.6f)
                        } else {
                            MaterialTheme.colorScheme.onSurface
                        },
                        textDecoration = if (task.isCompleted) TextDecoration.LineThrough else TextDecoration.None
                    )
                    Spacer(modifier = Modifier.width(8.dp))
                    CategoryBadge(category = task.category)
                }

                if (task.description.isNotEmpty()) {
                    Spacer(modifier = Modifier.height(4.dp))
                    Text(
                        text = task.description,
                        fontSize = 12.sp,
                        color = MaterialTheme.colorScheme.onSurfaceVariant.copy(alpha = 0.8f),
                        maxLines = 2,
                        overflow = TextOverflow.Ellipsis
                    )
                }
            }

            IconButton(onClick = onDelete) {
                Icon(
                    imageVector = Icons.Outlined.Delete,
                    contentDescription = "Delete task",
                    tint = MaterialTheme.colorScheme.error.copy(alpha = 0.8f)
                )
            }
        }
    }
}

@Composable
fun CategoryBadge(category: String) {
    val bgColor = when (category.lowercase()) {
        "work" -> Color(0xFFFCE4EC)
        "shopping" -> Color(0xFFFFF3E0)
        "health" -> Color(0xFFE8F5E9)
        else -> Color(0xFFE3F2FD) // Personal / General
    }

    val textColor = when (category.lowercase()) {
        "work" -> Color(0xFFC2185B)
        "shopping" -> Color(0xFFE65100)
        "health" -> Color(0xFF2E7D32)
        else -> Color(0xFF1565C0)
    }

    Box(
        modifier = Modifier
            .background(bgColor, RoundedCornerShape(8.dp))
            .padding(horizontal = 8.dp, vertical = 2.dp)
    ) {
        Text(
            text = category,
            fontSize = 9.sp,
            fontWeight = FontWeight.Bold,
            color = textColor
        )
    }
}

// --- Notes Tab Component ---
@Composable
fun NotesListSection(
    notes: List<Note>,
    onDeleteNote: (Note) -> Unit,
    onAddNoteClick: () -> Unit
) {
    Box(modifier = Modifier.fillMaxSize()) {
        if (notes.isEmpty()) {
            EmptyListPlaceholder(
                message = "No sticky notes stored. Dictate ideas or thoughts to AURA, e.g. \"Write an Ideas note about a remote control for dogs.\"",
                icon = Icons.Outlined.Lightbulb
            )
        } else {
            LazyColumn(
                verticalArrangement = Arrangement.spacedBy(10.dp),
                contentPadding = PaddingValues(top = 8.dp, bottom = 80.dp),
                modifier = Modifier.fillMaxSize()
            ) {
                items(notes) { note ->
                    NoteCardItem(
                        note = note,
                        onDelete = { onDeleteNote(note) }
                    )
                }
            }
        }

        // Floating Action Button to add note
        FloatingActionButton(
            onClick = onAddNoteClick,
            modifier = Modifier
                .align(Alignment.BottomEnd)
                .padding(bottom = 16.dp, end = 8.dp)
                .testTag("add_note_fab"),
            containerColor = MaterialTheme.colorScheme.tertiary,
            contentColor = Color.White
        ) {
            Icon(Icons.Filled.Add, contentDescription = "Add Memo")
        }
    }
}

@Composable
fun NoteCardItem(
    note: Note,
    onDelete: () -> Unit
) {
    var isExpanded by remember { mutableStateOf(false) }

    Card(
        modifier = Modifier
            .fillMaxWidth()
            .clickable { isExpanded = !isExpanded }
            .testTag("note_item_card"),
        shape = RoundedCornerShape(16.dp),
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
        elevation = CardDefaults.cardElevation(defaultElevation = 1.dp)
    ) {
        Column(modifier = Modifier.padding(16.dp)) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Column {
                    Text(
                        text = note.title,
                        fontWeight = FontWeight.Bold,
                        fontSize = 15.sp,
                        color = MaterialTheme.colorScheme.onSurface
                    )
                    Spacer(modifier = Modifier.height(2.dp))
                    Text(
                        text = note.category,
                        fontSize = 10.sp,
                        fontWeight = FontWeight.Medium,
                        color = MaterialTheme.colorScheme.primary
                    )
                }

                IconButton(
                    onClick = onDelete,
                    modifier = Modifier.size(24.dp)
                ) {
                    Icon(
                        imageVector = Icons.Default.Close,
                        contentDescription = "Delete note",
                        tint = MaterialTheme.colorScheme.onSurfaceVariant.copy(alpha = 0.5f)
                    )
                }
            }

            Spacer(modifier = Modifier.height(8.dp))

            Text(
                text = note.content,
                fontSize = 13.sp,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                maxLines = if (isExpanded) 12 else 2,
                overflow = TextOverflow.Ellipsis,
                lineHeight = 18.sp
            )

            Spacer(modifier = Modifier.height(6.dp))

            val dateStr = SimpleDateFormat("MMM d, yyyy", Locale.getDefault()).format(Date(note.createdAt))
            Text(
                text = dateStr,
                fontSize = 9.sp,
                color = MaterialTheme.colorScheme.onSurfaceVariant.copy(alpha = 0.5f),
                modifier = Modifier.align(Alignment.End)
            )
        }
    }
}

@Composable
fun EmptyListPlaceholder(
    message: String,
    icon: androidx.compose.ui.graphics.vector.ImageVector
) {
    Column(
        modifier = Modifier
            .fillMaxSize()
            .padding(32.dp),
        verticalArrangement = Arrangement.Center,
        horizontalAlignment = Alignment.CenterHorizontally
    ) {
        Icon(
            imageVector = icon,
            contentDescription = null,
            tint = MaterialTheme.colorScheme.onSurfaceVariant.copy(alpha = 0.35f),
            modifier = Modifier.size(64.dp)
        )
        Spacer(modifier = Modifier.height(16.dp))
        Text(
            text = message,
            fontSize = 13.sp,
            color = MaterialTheme.colorScheme.onSurfaceVariant.copy(alpha = 0.65f),
            modifier = Modifier.padding(horizontal = 16.dp)
        )
    }
}

// ==========================================
// POPUP DIALOGS (CREATION ACTIONS)
// ==========================================

@Composable
fun AddTaskDialog(
    onDismiss: () -> Unit,
    onTaskConfirm: (String, String, String) -> Unit
) {
    var title by remember { mutableStateOf("") }
    var description by remember { mutableStateOf("") }
    var category by remember { mutableStateOf("Personal") }

    val categories = listOf("Personal", "Work", "Shopping", "Health")

    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("Assemble New Task", fontWeight = FontWeight.Bold, fontSize = 18.sp) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                OutlinedTextField(
                    value = title,
                    onValueChange = { title = it },
                    label = { Text("Task Title") },
                    modifier = Modifier
                        .fillMaxWidth()
                        .testTag("dialog_task_title")
                )

                OutlinedTextField(
                    value = description,
                    onValueChange = { description = it },
                    label = { Text("Notes/Details") },
                    modifier = Modifier.fillMaxWidth()
                )

                Text("Category", fontSize = 12.sp, fontWeight = FontWeight.Medium)
                Row(
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    categories.forEach { cat ->
                        val selected = category == cat
                        val badgeColor = if (selected) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.surfaceVariant
                        val textColor = if (selected) Color.White else MaterialTheme.colorScheme.onSurfaceVariant

                        Box(
                            modifier = Modifier
                                .background(badgeColor, RoundedCornerShape(12.dp))
                                .clickable { category = cat }
                                .padding(horizontal = 10.dp, vertical = 6.dp)
                        ) {
                            Text(text = cat, fontSize = 11.sp, color = textColor, fontWeight = FontWeight.SemiBold)
                        }
                    }
                }
            }
        },
        confirmButton = {
            Button(
                onClick = { if (title.isNotBlank()) onTaskConfirm(title, category, description) },
                enabled = title.isNotBlank(),
                modifier = Modifier.testTag("dialog_task_submit")
            ) {
                Text("Create")
            }
        },
        dismissButton = {
            TextButton(onClick = onDismiss) {
                Text("Cancel")
            }
        }
    )
}

@Composable
fun AddNoteDialog(
    onDismiss: () -> Unit,
    onNoteConfirm: (String, String, String) -> Unit
) {
    var title by remember { mutableStateOf("") }
    var content by remember { mutableStateOf("") }
    var category by remember { mutableStateOf("General") }

    val categories = listOf("General", "Ideas", "Reminders", "Journal")

    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("Log Quick Memo", fontWeight = FontWeight.Bold, fontSize = 18.sp) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                OutlinedTextField(
                    value = title,
                    onValueChange = { title = it },
                    label = { Text("Memo Title") },
                    modifier = Modifier
                        .fillMaxWidth()
                        .testTag("dialog_note_title")
                )

                OutlinedTextField(
                    value = content,
                    onValueChange = { content = it },
                    label = { Text("Thought Contents") },
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(100.dp),
                    maxLines = 5
                )

                Text("Label", fontSize = 12.sp, fontWeight = FontWeight.Medium)
                Row(
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    categories.forEach { cat ->
                        val selected = category == cat
                        val badgeColor = if (selected) MaterialTheme.colorScheme.tertiary else MaterialTheme.colorScheme.surfaceVariant
                        val textColor = if (selected) Color.White else MaterialTheme.colorScheme.onSurfaceVariant

                        Box(
                            modifier = Modifier
                                .background(badgeColor, RoundedCornerShape(12.dp))
                                .clickable { category = cat }
                                .padding(horizontal = 10.dp, vertical = 6.dp)
                        ) {
                            Text(text = cat, fontSize = 11.sp, color = textColor, fontWeight = FontWeight.SemiBold)
                        }
                    }
                }
            }
        },
        confirmButton = {
            Button(
                onClick = { if (title.isNotBlank() && content.isNotBlank()) onNoteConfirm(title, content, category) },
                enabled = title.isNotBlank() && content.isNotBlank(),
                modifier = Modifier.testTag("dialog_note_submit")
            ) {
                Text("Record")
            }
        },
        dismissButton = {
            TextButton(onClick = onDismiss) {
                Text("Cancel")
            }
        }
    )
}

@Composable
fun AuraVoicePortalOverlay(
    statusText: String,
    userQuery: String,
    auraReply: String,
    isProcessing: Boolean,
    isUserSpeaking: Boolean,
    onClose: () -> Unit,
    onRecordAgain: () -> Unit
) {
    Card(
        modifier = Modifier
            .fillMaxWidth()
            .wrapContentHeight()
            .testTag("aura_voice_overlay"),
        shape = RoundedCornerShape(topStart = 28.dp, topEnd = 28.dp),
        colors = CardDefaults.cardColors(
            containerColor = MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.98f)
        ),
        elevation = CardDefaults.cardElevation(defaultElevation = 16.dp)
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(24.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(16.dp)
        ) {
            // Drag handle
            Box(
                modifier = Modifier
                    .width(40.dp)
                    .height(4.dp)
                    .background(MaterialTheme.colorScheme.onSurfaceVariant.copy(alpha = 0.3f), CircleShape)
            )

            // Header Row
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Icon(
                        imageVector = Icons.Default.AutoAwesome,
                        contentDescription = null,
                        tint = MaterialTheme.colorScheme.primary,
                        modifier = Modifier.size(18.dp)
                    )
                    Spacer(modifier = Modifier.width(8.dp))
                    Text(
                        text = "AURA Voice Assist",
                        fontWeight = FontWeight.Bold,
                        fontSize = 14.sp,
                        letterSpacing = 1.sp,
                        color = MaterialTheme.colorScheme.primary
                    )
                }

                IconButton(
                    onClick = onClose,
                    modifier = Modifier.size(28.dp)
                ) {
                    Icon(
                        imageVector = Icons.Default.Close,
                        contentDescription = "Close voice overlay",
                        tint = MaterialTheme.colorScheme.onSurfaceVariant,
                        modifier = Modifier.size(18.dp)
                    )
                }
            }

            // Voice Wave Equalizer
            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .height(80.dp),
                contentAlignment = Alignment.Center
            ) {
                if (isProcessing) {
                    AuraVoiceWaveVisualizer(isAnimating = true, color = MaterialTheme.colorScheme.secondary)
                } else if (isUserSpeaking) {
                    AuraVoiceWaveVisualizer(isAnimating = true, color = MaterialTheme.colorScheme.primary)
                } else {
                    AuraVoiceWaveVisualizer(isAnimating = false, color = MaterialTheme.colorScheme.onSurfaceVariant.copy(alpha = 0.4f))
                }
            }

            // Current status
            Text(
                text = statusText,
                fontWeight = FontWeight.SemiBold,
                fontSize = 15.sp,
                color = MaterialTheme.colorScheme.onSurface,
                modifier = Modifier.align(Alignment.CenterHorizontally)
            )

            // Dynamic Transcription dialog Box
            if (userQuery.isNotEmpty() || auraReply.isNotEmpty()) {
                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .background(MaterialTheme.colorScheme.surface.copy(alpha = 0.6f), RoundedCornerShape(16.dp))
                        .padding(16.dp),
                    verticalArrangement = Arrangement.spacedBy(10.dp)
                ) {
                    if (userQuery.isNotEmpty()) {
                        Row(verticalAlignment = Alignment.Top) {
                            Text(
                                text = "You: ",
                                fontWeight = FontWeight.Bold,
                                fontSize = 13.sp,
                                color = MaterialTheme.colorScheme.primary
                            )
                            Text(
                                text = userQuery,
                                fontSize = 13.sp,
                                color = MaterialTheme.colorScheme.onSurfaceVariant
                            )
                        }
                    }

                    if (auraReply.isNotEmpty()) {
                        HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant.copy(alpha = 0.3f))
                        Row(verticalAlignment = Alignment.Top) {
                            Text(
                                text = "Aura: ",
                                fontWeight = FontWeight.Bold,
                                fontSize = 13.sp,
                                color = MaterialTheme.colorScheme.secondary
                            )
                            Text(
                                text = auraReply.replace(Regex("\\[COMMAND:.*?\\]"), "").trim(),
                                fontSize = 13.sp,
                                color = MaterialTheme.colorScheme.onSurfaceVariant
                            )
                        }
                    }
                }
            }

            // Center Actions
            Row(
                modifier = Modifier.fillMaxWidth().padding(vertical = 8.dp),
                horizontalArrangement = Arrangement.Center,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Button(
                    onClick = onRecordAgain,
                    shape = RoundedCornerShape(50),
                    colors = ButtonDefaults.buttonColors(containerColor = MaterialTheme.colorScheme.primary)
                ) {
                    Icon(
                        imageVector = Icons.Default.Mic,
                        contentDescription = "Speak Command",
                        modifier = Modifier.size(20.dp)
                    )
                    Spacer(modifier = Modifier.width(8.dp))
                    Text("Speak Command", fontWeight = FontWeight.Bold)
                }
            }

            Spacer(modifier = Modifier.height(4.dp))
        }
    }
}

@Composable
fun AuraVoiceWaveVisualizer(
    isAnimating: Boolean,
    color: Color
) {
    val infiniteTransition = rememberInfiniteTransition(label = "VoiceAnimation")
    
    val scale1 by if (isAnimating) {
        infiniteTransition.animateFloat(
            initialValue = 0.4f,
            targetValue = 1.3f,
            animationSpec = infiniteRepeatable(
                animation = tween(450, easing = FastOutSlowInEasing),
                repeatMode = RepeatMode.Reverse
            ),
            label = "Wave1"
        )
    } else {
        remember { mutableStateOf(0.7f) }
    }

    val scale2 by if (isAnimating) {
        infiniteTransition.animateFloat(
            initialValue = 0.4f,
            targetValue = 1.5f,
            animationSpec = infiniteRepeatable(
                animation = tween(380, delayMillis = 100, easing = LinearEasing),
                repeatMode = RepeatMode.Reverse
            ),
            label = "Wave2"
        )
    } else {
        remember { mutableStateOf(0.5f) }
    }

    val scale3 by if (isAnimating) {
        infiniteTransition.animateFloat(
            initialValue = 0.3f,
            targetValue = 1.6f,
            animationSpec = infiniteRepeatable(
                animation = tween(550, delayMillis = 50, easing = FastOutLinearInEasing),
                repeatMode = RepeatMode.Reverse
            ),
            label = "Wave3"
        )
    } else {
        remember { mutableStateOf(0.9f) }
    }

    val scale4 by if (isAnimating) {
        infiniteTransition.animateFloat(
            initialValue = 0.5f,
            targetValue = 1.4f,
            animationSpec = infiniteRepeatable(
                animation = tween(410, delayMillis = 150, easing = LinearOutSlowInEasing),
                repeatMode = RepeatMode.Reverse
            ),
            label = "Wave4"
        )
    } else {
        remember { mutableStateOf(0.6f) }
    }

    Row(
        horizontalArrangement = Arrangement.spacedBy(8.dp),
        verticalAlignment = Alignment.CenterVertically
    ) {
        Box(modifier = Modifier.size(width = 8.dp, height = (32.dp.value * scale1).dp).clip(CircleShape).background(color))
        Box(modifier = Modifier.size(width = 8.dp, height = (48.dp.value * scale2).dp).clip(CircleShape).background(color.copy(alpha = 0.8f)))
        Box(modifier = Modifier.size(width = 8.dp, height = (64.dp.value * scale3).dp).clip(CircleShape).background(color))
        Box(modifier = Modifier.size(width = 8.dp, height = (40.dp.value * scale4).dp).clip(CircleShape).background(color.copy(alpha = 0.8f)))
        Box(modifier = Modifier.size(width = 8.dp, height = (24.dp.value * scale1).dp).clip(CircleShape).background(color.copy(alpha = 0.6f)))
    }
}
