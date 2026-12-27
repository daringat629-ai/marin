package dev.omalauncher.nova

import org.json.JSONObject

sealed interface NovaEvent {
    data class Delta(
        val text: String,
    ) : NovaEvent

    data class Failed(
        val reason: String,
    ) : NovaEvent

    data object Done : NovaEvent

    companion object {
        fun parse(line: String): NovaEvent? {
            val json = runCatching { JSONObject(line) }.getOrNull() ?: return null
            return when {
                json.has("error") -> Failed(json.optString("error"))
                json.optBoolean("done") -> Done
                json.has("delta") -> Delta(json.optString("delta"))
                else -> null
            }
        }
    }
}

data class NovaStatus(
    val up: Int,
    val total: Int,
    val model: String?,
) {
    val running get() = up > 0

    companion object {
        fun parse(text: String): NovaStatus {
            val json = JSONObject(text)
            val model = json.optJSONObject("model")
            return NovaStatus(
                json.optInt("up"),
                json.optInt("total"),
                model?.optString("remote")?.takeIf { it.isNotBlank() } ?: model?.optString("id")?.takeIf { it.isNotBlank() },
            )
        }
    }
}
