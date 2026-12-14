package kg.orvi.novahome

import android.content.Context
import android.content.SharedPreferences

class Prefs(ctx: Context) {
    private val p: SharedPreferences = ctx.getSharedPreferences("novahome", Context.MODE_PRIVATE)

    private fun get(key: String, def: String): String = p.getString(key, def) ?: def
    private fun put(key: String, value: String) {
        p.edit().putString(key, value).apply()
    }

    var favorites: List<String>
        get() = get("favorites", "").split("\n").filter { it.isNotBlank() }
        set(v) = put("favorites", v.joinToString("\n"))

    var swipeLeft: String
        get() = get("swipe_left", "")
        set(v) = put("swipe_left", v)

    var swipeRight: String
        get() = get("swipe_right", "")
        set(v) = put("swipe_right", v)

    var novaApp: String
        get() = get("nova_app", "")
        set(v) = put("nova_app", v)

    var novaUrl: String
        get() = get("nova_url", "http://127.0.0.1:8787")
        set(v) = put("nova_url", v)

    var novaStatusPath: String
        get() = get("nova_status", "/status")
        set(v) = put("nova_status", v)

    var novaChatPath: String
        get() = get("nova_chat", "/chat")
        set(v) = put("nova_chat", v)

    var reinaUrl: String
        get() = get("reina_url", "http://127.0.0.1:8765")
        set(v) = put("reina_url", v)

    var reinaToken: String
        get() = get("reina_token", "")
        set(v) = put("reina_token", v)

    var reinaLastEvent: Long
        get() = p.getLong("reina_last_event", 0L)
        set(v) {
            p.edit().putLong("reina_last_event", v).apply()
        }

    var lastReply: String
        get() = get("last_reply", "")
        set(v) = put("last_reply", v)

    var note: String
        get() = get("note", "")
        set(v) = put("note", v)

    var city: String
        get() = get("city", "Бишкек")
        set(v) = put("city", v)

    var lat: String
        get() = get("lat", "42.87")
        set(v) = put("lat", v)

    var lon: String
        get() = get("lon", "74.59")
        set(v) = put("lon", v)

    /** 6 слотов дока, пустая строка = пустой слот. */
    var dock: List<String>
        get() {
            val l = get("dock", "").split("|")
            return List(6) { l.getOrElse(it) { "" } }
        }
        set(v) = put("dock", v.joinToString("|"))

    var dockInit: Boolean
        get() = p.getBoolean("dock_init", false)
        set(v) {
            p.edit().putBoolean("dock_init", v).apply()
        }

    var nightMode: Boolean
        get() = p.getBoolean("night", true)
        set(v) {
            p.edit().putBoolean("night", v).apply()
        }

    var novaLock: Boolean
        get() = p.getBoolean("nova_lock", false)
        set(v) {
            p.edit().putBoolean("nova_lock", v).apply()
        }
}
