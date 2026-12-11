package kg.orvi.novahome

import android.annotation.SuppressLint
import android.app.Activity
import android.app.AlertDialog
import android.content.BroadcastReceiver
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.graphics.Color
import android.graphics.ColorMatrix
import android.graphics.ColorMatrixColorFilter
import android.graphics.Typeface
import android.graphics.drawable.Drawable
import android.graphics.drawable.GradientDrawable
import android.hardware.camera2.CameraCharacteristics
import android.hardware.camera2.CameraManager
import android.net.Uri
import android.os.BatteryManager
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.provider.AlarmClock
import android.provider.MediaStore
import android.provider.Settings
import android.text.Editable
import android.text.TextUtils
import android.text.TextWatcher
import android.view.GestureDetector
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.view.ViewGroup
import android.view.inputmethod.EditorInfo
import android.view.inputmethod.InputMethodManager
import android.widget.BaseAdapter
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.ListView
import android.widget.ScrollView
import android.widget.TextView
import android.widget.Toast
import java.text.Collator
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.concurrent.Executors
import kotlin.math.abs

data class AppEntry(val label: String, val component: ComponentName, val icon: Drawable) {
    val key: String get() = component.flattenToString()
}

class MainActivity : Activity() {

    private val fg = Color.WHITE
    private val dim = 0xFF8A8A8A.toInt()
    private val dim2 = 0xFF4A4A4A.toInt()
    private val line = 0xFF2E2E2E.toInt()
    private val wrap = ViewGroup.LayoutParams.WRAP_CONTENT
    private val match = ViewGroup.LayoutParams.MATCH_PARENT
    private val thin: Typeface = Typeface.create("sans-serif-thin", Typeface.NORMAL)
    private val light: Typeface = Typeface.create("sans-serif-light", Typeface.NORMAL)
    private val medium: Typeface = Typeface.create("sans-serif-medium", Typeface.NORMAL)
    private val gray = ColorMatrixColorFilter(ColorMatrix().apply { setSaturation(0f) })

    private lateinit var prefs: Prefs
    private val main = Handler(Looper.getMainLooper())
    private val io = Executors.newSingleThreadExecutor()
    private val net = Executors.newCachedThreadPool()

    private var apps: List<AppEntry> = emptyList()
    private var filtered: List<AppEntry> = emptyList()
    private var favSet: Set<String> = emptySet()

    private lateinit var root: FrameLayout
    private lateinit var home: LinearLayout
    private lateinit var drawer: LinearLayout
    private lateinit var clock: TextView
    private lateinit var date: TextView
    private lateinit var info: TextView
    private lateinit var novaStatus: TextView
    private lateinit var novaReply: TextView
    private lateinit var novaInput: EditText
    private lateinit var favBox: LinearLayout
    private lateinit var torchBtn: TextView
    private lateinit var search: EditText
    private lateinit var countText: TextView
    private lateinit var list: ListView
    private val adapter = AppAdapter()
    private lateinit var gestures: GestureDetector

    private var battery = ""
    private var weather = ""
    private var weatherAt = 0L
    private var torchOn = false
    private var torchId: String? = null
    private val cam by lazy { getSystemService(Context.CAMERA_SERVICE) as CameraManager }

    private val timeRx = object : BroadcastReceiver() {
        override fun onReceive(c: Context?, i: Intent?) = updateClock()
    }

    private val batteryRx = object : BroadcastReceiver() {
        override fun onReceive(c: Context?, i: Intent?) {
            if (i == null) return
            val lvl = i.getIntExtra(BatteryManager.EXTRA_LEVEL, -1)
            val scale = i.getIntExtra(BatteryManager.EXTRA_SCALE, 100)
            val st = i.getIntExtra(BatteryManager.EXTRA_STATUS, -1)
            val charging = st == BatteryManager.BATTERY_STATUS_CHARGING || st == BatteryManager.BATTERY_STATUS_FULL
            battery = if (lvl >= 0) "${lvl * 100 / scale}%" + (if (charging) " заряжается" else "") else ""
            updateInfo()
        }
    }

    private val pkgRx = object : BroadcastReceiver() {
        override fun onReceive(c: Context?, i: Intent?) = loadApps()
    }

    private val novaTick = object : Runnable {
        override fun run() {
            refreshNova()
            main.postDelayed(this, 60_000)
        }
    }

    // ---------- lifecycle ----------

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        prefs = Prefs(this)
        buildUi()
        setContentView(root)
        gestures = GestureDetector(this, FlingListener())

        reg(timeRx, IntentFilter().apply {
            addAction(Intent.ACTION_TIME_TICK)
            addAction(Intent.ACTION_TIME_CHANGED)
            addAction(Intent.ACTION_TIMEZONE_CHANGED)
        })
        reg(batteryRx, IntentFilter(Intent.ACTION_BATTERY_CHANGED))
        reg(pkgRx, IntentFilter().apply {
            addAction(Intent.ACTION_PACKAGE_ADDED)
            addAction(Intent.ACTION_PACKAGE_REMOVED)
            addAction(Intent.ACTION_PACKAGE_CHANGED)
            addDataScheme("package")
        })
        setupTorch()
        loadApps()
    }

    override fun onResume() {
        super.onResume()
        updateClock()
        refreshWeather()
        main.removeCallbacks(novaTick)
        main.post(novaTick)
    }

    override fun onPause() {
        super.onPause()
        main.removeCallbacks(novaTick)
    }

    override fun onDestroy() {
        super.onDestroy()
        listOf(timeRx, batteryRx, pkgRx).forEach { rx -> try { unregisterReceiver(rx) } catch (e: Exception) { } }
        io.shutdown()
        net.shutdown()
    }

    override fun onNewIntent(intent: Intent?) {
        super.onNewIntent(intent)
        // Кнопка «Домой», когда лаунчер уже открыт
        if (drawer.visibility == View.VISIBLE) closeDrawer()
        hideKeyboard(root)
    }

    @Deprecated("Deprecated in Java")
    override fun onBackPressed() {
        if (drawer.visibility == View.VISIBLE) closeDrawer()
    }

    override fun dispatchTouchEvent(ev: MotionEvent): Boolean {
        gestures.onTouchEvent(ev)
        return super.dispatchTouchEvent(ev)
    }

    private fun reg(rx: BroadcastReceiver, f: IntentFilter) {
        if (Build.VERSION.SDK_INT >= 33) registerReceiver(rx, f, Context.RECEIVER_EXPORTED)
        else registerReceiver(rx, f)
    }

    // ---------- UI ----------

    private fun dp(v: Int): Int = (v * resources.displayMetrics.density).toInt()

    private fun label(text: String, size: Float, color: Int = fg, tf: Typeface = light): TextView =
        TextView(this).apply {
            this.text = text
            textSize = size
            setTextColor(color)
            typeface = tf
        }

    private fun border(): GradientDrawable = GradientDrawable().apply {
        setColor(Color.BLACK)
        setStroke(dp(1), line)
        cornerRadius = dp(2).toFloat()
    }

    private fun filled(): GradientDrawable = GradientDrawable().apply {
        setColor(Color.WHITE)
        cornerRadius = dp(2).toFloat()
    }

    private fun tile(text: String, onClick: () -> Unit): TextView = label(text, 11f, fg, medium).apply {
        letterSpacing = 0.12f
        gravity = Gravity.CENTER
        setPadding(dp(2), dp(12), dp(2), dp(12))
        background = border()
        setOnClickListener { onClick() }
    }

    private fun section(title: String): TextView = label(title, 11f, dim, medium).apply {
        letterSpacing = 0.25f
        setPadding(0, dp(22), 0, dp(8))
    }

    private fun matchWrap() = LinearLayout.LayoutParams(match, wrap)

    private fun watcher(f: (String) -> Unit) = object : TextWatcher {
        override fun afterTextChanged(s: Editable?) = f(s?.toString() ?: "")
        override fun beforeTextChanged(s: CharSequence?, start: Int, count: Int, after: Int) {}
        override fun onTextChanged(s: CharSequence?, start: Int, before: Int, count: Int) {}
    }

    private fun tileRow(vararg tiles: TextView): LinearLayout {
        val row = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL }
        tiles.forEachIndexed { i, v ->
            row.addView(v, LinearLayout.LayoutParams(0, wrap, 1f).apply { if (i > 0) marginStart = dp(6) })
        }
        return row
    }

    @SuppressLint("ClickableViewAccessibility")
    private fun buildUi() {
        root = FrameLayout(this).apply { setBackgroundColor(Color.BLACK) }

        // ----- главный экран -----
        home = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(24), dp(52), dp(24), dp(20))
        }
        clock = label("", 80f, fg, thin).apply { includeFontPadding = false }
        date = label("", 16f, dim)
        info = label("", 13f, dim).apply { setPadding(0, dp(6), 0, 0) }
        home.addView(clock, matchWrap())
        home.addView(date)
        home.addView(info)

        val clockGest = GestureDetector(this, object : GestureDetector.SimpleOnGestureListener() {
            override fun onDown(e: MotionEvent): Boolean = true
            override fun onDoubleTap(e: MotionEvent): Boolean {
                lockScreen(); return true
            }
            override fun onSingleTapConfirmed(e: MotionEvent): Boolean {
                safeStart(Intent(AlarmClock.ACTION_SHOW_ALARMS)); return true
            }
            override fun onLongPress(e: MotionEvent) = openSettings()
        })
        clock.setOnTouchListener { _, e -> clockGest.onTouchEvent(e) }
        info.setOnClickListener { weatherAt = 0; refreshWeather() }

        // ----- Нова -----
        home.addView(section("НОВА"))
        val novaBox = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            background = border()
            setPadding(dp(14), dp(12), dp(10), dp(6))
        }
        novaStatus = label("проверка…", 11f, dim, medium).apply { letterSpacing = 0.12f }
        novaStatus.setOnClickListener { openNovaApp() }
        novaReply = label(prefs.lastReply, 15f, fg).apply {
            setPadding(0, dp(8), 0, dp(4))
            maxLines = 5
            ellipsize = TextUtils.TruncateAt.END
            visibility = if (prefs.lastReply.isEmpty()) View.GONE else View.VISIBLE
        }
        novaReply.setOnClickListener { showFullReply() }
        novaInput = EditText(this).apply {
            hint = "Написать Нове"
            setHintTextColor(dim2)
            setTextColor(fg)
            textSize = 15f
            background = null
            setSingleLine(true)
            imeOptions = EditorInfo.IME_ACTION_SEND
            setOnEditorActionListener { _, id, _ ->
                if (id == EditorInfo.IME_ACTION_SEND) { sendNova(); true } else false
            }
        }
        val novaRow = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
        }
        novaRow.addView(novaInput, LinearLayout.LayoutParams(0, wrap, 1f))
        novaRow.addView(label("→", 22f, fg).apply {
            setPadding(dp(14), dp(4), dp(8), dp(4))
            setOnClickListener { sendNova() }
        })
        novaBox.addView(novaStatus)
        novaBox.addView(novaReply)
        novaBox.addView(novaRow, matchWrap())
        home.addView(novaBox, matchWrap())

        // ----- быстрые действия -----
        home.addView(section("БЫСТРО"))
        torchBtn = tile("ФОНАРЬ") { toggleTorch() }
        home.addView(tileRow(
            torchBtn,
            tile("КАМЕРА") { safeStart(Intent(MediaStore.INTENT_ACTION_STILL_IMAGE_CAMERA)) },
            tile("TERMUX") { launchPackage("com.termux") },
            tile("НАСТР") { safeStart(Intent(Settings.ACTION_SETTINGS)) }
        ), matchWrap())
        val row2 = tileRow(
            tile("WI-FI") { safeStart(Intent("android.settings.panel.action.WIFI")) },
            tile("BT") { safeStart(Intent(Settings.ACTION_BLUETOOTH_SETTINGS)) },
            tile("ЗВУК") { safeStart(Intent("android.settings.panel.action.VOLUME")) },
            tile("БУДИЛЬН") { safeStart(Intent(AlarmClock.ACTION_SHOW_ALARMS)) }
        )
        home.addView(row2, matchWrap().apply { topMargin = dp(6) })

        // ----- избранное -----
        home.addView(section("ИЗБРАННОЕ"))
        favBox = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        home.addView(favBox, matchWrap())

        // ----- заметка -----
        home.addView(section("ЗАМЕТКА"))
        val notes = EditText(this).apply {
            setText(prefs.note)
            hint = "Список дел, мысли, коды…"
            setHintTextColor(dim2)
            setTextColor(fg)
            textSize = 14f
            gravity = Gravity.TOP or Gravity.START
            background = border()
            setPadding(dp(12), dp(10), dp(12), dp(10))
            addTextChangedListener(watcher { prefs.note = it })
        }
        home.addView(notes, LinearLayout.LayoutParams(match, 0, 1f).apply { bottomMargin = dp(10) })
        home.addView(label("↑ приложения   ↓ уведомления   2× по часам — блок", 11f, dim2).apply {
            gravity = Gravity.CENTER
        }, matchWrap())

        // ----- список приложений -----
        drawer = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setBackgroundColor(Color.BLACK)
            setPadding(dp(20), dp(48), dp(20), 0)
            visibility = View.GONE
            isClickable = true
        }
        search = EditText(this).apply {
            hint = "Поиск"
            setHintTextColor(dim2)
            setTextColor(fg)
            textSize = 22f
            typeface = light
            background = null
            setSingleLine(true)
            imeOptions = EditorInfo.IME_ACTION_GO
            addTextChangedListener(watcher { filter(it) })
            setOnEditorActionListener { _, _, _ ->
                filtered.firstOrNull()?.let { launch(it) }
                true
            }
        }
        countText = label("", 11f, dim, medium).apply {
            letterSpacing = 0.2f
            setPadding(0, dp(2), 0, dp(10))
        }
        list = ListView(this).apply {
            divider = null
            isVerticalScrollBarEnabled = false
            adapter = this@MainActivity.adapter
            setOnItemClickListener { _, _, pos, _ -> launch(filtered[pos]) }
            setOnItemLongClickListener { _, _, pos, _ -> appMenu(filtered[pos]); true }
        }
        drawer.addView(search, matchWrap())
        drawer.addView(View(this).apply { setBackgroundColor(line) }, LinearLayout.LayoutParams(match, dp(1)))
        drawer.addView(countText)
        drawer.addView(list, LinearLayout.LayoutParams(match, 0, 1f))

        root.addView(home, FrameLayout.LayoutParams(match, match))
        root.addView(drawer, FrameLayout.LayoutParams(match, match))
    }

    // ---------- жесты ----------

    private inner class FlingListener : GestureDetector.SimpleOnGestureListener() {
        override fun onFling(e1: MotionEvent?, e2: MotionEvent, velocityX: Float, velocityY: Float): Boolean {
            if (e1 == null) return false
            val dx = e2.x - e1.x
            val dy = e2.y - e1.y
            val min = dp(70).toFloat()
            val drawerOpen = drawer.visibility == View.VISIBLE
            if (abs(dy) > abs(dx)) {
                if (abs(dy) < min || abs(velocityY) < 500f) return false
                if (drawerOpen) {
                    if (dy > 0 && !list.canScrollVertically(-1)) {
                        closeDrawer(); return true
                    }
                    return false
                }
                if (dy < 0) openDrawer() else expandNotifications()
                return true
            }
            if (!drawerOpen && abs(dx) > min * 1.5f && abs(velocityX) > 500f) {
                val key = if (dx < 0) prefs.swipeLeft else prefs.swipeRight
                if (key.isNotEmpty()) launchKey(key)
                else toast("Назначь приложение: долгое нажатие в списке → «Свайп…»")
                return true
            }
            return false
        }
    }

    private fun openDrawer() {
        hideKeyboard(root)
        search.setText("")
        drawer.visibility = View.VISIBLE
        drawer.alpha = 0f
        drawer.translationY = dp(60).toFloat()
        drawer.animate().alpha(1f).translationY(0f).setDuration(170).start()
        list.setSelection(0)
        search.requestFocus()
        main.postDelayed({
            val imm = getSystemService(Context.INPUT_METHOD_SERVICE) as InputMethodManager
            imm.showSoftInput(search, InputMethodManager.SHOW_IMPLICIT)
        }, 120)
    }

    private fun closeDrawer() {
        hideKeyboard(search)
        drawer.animate().alpha(0f).translationY(dp(60).toFloat()).setDuration(140)
            .withEndAction { drawer.visibility = View.GONE }.start()
    }

    private fun hideKeyboard(v: View) {
        val imm = getSystemService(Context.INPUT_METHOD_SERVICE) as InputMethodManager
        imm.hideSoftInputFromWindow(v.windowToken, 0)
        v.clearFocus()
    }

    @SuppressLint("WrongConstant")
    private fun expandNotifications() {
        try {
            val sb = getSystemService("statusbar")
            Class.forName("android.app.StatusBarManager").getMethod("expandNotificationsPanel").invoke(sb)
        } catch (e: Exception) {
            toast("Не удалось открыть шторку")
        }
    }

    private fun lockScreen() {
        if (!LockService.lock()) {
            toast("Включи «Nova Home — блокировка» в Спец. возможностях")
            safeStart(Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS))
        }
    }

    // ---------- приложения ----------

    private fun loadApps() {
        io.execute {
            val pm = packageManager
            val intent = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER)
            val collator = Collator.getInstance(Locale("ru"))
            val loaded = pm.queryIntentActivities(intent, 0)
                .filter { it.activityInfo.packageName != packageName }
                .map {
                    val ai = it.activityInfo
                    AppEntry(it.loadLabel(pm).toString(), ComponentName(ai.packageName, ai.name), it.loadIcon(pm))
                }
                .sortedWith(compareBy(collator) { it.label })
            main.post {
                apps = loaded
                filter(search.text.toString())
                renderFavorites()
            }
        }
    }

    private fun filter(q: String) {
        val s = q.trim().lowercase()
        filtered = if (s.isEmpty()) apps
        else apps.filter { it.label.lowercase().contains(s) || it.component.packageName.contains(s) }
            .sortedBy { if (it.label.lowercase().startsWith(s)) 0 else 1 }
        countText.text = if (s.isEmpty()) "ВСЕ ПРИЛОЖЕНИЯ · ${apps.size}" else "НАЙДЕНО · ${filtered.size}"
        adapter.notifyDataSetChanged()
    }

    private fun renderFavorites() {
        val favs = prefs.favorites
        favSet = favs.toSet()
        favBox.removeAllViews()
        val byKey = apps.associateBy { it.key }
        val items = favs.mapNotNull { byKey[it] }
        if (items.isEmpty()) {
            favBox.addView(label("Долгое нажатие на приложение в списке → «В избранное»", 13f, dim2))
            return
        }
        items.take(7).forEach { a ->
            favBox.addView(label(a.label, 20f, fg).apply {
                setPadding(0, dp(5), 0, dp(5))
                setOnClickListener { launch(a) }
                setOnLongClickListener { appMenu(a); true }
            })
        }
    }

    private fun launch(a: AppEntry) = launchComponent(a.component)

    private fun launchComponent(cn: ComponentName) {
        try {
            startActivity(
                Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER).setComponent(cn)
                    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_RESET_TASK_IF_NEEDED)
            )
            if (drawer.visibility == View.VISIBLE) main.postDelayed({ closeDrawer() }, 300)
        } catch (e: Exception) {
            toast("Не удалось открыть")
        }
    }

    private fun launchKey(key: String) {
        val cn = ComponentName.unflattenFromString(key)
        if (cn == null) toast("Приложение не найдено") else launchComponent(cn)
    }

    private fun launchPackage(pkg: String) {
        val i = packageManager.getLaunchIntentForPackage(pkg)
        if (i == null) toast("$pkg не установлен") else safeStart(i)
    }

    private fun safeStart(i: Intent) {
        try {
            startActivity(i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        } catch (e: Exception) {
            toast("Не удалось открыть")
        }
    }

    private fun appMenu(a: AppEntry) {
        val fav = a.key in favSet
        val opts = arrayOf(
            if (fav) "Убрать из избранного" else "В избранное",
            "Свайп влево → это приложение",
            "Свайп вправо → это приложение",
            "Сделать приложением Новы",
            "О приложении",
            "Удалить"
        )
        AlertDialog.Builder(this, android.R.style.Theme_Material_Dialog_Alert)
            .setTitle(a.label)
            .setItems(opts) { _, which ->
                when (which) {
                    0 -> {
                        prefs.favorites = if (fav) prefs.favorites - a.key else prefs.favorites + a.key
                        renderFavorites()
                        adapter.notifyDataSetChanged()
                    }
                    1 -> { prefs.swipeLeft = a.key; toast("Свайп влево → ${a.label}") }
                    2 -> { prefs.swipeRight = a.key; toast("Свайп вправо → ${a.label}") }
                    3 -> { prefs.novaApp = a.key; toast("Нажатие на статус Новы откроет ${a.label}") }
                    4 -> safeStart(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:${a.component.packageName}")))
                    5 -> safeStart(Intent(Intent.ACTION_DELETE, Uri.parse("package:${a.component.packageName}")))
                }
            }
            .show()
    }

    private inner class AppAdapter : BaseAdapter() {
        override fun getCount(): Int = filtered.size
        override fun getItem(position: Int): Any = filtered[position]
        override fun getItemId(position: Int): Long = position.toLong()

        override fun getView(position: Int, convertView: View?, parent: ViewGroup?): View {
            val row = (convertView as? LinearLayout) ?: LinearLayout(this@MainActivity).apply {
                orientation = LinearLayout.HORIZONTAL
                gravity = Gravity.CENTER_VERTICAL
                setPadding(0, dp(9), 0, dp(9))
                addView(ImageView(this@MainActivity).apply { colorFilter = gray }, LinearLayout.LayoutParams(dp(34), dp(34)))
                addView(label("", 18f, fg).apply { setPadding(dp(16), 0, 0, 0) }, LinearLayout.LayoutParams(0, wrap, 1f))
            }
            val a = filtered[position]
            (row.getChildAt(0) as ImageView).setImageDrawable(a.icon)
            (row.getChildAt(1) as TextView).text = if (a.key in favSet) "${a.label}  ·" else a.label
            return row
        }
    }

    // ---------- часы, батарея, погода ----------

    private fun updateClock() {
        val now = Date()
        clock.text = SimpleDateFormat("HH:mm", Locale.getDefault()).format(now)
        date.text = SimpleDateFormat("EEEE, d MMMM", Locale("ru")).format(now)
            .replaceFirstChar { it.uppercase() }
    }

    private fun updateInfo() {
        info.text = listOf(battery, weather).filter { it.isNotEmpty() }.joinToString("    ")
    }

    private fun refreshWeather() {
        if (weather.isNotEmpty() && System.currentTimeMillis() - weatherAt < 30 * 60 * 1000L) return
        val lat = prefs.lat
        val lon = prefs.lon
        val city = prefs.city
        net.execute {
            val w = try { Weather.fetch(lat, lon) } catch (e: Exception) { null }
            main.post {
                if (w != null) {
                    weather = "$city $w"
                    weatherAt = System.currentTimeMillis()
                } else if (weather.isEmpty()) {
                    weather = "$city · нет данных"
                }
                updateInfo()
            }
        }
    }

    // ---------- Нова ----------

    private fun refreshNova() {
        val url = prefs.novaUrl
        val path = prefs.novaStatusPath
        net.execute {
            val s = NovaClient.status(url, path)
            main.post {
                novaStatus.text = if (s != null) "НОВА · ${s.take(40).uppercase()}" else "НОВА · ОФЛАЙН"
                novaStatus.setTextColor(if (s != null) fg else dim)
            }
        }
    }

    private fun sendNova() {
        val msg = novaInput.text.toString().trim()
        if (msg.isEmpty()) return
        novaInput.setText("")
        hideKeyboard(novaInput)
        novaReply.visibility = View.VISIBLE
        novaReply.text = "…"
        val url = prefs.novaUrl
        val path = prefs.novaChatPath
        net.execute {
            val r = try {
                NovaClient.chat(url, path, msg)
            } catch (e: Exception) {
                "Нет связи с Новой (${e.javaClass.simpleName}). Мост в Termux запущен?"
            }
            main.post {
                novaReply.text = r
                prefs.lastReply = r.take(2000)
            }
        }
    }

    private fun showFullReply() {
        val tv = label(novaReply.text.toString(), 15f, fg).apply {
            setPadding(dp(22), dp(12), dp(22), dp(12))
            setTextIsSelectable(true)
        }
        AlertDialog.Builder(this, android.R.style.Theme_Material_Dialog_Alert)
            .setTitle("Нова")
            .setView(ScrollView(this).apply { addView(tv) })
            .setPositiveButton("OK", null)
            .show()
    }

    private fun openNovaApp() {
        val k = prefs.novaApp
        if (k.isNotEmpty()) launchKey(k)
        else toast("Выбери Nova Panel: долгое нажатие в списке → «Сделать приложением Новы»")
    }

    // ---------- фонарь ----------

    private fun setupTorch() {
        try {
            torchId = cam.cameraIdList.firstOrNull {
                cam.getCameraCharacteristics(it).get(CameraCharacteristics.FLASH_INFO_AVAILABLE) == true
            }
            cam.registerTorchCallback(object : CameraManager.TorchCallback() {
                override fun onTorchModeChanged(cameraId: String, enabled: Boolean) {
                    if (cameraId != torchId) return
                    torchOn = enabled
                    torchBtn.setTextColor(if (enabled) Color.BLACK else fg)
                    torchBtn.background = if (enabled) filled() else border()
                }
            }, main)
        } catch (e: Exception) {
        }
    }

    private fun toggleTorch() {
        val id = torchId ?: return toast("Нет вспышки")
        try {
            cam.setTorchMode(id, !torchOn)
        } catch (e: Exception) {
            toast("Фонарь сейчас занят")
        }
    }

    // ---------- настройки ----------

    private fun openSettings() {
        val box = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(22), dp(8), dp(22), 0)
        }
        fun field(title: String, value: String): EditText {
            box.addView(label(title, 12f, dim).apply { setPadding(0, dp(10), 0, 0) })
            val e = EditText(this).apply {
                setText(value)
                setTextColor(fg)
                textSize = 15f
                setSingleLine(true)
            }
            box.addView(e, matchWrap())
            return e
        }
        val city = field("Город", prefs.city)
        val lat = field("Широта", prefs.lat)
        val lon = field("Долгота", prefs.lon)
        val url = field("Адрес моста Новы", prefs.novaUrl)
        val st = field("Путь статуса", prefs.novaStatusPath)
        val chat = field("Путь чата", prefs.novaChatPath)

        AlertDialog.Builder(this, android.R.style.Theme_Material_Dialog_Alert)
            .setTitle("Nova Home")
            .setView(ScrollView(this).apply { addView(box) })
            .setPositiveButton("Сохранить") { _, _ ->
                prefs.city = city.text.toString().trim()
                prefs.lat = lat.text.toString().trim().replace(',', '.')
                prefs.lon = lon.text.toString().trim().replace(',', '.')
                prefs.novaUrl = url.text.toString().trim()
                prefs.novaStatusPath = st.text.toString().trim()
                prefs.novaChatPath = chat.text.toString().trim()
                weather = ""
                weatherAt = 0
                refreshWeather()
                refreshNova()
            }
            .setNeutralButton("Лаунчер по умолч.") { _, _ -> safeStart(Intent(Settings.ACTION_HOME_SETTINGS)) }
            .setNegativeButton("Отмена", null)
            .show()
    }

    private fun toast(s: String) {
        Toast.makeText(this, s, Toast.LENGTH_SHORT).show()
    }
}
