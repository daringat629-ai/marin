package dev.omalauncher.nova

import android.content.Context
import android.util.Log
import androidx.annotation.MainThread
import androidx.annotation.WorkerThread
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.core.content.edit
import dev.omalauncher.net.openHttp
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.MainScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.flow
import kotlinx.coroutines.flow.flowOn
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.io.IOException
import java.net.HttpURLConnection

data class NovaMessage(
    val fromUser: Boolean,
    val text: String,
    val problem: NovaProblem? = null,
)

data class NovaProblem(
    val kind: Kind,
    val detail: String = "",
) {
    enum class Kind { Unreachable, WrongToken, Refused, Interrupted }
}

private class NovaHttpError(
    val code: Int,
    message: String,
) : IOException(message)

class NovaLink(
    context: Context,
) {
    private val prefs = context.getSharedPreferences("nova", Context.MODE_PRIVATE)
    private val scope = MainScope()

    var chosen by mutableStateOf(prefs.getBoolean(CHOSEN, true))
        private set
    var port by mutableStateOf(prefs.getInt(PORT, DEFAULT_PORT))
        private set
    var token by mutableStateOf(prefs.getString(TOKEN, "").orEmpty())
        private set

    val linked get() = token.isNotEmpty()

    val messages = mutableStateListOf<NovaMessage>()

    var draft by mutableStateOf("")

    var busy by mutableStateOf(false)
        private set
    var status by mutableStateOf<NovaStatus?>(null)
        private set
    var problem by mutableStateOf<NovaProblem?>(null)
        private set

    @MainThread
    fun choose(on: Boolean) {
        chosen = on
        prefs.edit { putBoolean(CHOSEN, on) }
    }

    @MainThread
    fun link(
        port: Int,
        token: String,
    ) {
        this.port = port
        this.token = token
        status = null
        problem = null
        prefs.edit { putInt(PORT, port).putString(TOKEN, token) }
        scope.launch { refresh() }
    }

    @MainThread
    fun ask(prompt: String) {
        val text = prompt.trim()
        if (text.isEmpty() || busy) return
        messages += NovaMessage(fromUser = true, text)
        messages += NovaMessage(fromUser = false, "")
        val at = messages.lastIndex
        busy = true
        scope.launch {
            try {
                turn(text).collect { event ->
                    when (event) {
                        is NovaEvent.Delta -> messages[at] = messages[at].copy(text = messages[at].text + event.text)
                        is NovaEvent.Failed -> messages[at] = messages[at].copy(problem = NovaProblem(NovaProblem.Kind.Refused, event.reason))
                        NovaEvent.Done -> {}
                    }
                }
            } catch (e: IOException) {
                Log.w(TAG, "asking Nova failed", e)
                val broken = messages[at].text.isNotEmpty() && e !is NovaHttpError
                messages[at] = messages[at].copy(problem = if (broken) NovaProblem(NovaProblem.Kind.Interrupted) else problemOf(e))
            } finally {
                busy = false
            }
        }
    }

    suspend fun refresh() {
        if (!linked) return
        try {
            status = NovaStatus.parse(withContext(Dispatchers.IO) { request("GET", "/api/status") })
            problem = null
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            status = null
            problem = problemOf(e)
        }
    }

    @MainThread
    fun power(on: Boolean) {
        scope.launch {
            try {
                withContext(Dispatchers.IO) { request("POST", if (on) "/api/start" else "/api/stop") }
                delay(SETTLE_MS)
                refresh()
            } catch (e: IOException) {
                problem = problemOf(e)
            }
        }
    }

    private fun problemOf(e: Exception) =
        when {
            e is NovaHttpError && e.code == HttpURLConnection.HTTP_UNAUTHORIZED -> NovaProblem(NovaProblem.Kind.WrongToken)
            e is NovaHttpError -> NovaProblem(NovaProblem.Kind.Refused, e.message.orEmpty())
            else -> NovaProblem(NovaProblem.Kind.Unreachable)
        }

    private fun turn(text: String): Flow<NovaEvent> =
        flow {
            val c = open("POST", "/api/chat", TURN_TIMEOUT)
            try {
                c.doOutput = true
                c.setRequestProperty("Content-Type", "application/json")
                c.outputStream.use { it.write(JSONObject().put("text", text).toString().toByteArray()) }
                failUnlessOk(c)
                c.inputStream.bufferedReader().use { lines ->
                    while (true) emit(NovaEvent.parse(lines.readLine() ?: break) ?: continue)
                }
            } finally {
                c.disconnect()
            }
        }.flowOn(Dispatchers.IO)

    private fun open(
        method: String,
        path: String,
        readTimeout: Int,
    ) = openHttp("http://127.0.0.1:$port$path", CONNECT_TIMEOUT, readTimeout).also {
        it.requestMethod = method
        it.setRequestProperty("Authorization", "Bearer $token")
    }

    @WorkerThread
    private fun request(
        method: String,
        path: String,
    ): String {
        val c = open(method, path, STATUS_TIMEOUT)
        try {
            failUnlessOk(c)
            return c.inputStream.bufferedReader().use { it.readText() }
        } finally {
            c.disconnect()
        }
    }

    private fun failUnlessOk(c: HttpURLConnection) {
        val code = c.responseCode
        if (code in 200..299) return
        val body = c.errorStream?.bufferedReader()?.use { it.readText() }.orEmpty().trim()
        val reason = runCatching { JSONObject(body).optString("error") }.getOrNull()?.takeIf { it.isNotBlank() } ?: body
        throw NovaHttpError(code, reason.ifBlank { "HTTP $code" })
    }

    companion object {
        const val BIN = "nova"
        const val NAME = "Nova"
        const val DEFAULT_PORT = 8787
        private const val TAG = "nova"
        private const val CHOSEN = "chosen"
        private const val PORT = "port"
        private const val TOKEN = "token"
        private const val CONNECT_TIMEOUT = 2_500
        private const val STATUS_TIMEOUT = 6_000
        private const val TURN_TIMEOUT = 180_000
        private const val SETTLE_MS = 2_000L
    }
}
