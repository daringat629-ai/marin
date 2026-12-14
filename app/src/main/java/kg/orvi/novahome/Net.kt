package kg.orvi.novahome

import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import kotlin.math.roundToInt

data class WeatherNow(val temp: Int, val desc: String, val wind: Int) {
    val tempText: String
        get() = when {
            temp > 0 -> "+$temp°"
            temp < 0 -> "−${-temp}°"
            else -> "0°"
        }
}

object Weather {
    fun fetch(lat: String, lon: String): WeatherNow {
        val url = URL(
            "https://api.open-meteo.com/v1/forecast?latitude=$lat&longitude=$lon" +
                "&current=temperature_2m,weather_code,wind_speed_10m&timezone=auto"
        )
        val c = url.openConnection() as HttpURLConnection
        c.connectTimeout = 8000
        c.readTimeout = 8000
        try {
            val body = c.inputStream.bufferedReader().use { it.readText() }
            val cur = JSONObject(body).getJSONObject("current")
            val t = cur.getDouble("temperature_2m").roundToInt()
            val code = cur.getInt("weather_code")
            val wind = cur.optDouble("wind_speed_10m", 0.0)
            return WeatherNow(t, describe(code), wind.roundToInt())
        } finally {
            c.disconnect()
        }
    }

    private fun describe(code: Int): String = when (code) {
        0 -> "ясно"
        1, 2 -> "малооблачно"
        3 -> "пасмурно"
        45, 48 -> "туман"
        in 51..57 -> "морось"
        in 61..67 -> "дождь"
        in 71..77 -> "снег"
        in 80..82 -> "ливень"
        85, 86 -> "снегопад"
        in 95..99 -> "гроза"
        else -> "—"
    }
}

/**
 * Клиент моста Новы (novapanel в Termux).
 * Адрес и пути задаются в настройках лаунчера.
 * Чат: POST {"message": "..."} -> ответ берётся из поля reply/answer/text/message/response
 * или весь текст ответа, если это не JSON.
 */
object NovaClient {
    private fun open(url: String, readTimeout: Int): HttpURLConnection {
        val c = URL(url).openConnection() as HttpURLConnection
        c.connectTimeout = 3000
        c.readTimeout = readTimeout
        return c
    }

    private fun join(base: String, path: String): String {
        val p = if (path.startsWith("/")) path else "/$path"
        return base.trimEnd('/') + p
    }

    fun status(base: String, path: String): String? {
        return try {
            val c = open(join(base, path), 4000)
            try {
                if (c.responseCode in 200..299) {
                    val body = c.inputStream.bufferedReader().use { it.readText() }
                    pick(body, listOf("status", "state")) ?: "онлайн"
                } else {
                    null
                }
            } finally {
                c.disconnect()
            }
        } catch (e: Exception) {
            null
        }
    }

    fun chat(base: String, path: String, message: String): String {
        val c = open(join(base, path), 90000)
        try {
            c.requestMethod = "POST"
            c.doOutput = true
            c.setRequestProperty("Content-Type", "application/json; charset=utf-8")
            val body = JSONObject().put("message", message).put("text", message).toString()
            c.outputStream.use { it.write(body.toByteArray(Charsets.UTF_8)) }
            val code = c.responseCode
            val stream = if (code in 200..299) c.inputStream else c.errorStream
            val resp = stream?.bufferedReader()?.use { it.readText() } ?: ""
            if (code !in 200..299) return "Ошибка моста: $code ${resp.take(200)}"
            return pick(resp, listOf("reply", "answer", "text", "message", "response")) ?: resp
        } finally {
            c.disconnect()
        }
    }

    private fun pick(body: String, keys: List<String>): String? = try {
        val o = JSONObject(body)
        keys.firstOrNull { o.has(it) && !o.isNull(it) }?.let { o.get(it).toString() }
    } catch (e: Exception) {
        null
    }
}

/**
 * Клиент моста Рейны (her_bot, пути /api/state, /api/ask, /api/event). Токен — API_TOKEN из .env her_bot.
 */
object ReinaClient {
    data class State(val status: String, val mood: String)

    private fun conn(base: String, token: String, path: String, read: Int): HttpURLConnection {
        val c = URL(base.trimEnd('/') + path).openConnection() as HttpURLConnection
        c.connectTimeout = 3000
        c.readTimeout = read
        c.setRequestProperty("X-Token", token)
        return c
    }

    fun state(base: String, token: String): State? = try {
        val c = conn(base, token, "/api/state", 5000)
        try {
            if (c.responseCode !in 200..299) null
            else {
                val o = JSONObject(c.inputStream.bufferedReader().use { it.readText() })
                State(o.optString("status", "?"), o.optString("mood", "").substringBefore(" — "))
            }
        } finally {
            c.disconnect()
        }
    } catch (e: Exception) {
        null
    }

    private fun post(base: String, token: String, path: String, text: String, read: Int): JSONObject {
        val c = conn(base, token, path, read)
        try {
            c.requestMethod = "POST"
            c.doOutput = true
            c.setRequestProperty("Content-Type", "application/json; charset=utf-8")
            val body = JSONObject().put("from", "лаунчер (владелец)").put("text", text).toString()
            c.outputStream.use { it.write(body.toByteArray(Charsets.UTF_8)) }
            val code = c.responseCode
            if (code == 401) throw IllegalStateException("неверный токен Рейны")
            if (code !in 200..299) throw IllegalStateException("мост Рейны: $code")
            return JSONObject(c.inputStream.bufferedReader().use { it.readText() })
        } finally {
            c.disconnect()
        }
    }

    fun ask(base: String, token: String, text: String): String =
        post(base, token, "/api/ask", text, 90000).optString("answer", "…")

    fun event(base: String, token: String, text: String) {
        try { post(base, token, "/api/event", text, 8000) } catch (e: Exception) { }
    }
}
