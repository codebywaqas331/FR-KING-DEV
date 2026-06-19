package com.example.ui

import android.app.Application
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import com.example.data.*
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch

class AssistantViewModel(application: Application) : AndroidViewModel(application) {

    private val repository: AssistantRepository

    init {
        val database = AppDatabase.getDatabase(application)
        repository = AssistantRepository(database.assistantDao())
        seedInitialGreeting()
    }

    val tasks: StateFlow<List<Task>> = repository.allTasks
        .stateIn(
            scope = viewModelScope,
            started = SharingStarted.WhileSubscribed(5000),
            initialValue = emptyList()
        )

    val notes: StateFlow<List<Note>> = repository.allNotes
        .stateIn(
            scope = viewModelScope,
            started = SharingStarted.WhileSubscribed(5000),
            initialValue = emptyList()
        )

    val chatHistory: StateFlow<List<ChatMessage>> = repository.chatHistory
        .stateIn(
            scope = viewModelScope,
            started = SharingStarted.WhileSubscribed(5000),
            initialValue = emptyList()
        )

    var currentChatInput by mutableStateOf("")
        private set

    var isAssistantLoading by mutableStateOf(false)
        private set

    fun updateChatInput(input: String) {
        currentChatInput = input
    }

    private val SYSTEM_PROMPT = """
        You are "Personal Assistant", an extremely competent, highly intelligent, friendly, and proactive AI companion.
        You can help the user organize their day, plan tasks, write memos, and navigate questions.

        Capabilities and Instructions:
        1. You have direct command powers to add tasks, complete current tasks, or add notes for the user!
        2. To trigger a command, speak naturally in your response, but append the command string on a new, separate line at the end of your response.
        3. Supported commands (strictly format them as specified below):
           - Create a task: [COMMAND:ADD_TASK|title:Task Title|category:Work/Personal/Shopping/Health|description:Brief details]
             (Use category Personal, Work, Shopping, or Health)
           - Archive/Complete a task: [COMMAND:COMPLETE_TASK|title:Task Title]
           - Write a quick note/memo: [COMMAND:ADD_NOTE|title:Note Title|content:Note Content|category:General/Ideas/Reminders]

        Example interactions:
        - User: "Remind me to buy some groceries today, like carrots and apples."
          Response: "I've added a grocery task for you to buy carrots and apples! Category: Shopping. Let me know if you want to add details."
          [COMMAND:ADD_TASK|title:Buy carrots and apples|category:Shopping|description:Urgent grocery list]

        - User: "I had an amazing idea for a sci-fi book about deep sea explorers. Make a note of it."
          Response: "That sounds like a fascinating concept! I've jotted that book idea down in your notes folder so you can find it later."
          [COMMAND:ADD_NOTE|title:Sci-Fi Book Idea|content:Sci-fi book concept centering around deep sea explorers.|category:Ideas]

        Keep your responses concise, helpful, and visually clear. Use friendly language.
    """.trimIndent()

    fun sendMessage() {
        val text = currentChatInput.trim()
        if (text.isEmpty()) return

        currentChatInput = ""
        isAssistantLoading = true

        viewModelScope.launch {
            try {
                repository.sendMessageToAssistant(text, SYSTEM_PROMPT)
            } finally {
                isAssistantLoading = false
            }
        }
    }

    fun sendDirectMessage(text: String) {
        if (text.isBlank()) return
        isAssistantLoading = true
        viewModelScope.launch {
            try {
                repository.sendMessageToAssistant(text, SYSTEM_PROMPT)
            } finally {
                isAssistantLoading = false
            }
        }
    }

    suspend fun executeVoiceQuery(text: String): String {
        if (text.isBlank()) return ""
        isAssistantLoading = true
        return try {
            repository.sendMessageToAssistant(text, SYSTEM_PROMPT)
        } catch (e: Exception) {
            "I encountered a problem processing your voice request."
        } finally {
            isAssistantLoading = false
        }
    }

    // --- Direct DB modifiers ---

    fun addTask(title: String, category: String, description: String = "") {
        viewModelScope.launch {
            repository.insertTask(
                Task(
                    title = title,
                    category = category,
                    description = description
                )
            )
        }
    }

    fun toggleTaskCompletion(task: Task) {
        viewModelScope.launch {
            repository.updateTask(task.copy(isCompleted = !task.isCompleted))
        }
    }

    fun deleteTask(task: Task) {
        viewModelScope.launch {
            repository.deleteTask(task)
        }
    }

    fun addNote(title: String, content: String, category: String = "General") {
        viewModelScope.launch {
            repository.insertNote(
                Note(
                    title = title,
                    content = content,
                    category = category
                )
            )
        }
    }

    fun deleteNote(note: Note) {
        viewModelScope.launch {
            repository.deleteNote(note)
        }
    }

    fun clearChatHistory() {
        viewModelScope.launch {
            repository.clearChatHistory()
            // Add a friendly greeting message so it is not completely empty
            repository.insertChatMessage(
                ChatMessage(
                    text = "Hello! I am your personal AI assistant. How can I assist you with your day today?",
                    isUser = false
                )
            )
        }
    }

    private fun seedInitialGreeting() {
        viewModelScope.launch {
            // Clean up old tables if required but here we just check if empty
            val current = repository.chatHistory.stateIn(viewModelScope).value
            if (current.isEmpty()) {
                repository.insertChatMessage(
                    ChatMessage(
                        text = "Hello! I am your personal AI assistant. How can I assist you with your day today?",
                        isUser = false
                    )
                )
            }
        }
    }

    var dailyInsightText by mutableStateOf<String?>(null)
        private set

    var isGeneratingInsight by mutableStateOf(false)
        private set

    fun refreshDailyInsight() {
        if (isGeneratingInsight) return
        isGeneratingInsight = true
        viewModelScope.launch {
            try {
                val tasksList = tasks.value
                val notesList = notes.value
                val result = repository.generateDailyInsight(tasksList, notesList)
                dailyInsightText = result
            } catch (e: Exception) {
                dailyInsightText = "Unable to generate productivity tips: ${e.localizedMessage}"
            } finally {
                isGeneratingInsight = false
            }
        }
    }
}
