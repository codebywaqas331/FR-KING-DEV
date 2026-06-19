package com.example.data

import android.util.Log
import com.example.BuildConfig
import com.example.data.api.*
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.withContext

class AssistantRepository(private val dao: AssistantDao) {

    val allTasks: Flow<List<Task>> = dao.getAllTasks()
    val allNotes: Flow<List<Note>> = dao.getAllNotes()
    val chatHistory: Flow<List<ChatMessage>> = dao.getChatHistory()

    suspend fun insertTask(task: Task) = dao.insertTask(task)
    suspend fun updateTask(task: Task) = dao.updateTask(task)
    suspend fun deleteTask(task: Task) = dao.deleteTask(task)
    suspend fun deleteTaskById(id: Int) = dao.deleteTaskById(id)

    suspend fun insertNote(note: Note) = dao.insertNote(note)
    suspend fun deleteNote(note: Note) = dao.deleteNote(note)
    suspend fun deleteNoteById(id: Int) = dao.deleteNoteById(id)

    suspend fun insertChatMessage(message: ChatMessage) = dao.insertChatMessage(message)
    suspend fun clearChatHistory() = dao.clearChatHistory()

    /**
     * Sends message to Gemini, processes any returned commands, and records the interaction.
     * Returns the user-facing text after stripping any raw [COMMAND:...] blocks.
     */
    suspend fun sendMessageToAssistant(
        userMessageText: String,
        systemPrompt: String
    ): String = withContext(Dispatchers.IO) {
        val apiKey = BuildConfig.GEMINI_API_KEY

        // 1. Save user's message to local chat history
        dao.insertChatMessage(ChatMessage(text = userMessageText, isUser = true))

        if (apiKey.isEmpty() || apiKey == "MY_GEMINI_API_KEY") {
            val errorResponse = "API Key is missing or invalid. Please configure your GEMINI_API_KEY in the Secrets panel in AI Studio."
            dao.insertChatMessage(ChatMessage(text = errorResponse, isUser = false))
            return@withContext errorResponse
        }

        // 2. Fetch current chat history to build chat context
        val currentHistory = dao.getChatHistory().first()
        val geminiContents = currentHistory.takeLast(16).map { msg ->
            GeminiContent(
                role = if (msg.isUser) "user" else "model",
                parts = listOf(GeminiPart(text = msg.text))
            )
        }

        // 3. Build generation config and requests
        val request = GeminiRequest(
            contents = geminiContents,
            systemInstruction = GeminiContent(parts = listOf(GeminiPart(text = systemPrompt))),
            generationConfig = GeminiGenConfig(temperature = 0.7f)
        )

        try {
            val response = RetrofitClient.service.generateContent(apiKey, request)
            val assistantRawResponse = response.candidates?.firstOrNull()?.content?.parts?.firstOrNull()?.text
                ?: "I couldn't generate a response. Please try again."

            // 4. Process and parse commands in background
            val cleanResponse = processCommandIntercepts(assistantRawResponse)

            // 5. Save assistant's answer (clean) to chat history
            dao.insertChatMessage(ChatMessage(text = cleanResponse, isUser = false))

            cleanResponse
        } catch (e: Exception) {
            Log.e("AssistantRepository", "Error contacting Gemini", e)
            val errText = "I encountered an error trying to connect to my brain: ${e.localizedMessage ?: "Unknown network error"}"
            dao.insertChatMessage(ChatMessage(text = errText, isUser = false))
            errText
        }
    }

    /**
     * Looks for command structures in the assistant's response:
     * e.g., [COMMAND:ADD_TASK|title:Buy Milk|category:Shopping|description:Urgent grocery run]
     * e.g., [COMMAND:ADD_NOTE|title:Idea|content:Self-watering plants|category:Inventions]
     * Executes the parsed command and strips the command block from the raw response.
     */
    private suspend fun processCommandIntercepts(rawMessage: String): String {
        var cleanMessage = rawMessage

        // 1. Regular expression to find commands of format [COMMAND:ACTION|key:value|key:value...]
        val regex = Regex("\\[COMMAND:([A-Z_]+)\\|([^\\]]+)\\]")
        val matches = regex.findAll(rawMessage)

        for (match in matches) {
            val action = match.groupValues[1]
            val paramsStr = match.groupValues[2]

            // Parse params like k1:v1|k2:v2
            val params = paramsStr.split("|").associate { paramPair ->
                val parts = paramPair.split(":", limit = 2)
                if (parts.size == 2) {
                    parts[0].trim() to parts[1].trim()
                } else {
                    paramPair.trim() to ""
                }
            }

            try {
                when (action) {
                    "ADD_TASK" -> {
                        val title = params["title"] ?: "Task from AI"
                        val category = params["category"] ?: "Personal"
                        val description = params["description"] ?: ""
                        dao.insertTask(
                            Task(
                                title = title,
                                category = category,
                                description = description
                            )
                        )
                    }
                    "ADD_NOTE" -> {
                        val title = params["title"] ?: "Note from AI"
                        val content = params["content"] ?: ""
                        val category = params["category"] ?: "General"
                        dao.insertNote(
                            Note(
                                title = title,
                                content = content,
                                category = category
                            )
                        )
                    }
                    "COMPLETE_TASK" -> {
                        val titleQuery = params["title"] ?: ""
                        if (titleQuery.isNotEmpty()) {
                            // Find matching task and complete it
                            val currentTasks = dao.getAllTasks().first()
                            val taskToComplete = currentTasks.find {
                                it.title.contains(titleQuery, ignoreCase = true) && !it.isCompleted
                            }
                            if (taskToComplete != null) {
                                dao.insertTask(taskToComplete.copy(isCompleted = true))
                            }
                        }
                    }
                }
            } catch (e: Exception) {
                Log.e("AssistantRepository", "Failed to parse/run assistant command", e)
            }

            // Remove command block from displayed text
            cleanMessage = cleanMessage.replace(match.value, "")
        }

        return cleanMessage.trim()
    }

    /**
     * Generates a brief dynamic set of personalized productivity insights based on tasks and notes.
     */
    suspend fun generateDailyInsight(tasks: List<Task>, notes: List<Note>): String = withContext(Dispatchers.IO) {
        val apiKey = BuildConfig.GEMINI_API_KEY
        if (apiKey.isEmpty() || apiKey == "MY_GEMINI_API_KEY") {
            return@withContext "API Key is missing or invalid. Please configure your GEMINI_API_KEY in the Secrets panel."
        }

        val tasksText = if (tasks.isEmpty()) "No tasks created yet." else tasks.joinToString("\n") { task ->
            "- [${if (task.isCompleted) "Completed" else "Pending"}] ${task.title} (${task.category}): ${task.description}"
        }
        val notesText = if (notes.isEmpty()) "No notes written yet." else notes.joinToString("\n") { note ->
            "- [${note.category}] ${note.title}: ${note.content}"
        }

        val prompt = """
            You are "Personal Assistant", an expert productivity coach.
            Analyze the following user productivity data:

            CURRENT WORKLOAD (TASKS):
            $tasksText

            CREATIVE IDEAS & MEMOS (NOTES):
            $notesText

            Generate 3 short, concrete, highly personalized daily productivity tips tailored specifically to this workload.
            Guidelines:
            1. Keep each tip brief (1-2 sentences maximum per tip).
            2. Be direct, professional, encouraging, and do not use generic fluff.
            3. Frame each tip in bullet formats with emojis, mentioning specific tasks or notes if they are actionable.
            4. Do not include markdown headers, intros, or summaries. Just output the 3 bullet points.
        """.trimIndent()

        val request = GeminiRequest(
            contents = listOf(GeminiContent(parts = listOf(GeminiPart(text = prompt)))),
            generationConfig = GeminiGenConfig(temperature = 0.8f)
        )

        try {
            val response = RetrofitClient.service.generateContent(apiKey, request)
            response.candidates?.firstOrNull()?.content?.parts?.firstOrNull()?.text
                ?: "No insights available right now. Keep adding tasks and notes to help me generate advice!"
        } catch (e: Exception) {
            Log.e("AssistantRepository", "Error generation insights", e)
            "Unable to generate productivity insights right now: ${e.localizedMessage ?: "Connection error"}"
        }
    }
}
