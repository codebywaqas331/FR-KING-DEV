package com.example.ui

import android.content.Context
import android.speech.tts.TextToSpeech
import android.util.Log
import java.util.Locale

class AssistantVoiceManager(private val context: Context) : TextToSpeech.OnInitListener {

    private var tts: TextToSpeech? = null
    private var isInitialized = false

    init {
        try {
            tts = TextToSpeech(context.applicationContext, this)
        } catch (e: Exception) {
            Log.e("AssistantVoiceManager", "Error initializing TTS engine", e)
        }
    }

    override fun onInit(status: Int) {
        if (status == TextToSpeech.SUCCESS) {
            val result = tts?.setLanguage(Locale.getDefault())
            if (result == TextToSpeech.LANG_MISSING_DATA || result == TextToSpeech.LANG_NOT_SUPPORTED) {
                // Fallback to US English if local default is not supported
                tts?.setLanguage(Locale.US)
                Log.w("AssistantVoiceManager", "Local language not supported. Fallback to US English.")
            }
            isInitialized = true
            Log.d("AssistantVoiceManager", "TTS Service initialized successfully.")
        } else {
            Log.e("AssistantVoiceManager", "TTS Initialization failed with status: $status")
        }
    }

    /**
     * Speaks the specified text content aloud.
     */
    fun speak(text: String, onStart: (() -> Unit)? = null, onDone: (() -> Unit)? = null) {
        if (!isInitialized || tts == null) {
            Log.e("AssistantVoiceManager", "TTS is not initialized yet or is disabled.")
            return
        }

        // Clean text from Markdown or special symbols to make it sound natural
        val cleanText = sanitizeForSpeech(text)

        // Stop current speech before playing next to avoid overlaps
        tts?.stop()

        tts?.setOnUtteranceProgressListener(object : android.speech.tts.UtteranceProgressListener() {
            override fun onStart(utteranceId: String?) {
                onStart?.invoke()
            }

            override fun onDone(utteranceId: String?) {
                onDone?.invoke()
            }

            @Deprecated("Deprecated in Java")
            override fun onError(utteranceId: String?) {
                Log.e("AssistantVoiceManager", "TTS utterance error on ID: $utteranceId")
            }

            override fun onError(utteranceId: String?, errorCode: Int) {
                Log.e("AssistantVoiceManager", "TTS error on ID $utteranceId with code $errorCode")
            }
        })

        val params = android.os.Bundle().apply {
            putString(TextToSpeech.Engine.KEY_PARAM_UTTERANCE_ID, "aura_utterance")
        }

        tts?.speak(cleanText, TextToSpeech.QUEUE_FLUSH, params, "aura_utterance")
    }

    /**
     * Stops any currently ongoing speech.
     */
    fun stop() {
        if (isInitialized) {
            tts?.stop()
        }
    }

    /**
     * Clear resources when context is destroyed.
     */
    fun shutdown() {
        try {
            tts?.stop()
            tts?.shutdown()
        } catch (e: Exception) {
            Log.e("AssistantVoiceManager", "Error during TTS shutdown", e)
        }
    }

    private fun sanitizeForSpeech(text: String): String {
        // Strip markdown backticks, asterisks, brackets, and raw command syntax
        var cleaned = text
            .replace(Regex("\\*+"), "")     // Bold / Italic markers
            .replace(Regex("`+"), "")       // Code blocks
            .replace(Regex("\\[COMMAND:.*?\\]"), "") // Clean up any remaining command outputs
            .replace(Regex("#+"), "")       // Markdown headers
            .replace("_", " ")

        // Ensure the speech text doesn't become empty
        if (cleaned.trim().isEmpty()) {
            cleaned = "Action complete."
        }
        return cleaned
    }
}
