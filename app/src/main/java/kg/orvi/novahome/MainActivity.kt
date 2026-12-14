package kg.orvi.novahome

import android.animation.ObjectAnimator
import android.animation.ValueAnimator
import android.annotation.SuppressLint
import android.app.Activity
import android.app.ActivityOptions
import android.app.AlarmManager
import android.app.AlertDialog
import android.content.BroadcastReceiver
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.res.ColorStateList
import android.graphics.Color
import android.graphics.drawable.Drawable
import android.hardware.camera2.CameraCharacteristics
import android.hardware.camera2.CameraManager
import android.media.MediaMetadata
import android.media.session.MediaController
import android.media.session.PlaybackState
import android.net.Uri
import android.os.BatteryManager
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.provider.AlarmClock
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
import android.widget.CheckBox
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
import java.util.Calendar
import java.util.Date
import java.util.Locale
import java.util.concurrent.Executors
import kotlin.math.abs

data class AppEntry(val label: String, val component: ComponentName, val icon: Drawable) {
    val key: String get() = component.flattenToString()
}

class MainActivity : Activity() {

    private enum class Page { HOME, FAV, DRAWER }

    private var page = Page.HOME
    private val wrap = ViewGroup.LayoutParams.WRAP_CONTENT
    private val match = ViewGroup.LayoutParams.MATCH_PARENT
    private val gray = android.graphics.ColorMatrixColorFilter(android.graphics.ColorMatrix().apply { setSaturation(0f) })

    private lateinit var prefs: Prefs
    private val main = Handler(Looper.getMainLooper())
    private val io = Executors.newSingleThreadExecutor()
    private val net = Executors.newCachedThreadPool()

    private var apps: List<AppEntry> = emptyList()
    private var filtered: List<AppEntry> = emptyList()
    private var favSet: Set<String> = emptySet()

    private lateinit var root: FrameLayout
    private lateinit var home: LinearLayout
    private lateinit var favPage: LinearLayout
    private lateinit var drawer: LinearLayout
    private lateinit var clock: TextView
    private lateinit var dateLine: TextView
    private lateinit var novaDot: View
    private lateinit var novaStatus: TextView
    private lateinit var novaReply: TextView
    private lateinit var novaInput: EditText
    private lateinit var reinaLine: TextView
    private lateinit var mediaCard: View
    private lateinit var mediaTitle: TextView
    private lateinit var mediaArtist: TextView
    private lateinit var mediaProgress: ProgressLine
    private lateinit var mediaPlay: ImageView
    private lateinit var notifBox: LinearLayout
    private lateinit var alarmLine: TextView
    private lateinit var dock: LinearLayout
    private lateinit var favList: LinearLayout
    private lateinit var torchIcon: ImageView
    private lateinit var search: EditText
    private lateinit var countText: TextView
    private lateinit var list: ListView
    private val adapter = AppAdapter()
    private lateinit var gestures: GestureDetector

    private var batteryPct = -1
    private var weatherNow: WeatherNow? = null
    private var weatherAt = 0L
    private var torchOn = false
    private var torchId: String? = null
    private var dotAnim: ObjectAnimator? = null
    private var typingJob: Runnable? = null
    private var currentMedia: MediaController? = null
    private val cam by lazy { getSystemService(Context.CAMERA_SERVICE) as CameraManager }

    private val timeRx = object : BroadcastReceiver() {
        override fun onReceive(c: Context?, i: Intent?) = onTick()
    }

    private val batteryRx = object : BroadcastReceiver() {
        override fun onReceive(c: Context?, i: Intent?) {
            if (i == null) return
            val lvl = i.getIntExtra(BatteryManager.EXTRA_LEVEL, -1)
            val scale = i.getIntExtra(BatteryManager.EXTRA_SCALE, 100)
            batteryPct = if (lvl >= 0 && scale > 0) lvl * 100 / scale else -1
            updateDateLine()
        }
    }

    private val pkgRx = object : BroadcastReceiver() {
        override fun onReceive(c: Context?, i: Intent?) = loadApps()
    }

    private val notifListener: () -> Unit = { main.post { renderNotifs(); updateMedia() } }

    private val novaTick = object : Runnable {
        override fun run() {
            refreshNova()
            main.postDelayed(this, 60_000)
        }
    }

    private val mediaTick = object : Runnable {
        override fun run() {
            updateMedia()
            main.postDelayed(this, 1000)
        }
    }

    // ================= lifecycle =================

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
        onTick()
        refreshWeather()
        NotifService.listeners.add(notifListener)
        renderNotifs()
        main.removeCallbacks(novaTick)
        main.post(novaTick)
        main.removeCallbacks(mediaTick)
        main.post(mediaTick)
    }

    override fun onPause() {
        super.onPause()
        NotifService.listeners.remove(notifListener)
        main.removeCallbacks(novaTick)
        main.removeCallbacks(mediaTick)
    }

    override fun onDestroy() {
        super.onDestroy()
        listOf(timeRx, batteryRx, pkgRx).forEach { rx ->
            try { unregisterReceiver(rx) } catch (e: Exception) { }
        }
        io.shutdown()
        net.shutdown()
    }

    override fun onNewIntent(intent: Intent?) {
        super.onNewIntent(intent)
        show(Page.HOME)
        hideKeyboard(root)
    }

    @Deprecated("Deprecated in Java")
    override fun onBackPressed() {
        if (page != Page.HOME) show(Page.HOME)
    }

    override fun dispatchTouchEvent(ev: MotionEvent): Boolean {
        gestures.onTouchEvent(ev)
        return super.dispatchTouchEvent(ev)
    }

    private fun reg(rx: BroadcastReceiver, f: IntentFilter) {
        if (Build.VERSION.SDK_INT >= 33) registerReceiver(rx, f, Context.RECEIVER_EXPORTED)
        else registerReceiver(rx, f)
    }

    private fun onTick() {
        updateClock()
        updateDateLine()
        updateAlarm()
        applyNight()
    }

    // ================= UI =================

    private fun dp(v: Int): Int = Ui.dp(this, v.toFloat())

    private fun matchWrap() = LinearLayout.LayoutParams(match, wrap)

    private fun spacer(weight: Float) = View(this) to LinearLayout.LayoutParams(match, 0, weight)

    private fun icon(res: Int): ImageView = ImageView(this).apply { setImageResource(res) }

    private fun iconSlot(res: Int, size: Int = 22, onClick: () -> Unit): FrameLayout = FrameLayout(this).apply {
        setPadding(0, dp(10), 0, dp(10))
        addView(icon(res), FrameLayout.LayoutParams(dp(size), dp(size), Gravity.CENTER))
        setOnClickListener { onClick() }
    }

    private fun watcher(f: (String) -> Unit) = object : TextWatcher {
        override fun afterTextChanged(s: Editable?) = f(s?.toString() ?: "")
        override fun beforeTextChanged(s: CharSequence?, start: Int, count: Int, after: Int) {}
        override fun onTextChanged(s: CharSequence?, start: Int, before: Int, count: Int) {}
    }

    private fun buildUi() {
        root = FrameLayout(this).apply { setBackgroundColor(Color.BLACK) }
        buildHome()
        buildFavPage()
        buildDrawer()
        root.addView(home, FrameLayout.LayoutParams(match, match))
        root.addView(favPage, FrameLayout.LayoutParams(match, match))
        root.addView(drawer, FrameLayout.LayoutParams(match, match))
    }

    @SuppressLint("ClickableViewAccessibility")
    private fun buildHome() {
        home = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(30), dp(40), dp(30), dp(20))
        }
        spacer(1f).let { home.addView(it.first, it.second) }

        clock = Ui.text(this, "", 100f, Ui.FG, Ui.THIN).apply {
            gravity = Gravity.CENTER
            includeFontPadding = false
        }
        home.addView(clock, matchWrap())
        dateLine = Ui.caps(this, "", 12f, 0xFFBBBBBB.toInt()).apply {
            gravity = Gravity.CENTER
            setPadding(0, dp(10), 0, 0)
        }
        home.addView(dateLine, matchWrap())
        dateLine.setOnClickListener {
            val w = weatherNow
            if (w != null) toast("${prefs.city}: ${w.tempText}, ${w.desc}, ветер ${w.wind} км/ч")
            weatherAt = 0
            refreshWeather()
        }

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

        home.addView(View(this), LinearLayout.LayoutParams(match, dp(52)))

        // ---- Нова ----
        val novaContent = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        val head = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
        }
        novaDot = Ui.dot(this).apply { alpha = 0.3f }
        head.addView(novaDot, LinearLayout.LayoutParams(dp(6), dp(6)).apply { marginEnd = dp(8) })
        novaStatus = Ui.text(this, "Нова · проверка", 12f, Ui.DIM)
        head.addView(novaStatus)
        head.setOnClickListener { openNovaApp() }
        novaContent.addView(head, matchWrap())

        novaReply = Ui.text(this, prefs.lastReply, 15f, Ui.SOFT).apply {
            setLineSpacing(0f, 1.15f)
            maxLines = 4
            ellipsize = TextUtils.TruncateAt.END
            setPadding(0, dp(6), 0, 0)
            visibility = if (prefs.lastReply.isEmpty()) View.GONE else View.VISIBLE
            setOnClickListener { showFullReply() }
        }
        novaContent.addView(novaReply, matchWrap())

        novaInput = EditText(this).apply {
            hint = "Ответить…"
            setHintTextColor(Ui.DIM2)
            setTextColor(Ui.FG)
            textSize = 14f
            typeface = Ui.LIGHT
            background = null
            setPadding(0, dp(10), 0, dp(2))
            setSingleLine(true)
            imeOptions = EditorInfo.IME_ACTION_SEND
            setOnEditorActionListener { _, id, _ ->
                if (id == EditorInfo.IME_ACTION_SEND) { sendNova(); true } else false
            }
        }
        val inputRow = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
        }
        inputRow.addView(novaInput, LinearLayout.LayoutParams(0, wrap, 1f))
        inputRow.addView(Ui.text(this, "→", 18f, Ui.FG).apply {
            setPadding(dp(14), dp(8), dp(4), dp(2))
            setOnClickListener { sendNova() }
        })
        novaContent.addView(inputRow, matchWrap())
        home.addView(Ui.leftLine(this, novaContent), matchWrap())

        // ---- Рейна ----
        reinaLine = Ui.text(this, "РЕЙНА · …", 11f, Ui.DIM2, Ui.MEDIUM).apply {
            letterSpacing = 0.18f
            maxLines = 1
            ellipsize = TextUtils.TruncateAt.END
            setPadding(dp(18), dp(12), 0, dp(4))
            setOnClickListener { askReina() }
        }
        home.addView(reinaLine, matchWrap())

        // ---- плеер ----
        val mc = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        mc.addView(Ui.text(this, "Сейчас играет", 12f, Ui.DIM))
        mediaTitle = Ui.text(this, "", 15f, Ui.SOFT).apply {
            maxLines = 1
            ellipsize = TextUtils.TruncateAt.END
            setPadding(0, dp(6), 0, 0)
        }
        mediaArtist = Ui.text(this, "", 12f, Ui.DIM).apply {
            maxLines = 1
            ellipsize = TextUtils.TruncateAt.END
        }
        mediaProgress = ProgressLine(this)
        mc.addView(mediaTitle, matchWrap())
        mc.addView(mediaArtist, matchWrap())
        mc.addView(mediaProgress, LinearLayout.LayoutParams(match, dp(2)).apply { topMargin = dp(12) })
        val ctl = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL }
        mediaPlay = icon(R.drawable.ic_playbtn)
        val prev = icon(R.drawable.ic_prev)
        val next = icon(R.drawable.ic_next)
        listOf(prev, mediaPlay, next).forEachIndexed { i, v ->
            ctl.addView(v, LinearLayout.LayoutParams(dp(20), dp(20)).apply { if (i > 0) marginStart = dp(28) })
        }
        prev.setOnClickListener { currentMedia?.transportControls?.skipToPrevious(); refreshMediaSoon() }
        next.setOnClickListener { currentMedia?.transportControls?.skipToNext(); refreshMediaSoon() }
        mediaPlay.setOnClickListener {
            val m = currentMedia
            if (m != null) {
                if (m.playbackState?.state == PlaybackState.STATE_PLAYING) m.transportControls.pause()
                else m.transportControls.play()
            }
            refreshMediaSoon()
        }
        mc.addView(ctl, matchWrap().apply { topMargin = dp(12) })
        mediaCard = Ui.leftLine(this, mc).apply { visibility = View.GONE }
        home.addView(mediaCard, matchWrap().apply { topMargin = dp(24) })

        // ---- уведомления ----
        notifBox = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            visibility = View.GONE
        }
        home.addView(notifBox, matchWrap().apply { topMargin = dp(24) })

        // ---- будильник ----
        alarmLine = Ui.caps(this, "", 10f, Ui.DIM2).apply {
            gravity = Gravity.CENTER
            visibility = View.GONE
        }
        home.addView(alarmLine, matchWrap().apply { topMargin = dp(24) })

        spacer(1.3f).let { home.addView(it.first, it.second) }

        dock = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL }
        home.addView(dock, matchWrap())
    }

    private fun buildFavPage() {
        favPage = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setBackgroundColor(Color.BLACK)
            setPadding(dp(30), dp(60), dp(30), dp(24))
            visibility = View.GONE
            isClickable = true
        }
        favPage.addView(Ui.caps(this, "ИЗБРАННОЕ", 11f, Ui.DIM))
        favList = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        favPage.addView(favList, matchWrap().apply { topMargin = dp(30) })
        spacer(1f).let { favPage.addView(it.first, it.second) }

        torchIcon = icon(R.drawable.ic_torch)
        val torchSlot = FrameLayout(this).apply {
            setPadding(0, dp(10), 0, dp(10))
            addView(torchIcon, FrameLayout.LayoutParams(dp(22), dp(22), Gravity.CENTER))
            setOnClickListener { toggleTorch() }
        }
        val quick = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL }
        listOf(
            torchSlot,
            iconSlot(R.drawable.ic_wifi) { safeStart(Intent("android.settings.panel.action.WIFI")) },
            iconSlot(R.drawable.ic_bt) { safeStart(Intent(Settings.ACTION_BLUETOOTH_SETTINGS)) },
            iconSlot(R.drawable.ic_sound) { safeStart(Intent("android.settings.panel.action.VOLUME")) },
            iconSlot(R.drawable.ic_alarm) { safeStart(Intent(AlarmClock.ACTION_SHOW_ALARMS)) },
            iconSlot(R.drawable.ic_gear) { safeStart(Intent(Settings.ACTION_SETTINGS)) }
        ).forEach { quick.addView(it, LinearLayout.LayoutParams(0, wrap, 1f)) }
        favPage.addView(quick, matchWrap())

        favPage.addView(Ui.caps(this, "ЗАМЕТКА", 11f, Ui.DIM).apply { setPadding(0, dp(26), 0, dp(4)) })
        val notes = EditText(this).apply {
            setText(prefs.note)
            hint = "Список дел, мысли, коды…"
            setHintTextColor(Ui.DIM2)
            setTextColor(0xFFDDDDDD.toInt())
            textSize = 14f
            typeface = Ui.LIGHT
            gravity = Gravity.TOP or Gravity.START
            background = null
            setPadding(0, dp(4), 0, dp(4))
            minLines = 2
            maxLines = 6
            addTextChangedListener(watcher { prefs.note = it })
        }
        favPage.addView(notes, matchWrap())
    }

    private fun buildDrawer() {
        drawer = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setBackgroundColor(Color.BLACK)
            setPadding(dp(30), dp(56), dp(30), 0)
            visibility = View.GONE
            isClickable = true
        }
        drawer.addView(Ui.caps(this, "ПРИЛОЖЕНИЯ", 11f, Ui.DIM))
        search = EditText(this).apply {
            hint = "Поиск"
            setHintTextColor(Ui.DIM2)
            setTextColor(Ui.FG)
            textSize = 26f
            typeface = Ui.THIN
            background = null
            setPadding(0, dp(14), 0, dp(10))
            setSingleLine(true)
            imeOptions = EditorInfo.IME_ACTION_GO
            addTextChangedListener(watcher { filter(it) })
            setOnEditorActionListener { _, _, _ ->
                filtered.firstOrNull()?.let { launch(it) }
                true
            }
        }
        countText = Ui.caps(this, "", 10f, Ui.DIM2).apply { setPadding(0, dp(2), 0, dp(10)) }
        list = ListView(this).apply {
            divider = null
            isVerticalScrollBarEnabled = false
            adapter = this@MainActivity.adapter
            setOnItemClickListener { _, _, pos, _ -> launch(filtered[pos]) }
            setOnItemLongClickListener { _, _, pos, _ -> appMenu(filtered[pos]); true }
        }
        drawer.addView(search, matchWrap())
        drawer.addView(View(this).apply { setBackgroundColor(0xFF1E1E1E.toInt()) }, LinearLayout.LayoutParams(match, dp(1)))
        drawer.addView(countText)
        drawer.addView(list, LinearLayout.LayoutParams(match, 0, 1f))
    }

    // ================= страницы и жесты =================

    private fun show(p: Page) {
        if (p == page) return
        hideKeyboard(root)
        when (p) {
            Page.HOME -> if (page == Page.DRAWER) slideOut(drawer, true) else slideOut(favPage, false)
            Page.FAV -> {
                renderFavorites()
                slideIn(favPage, false)
            }
            Page.DRAWER -> {
                search.setText("")
                list.setSelection(0)
                slideIn(drawer, true)
                search.requestFocus()
                main.postDelayed({
                    val imm = getSystemService(Context.INPUT_METHOD_SERVICE) as InputMethodManager
                    imm.showSoftInput(search, InputMethodManager.SHOW_IMPLICIT)
                }, 120)
            }
        }
        page = p
    }

    private fun slideIn(v: View, vertical: Boolean) {
        v.visibility = View.VISIBLE
        v.alpha = 0f
        v.translationY = if (vertical) dp(60).toFloat() else 0f
        v.translationX = if (vertical) 0f else root.width * 0.25f
        v.animate().alpha(1f).translationX(0f).translationY(0f).setDuration(180).start()
    }

    private fun slideOut(v: View, vertical: Boolean) {
        v.animate().alpha(0f)
            .translationY(if (vertical) dp(60).toFloat() else 0f)
            .translationX(if (vertical) 0f else root.width * 0.25f)
            .setDuration(150)
            .withEndAction { v.visibility = View.GONE }
            .start()
    }

    private inner class FlingListener : GestureDetector.SimpleOnGestureListener() {
        override fun onFling(e1: MotionEvent?, e2: MotionEvent, velocityX: Float, velocityY: Float): Boolean {
            if (e1 == null) return false
            val dx = e2.x - e1.x
            val dy = e2.y - e1.y
            val min = dp(70).toFloat()
            val vertical = abs(dy) > abs(dx)
            return when (page) {
                Page.HOME -> flingHome(dx, dy, velocityX, velocityY, vertical, min)
                Page.FAV -> if (!vertical && dx > min && abs(velocityX) > 500f) { show(Page.HOME); true } else false
                Page.DRAWER -> if (vertical && dy > min && abs(velocityY) > 500f && !list.canScrollVertically(-1)) {
                    show(Page.HOME); true
                } else false
            }
        }
    }

    private fun flingHome(dx: Float, dy: Float, vx: Float, vy: Float, vertical: Boolean, min: Float): Boolean {
        if (vertical) {
            if (abs(dy) < min || abs(vy) < 500f) return false
            if (dy < 0) show(Page.DRAWER) else expandNotifications()
            return true
        }
        if (abs(dx) < min || abs(vx) < 500f) return false
        if (dx < 0) {
            show(Page.FAV)
        } else {
            val k = prefs.swipeRight
            if (k.isNotEmpty()) launchKey(k)
        }
        return true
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
        }
    }

    private fun lockScreen() {
        if (!LockService.lock()) {
            toast("Включи «Nova Home — блокировка» в Спец. возможностях")
            safeStart(Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS))
        }
    }

    private fun applyNight() {
        val h = Calendar.getInstance().get(Calendar.HOUR_OF_DAY)
        val night = prefs.nightMode && (h >= 23 || h < 7)
        home.alpha = if (night) 0.42f else 1f
    }

    // ================= приложения =================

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
                if (!prefs.dockInit) {
                    prefs.dock = Icons.defaultDock(apps)
                    prefs.dockInit = true
                }
                filter(search.text.toString())
                renderFavorites()
                renderDock()
            }
        }
    }

    private fun filter(q: String) {
        val s = q.trim().lowercase()
        filtered = if (s.isEmpty()) apps
        else apps.filter { it.label.lowercase().contains(s) || it.component.packageName.contains(s) }
            .sortedBy { if (it.label.lowercase().startsWith(s)) 0 else 1 }
        countText.text = if (s.isEmpty()) "ВСЕГО · ${apps.size}" else "НАЙДЕНО · ${filtered.size}"
        adapter.notifyDataSetChanged()
    }

    private fun renderFavorites() {
        val favs = prefs.favorites
        favSet = favs.toSet()
        favList.removeAllViews()
        val byKey = apps.associateBy { it.key }
        val items = favs.mapNotNull { byKey[it] }
        if (items.isEmpty()) {
            favList.addView(Ui.text(this, "Долгое нажатие на приложение в списке → «В избранное»", 14f, Ui.DIM2))
            return
        }
        items.take(8).forEachIndexed { i, a ->
            val row = LinearLayout(this).apply {
                orientation = LinearLayout.HORIZONTAL
                gravity = Gravity.BOTTOM
                setPadding(0, dp(8), 0, dp(8))
                setOnClickListener { launch(a) }
                setOnLongClickListener { appMenu(a); true }
            }
            row.addView(Ui.text(this, a.label, 30f, Ui.FG).apply {
                maxLines = 1
                ellipsize = TextUtils.TruncateAt.END
            }, LinearLayout.LayoutParams(0, wrap, 1f))
            row.addView(Ui.text(this, String.format(Locale.US, "%02d", i + 1), 12f, Ui.DIM2, Ui.MONO).apply {
                setPadding(dp(12), 0, 0, dp(6))
            })
            favList.addView(row, matchWrap())
        }
    }

    private fun renderDock() {
        dock.removeAllViews()
        val keys = prefs.dock
        val byKey = apps.associateBy { it.key }
        for (i in 0 until 6) {
            val app = byKey[keys[i]]
            val slot = FrameLayout(this).apply { setPadding(0, dp(12), 0, dp(12)) }
            slot.addView(dockIcon(app), FrameLayout.LayoutParams(dp(26), dp(26), Gravity.CENTER))
            slot.setOnClickListener { if (app != null) launch(app) else pickDockApp(i) }
            slot.setOnLongClickListener { dockMenu(i, app); true }
            dock.addView(slot, LinearLayout.LayoutParams(0, wrap, 1f))
        }
    }

    private fun dockIcon(app: AppEntry?): View {
        if (app == null) return Ui.text(this, "+", 18f, Ui.DIM2, Ui.THIN).apply { gravity = Gravity.CENTER }
        val res = if (app.key == prefs.novaApp) R.drawable.ic_nova else Icons.forPackage(app.component.packageName)
        if (res != null) return icon(res)
        return Ui.text(this, app.label.take(1).uppercase(), 12f, Ui.FG, Ui.LIGHT).apply {
            gravity = Gravity.CENTER
            background = Ui.ring(this@MainActivity, 0xFFBBBBBB.toInt())
        }
    }

    private fun setDock(slot: Int, key: String) {
        val d = prefs.dock.toMutableList()
        d[slot] = key
        prefs.dock = d
        renderDock()
    }

    private fun pickDockApp(slot: Int) {
        if (apps.isEmpty()) return
        AlertDialog.Builder(this, android.R.style.Theme_Material_Dialog_Alert)
            .setTitle("Слот ${slot + 1}")
            .setItems(apps.map { it.label }.toTypedArray()) { _, w -> setDock(slot, apps[w].key) }
            .show()
    }

    private fun dockMenu(slot: Int, app: AppEntry?) {
        AlertDialog.Builder(this, android.R.style.Theme_Material_Dialog_Alert)
            .setTitle(app?.label ?: "Слот ${slot + 1}")
            .setItems(arrayOf("Выбрать приложение", "Очистить слот")) { _, w ->
                if (w == 0) pickDockApp(slot) else setDock(slot, "")
            }
            .show()
    }

    private fun launch(a: AppEntry) = launchComponent(a.component)

    private fun launchComponent(cn: ComponentName) {
        try {
            startActivity(
                Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER).setComponent(cn)
                    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_RESET_TASK_IF_NEEDED)
            )
            if (page != Page.HOME) main.postDelayed({ show(Page.HOME) }, 300)
        } catch (e: Exception) {
            toast("Не удалось открыть")
        }
    }

    private fun launchKey(key: String) {
        val cn = ComponentName.unflattenFromString(key)
        if (cn == null) toast("Приложение не найдено") else launchComponent(cn)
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
            "Поставить в док…",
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
                    1 -> chooseDockSlot(a)
                    2 -> { prefs.swipeRight = a.key; toast("Свайп вправо → ${a.label}") }
                    3 -> { prefs.novaApp = a.key; renderDock(); toast("Нажатие на «Нова» откроет ${a.label}") }
                    4 -> safeStart(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:${a.component.packageName}")))
                    5 -> safeStart(Intent(Intent.ACTION_DELETE, Uri.parse("package:${a.component.packageName}")))
                }
            }
            .show()
    }

    private fun chooseDockSlot(a: AppEntry) {
        val byKey = apps.associateBy { it.key }
        val names = prefs.dock.mapIndexed { i, k -> "${i + 1}. ${byKey[k]?.label ?: "пусто"}" }.toTypedArray()
        AlertDialog.Builder(this, android.R.style.Theme_Material_Dialog_Alert)
            .setTitle("Куда поставить ${a.label}?")
            .setItems(names) { _, w -> setDock(w, a.key) }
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
                setPadding(0, dp(10), 0, dp(10))
                addView(ImageView(this@MainActivity).apply {
                    colorFilter = gray
                    alpha = 0.85f
                }, LinearLayout.LayoutParams(dp(30), dp(30)))
                addView(Ui.text(this@MainActivity, "", 19f, Ui.FG).apply { setPadding(dp(18), 0, 0, 0) },
                    LinearLayout.LayoutParams(0, wrap, 1f))
            }
            val a = filtered[position]
            (row.getChildAt(0) as ImageView).setImageDrawable(a.icon)
            (row.getChildAt(1) as TextView).text = if (a.key in favSet) "${a.label}  ·" else a.label
            return row
        }
    }

    // ================= часы, дата, погода, будильник =================

    private fun updateClock() {
        clock.text = SimpleDateFormat("HH:mm", Locale.getDefault()).format(Date())
    }

    private fun updateDateLine() {
        val parts = mutableListOf(SimpleDateFormat("EE, d MMM", Locale("ru")).format(Date()).uppercase())
        weatherNow?.let { parts.add("${it.tempText} ${prefs.city.uppercase()}") }
        if (batteryPct >= 0) parts.add("$batteryPct%")
        dateLine.text = parts.joinToString("  ·  ")
    }

    private fun refreshWeather() {
        if (weatherNow != null && System.currentTimeMillis() - weatherAt < 30 * 60 * 1000L) return
        val lat = prefs.lat
        val lon = prefs.lon
        net.execute {
            val w = try { Weather.fetch(lat, lon) } catch (e: Exception) { null }
            main.post {
                if (w != null) {
                    weatherNow = w
                    weatherAt = System.currentTimeMillis()
                }
                updateDateLine()
            }
        }
    }

    private fun updateAlarm() {
        val next = (getSystemService(Context.ALARM_SERVICE) as AlarmManager).nextAlarmClock?.triggerTime
        val now = System.currentTimeMillis()
        if (next == null || next < now || next - now > 12 * 3600_000L) {
            alarmLine.visibility = View.GONE
            return
        }
        val mins = (next - now) / 60000
        val at = SimpleDateFormat("HH:mm", Locale.getDefault()).format(Date(next))
        alarmLine.text = "БУДИЛЬНИК $at · ЧЕРЕЗ ${mins / 60} Ч ${mins % 60} МИН"
        alarmLine.visibility = View.VISIBLE
    }

    // ================= уведомления и плеер =================

    private fun renderNotifs() {
        val items = NotifService.items
        notifBox.removeAllViews()
        if (items.isEmpty()) {
            notifBox.visibility = View.GONE
            return
        }
        notifBox.visibility = View.VISIBLE
        notifBox.addView(Ui.caps(this, "УВЕДОМЛЕНИЯ · ${items.size}", 10f, Ui.DIM).apply { setPadding(0, 0, 0, dp(4)) })
        items.take(3).forEach { n ->
            val row = LinearLayout(this).apply {
                orientation = LinearLayout.HORIZONTAL
                gravity = Gravity.CENTER_VERTICAL
                setPadding(0, dp(9), 0, dp(9))
                setOnClickListener { openNotif(n) }
            }
            row.addView(Ui.text(this, n.app.take(2).uppercase(), 9f, 0xFFAAAAAA.toInt(), Ui.MEDIUM).apply {
                gravity = Gravity.CENTER
                background = Ui.ring(this@MainActivity, 0xFF444444.toInt())
            }, LinearLayout.LayoutParams(dp(28), dp(28)))
            val col = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
            col.addView(Ui.text(this, "${n.app} · ${ago(n.time)}", 12f, Ui.DIM))
            col.addView(Ui.text(this, listOf(n.title, n.text).filter { it.isNotBlank() }.joinToString(": "), 14f, 0xFFDDDDDD.toInt()).apply {
                maxLines = 1
                ellipsize = TextUtils.TruncateAt.END
                setPadding(0, dp(2), 0, 0)
            })
            row.addView(col, LinearLayout.LayoutParams(0, wrap, 1f).apply { marginStart = dp(12) })
            notifBox.addView(row, matchWrap())
        }
    }

    private fun ago(t: Long): String {
        val m = (System.currentTimeMillis() - t) / 60000
        return when {
            m < 1 -> "сейчас"
            m < 60 -> "$m мин"
            m < 1440 -> "${m / 60} ч"
            else -> "${m / 1440} д"
        }
    }

    private fun openNotif(n: NItem) {
        val pi = n.intent
        if (pi == null) {
            launchPackageOf(n.pkg); return
        }
        try {
            val opts = ActivityOptions.makeBasic()
            if (Build.VERSION.SDK_INT >= 34) {
                opts.setPendingIntentBackgroundActivityStartMode(ActivityOptions.MODE_BACKGROUND_ACTIVITY_START_ALLOWED)
            }
            pi.send(this, 0, null, null, null, null, opts.toBundle())
            if (n.autoCancel) NotifService.cancel(n.key)
        } catch (e: Exception) {
            launchPackageOf(n.pkg)
        }
    }

    private fun launchPackageOf(pkg: String) {
        val i = packageManager.getLaunchIntentForPackage(pkg)
        if (i != null) safeStart(i)
    }

    private fun refreshMediaSoon() {
        main.postDelayed({ updateMedia() }, 250)
    }

    private fun updateMedia() {
        val mc = NotifService.mediaController(this)
        val meta = mc?.metadata
        val title = meta?.getString(MediaMetadata.METADATA_KEY_TITLE)
        if (mc == null || meta == null || title.isNullOrEmpty()) {
            mediaCard.visibility = View.GONE
            currentMedia = null
            return
        }
        currentMedia = mc
        mediaCard.visibility = View.VISIBLE
        mediaTitle.text = title
        mediaArtist.text = meta.getString(MediaMetadata.METADATA_KEY_ARTIST) ?: ""
        val st = mc.playbackState
        val playing = st?.state == PlaybackState.STATE_PLAYING
        mediaPlay.setImageResource(if (playing) R.drawable.ic_pause else R.drawable.ic_playbtn)
        val dur = meta.getLong(MediaMetadata.METADATA_KEY_DURATION)
        var pos = st?.position ?: 0L
        if (playing && st != null) {
            pos += ((SystemClock.elapsedRealtime() - st.lastPositionUpdateTime) * st.playbackSpeed).toLong()
        }
        mediaProgress.fraction = if (dur > 0) (pos.toFloat() / dur).coerceIn(0f, 1f) else 0f
    }

    // ================= Нова =================

    private fun setNovaOnline(online: Boolean, label: String) {
        novaStatus.text = label
        if (online) {
            if (dotAnim == null) {
                novaDot.alpha = 1f
                dotAnim = ObjectAnimator.ofFloat(novaDot, View.ALPHA, 1f, 0.2f).apply {
                    duration = 1100
                    repeatCount = ValueAnimator.INFINITE
                    repeatMode = ValueAnimator.REVERSE
                    start()
                }
            }
        } else {
            dotAnim?.cancel()
            dotAnim = null
            novaDot.alpha = 0.3f
        }
    }

    private fun refreshReina() {
        if (prefs.reinaToken.isEmpty()) {
            reinaLine.visibility = View.GONE
            return
        }
        reinaLine.visibility = View.VISIBLE
        val url = prefs.reinaUrl
        val tok = prefs.reinaToken
        net.execute {
            val s = ReinaClient.state(url, tok)
            main.post {
                reinaLine.text = if (s == null) "РЕЙНА · ОФЛАЙН" else "РЕЙНА · ${s.status} · ${s.mood}".uppercase()
                reinaLine.setTextColor(if (s == null) Ui.DIM2 else Ui.DIM)
            }
        }
        // раз в 3 часа сообщаем ей, что владелец взял телефон, а дальше она решает сама
        val now = System.currentTimeMillis()
        if (now - prefs.reinaLastEvent > 3 * 3600_000L) {
            prefs.reinaLastEvent = now
            net.execute { ReinaClient.event(url, tok, "владелец взял телефон и открыл лаунчер") }
        }
    }

    private fun askReina() {
        val input = EditText(this).apply {
            hint = "Написать Рейне…"
            setHintTextColor(Ui.DIM2)
            setTextColor(Ui.FG)
            textSize = 15f
        }
        val out = Ui.text(this, "", 15f, Ui.SOFT).apply {
            setPadding(0, dp(12), 0, 0)
            setTextIsSelectable(true)
        }
        val box = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(22), dp(8), dp(22), dp(8))
            addView(input, matchWrap())
            addView(out, matchWrap())
        }
        val dlg = AlertDialog.Builder(this, android.R.style.Theme_Material_Dialog_Alert)
            .setTitle("Рейна")
            .setView(ScrollView(this).apply { addView(box) })
            .setPositiveButton("→", null)
            .setNegativeButton("Закрыть", null)
            .show()
        dlg.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener {
            val msg = input.text.toString().trim()
            if (msg.isEmpty()) return@setOnClickListener
            input.setText("")
            out.text = "…"
            val url = prefs.reinaUrl
            val tok = prefs.reinaToken
            net.execute {
                val r = try { ReinaClient.ask(url, tok, msg) } catch (e: Exception) { "Нет связи с Рейной: ${e.message}" }
                main.post { out.text = r }
            }
        }
    }

    private fun refreshNova() {
        refreshReina()
        val url = prefs.novaUrl
        val path = prefs.novaStatusPath
        net.execute {
            val s = NovaClient.status(url, path)
            main.post {
                if (s != null) setNovaOnline(true, "Нова · ${s.take(30).lowercase()}")
                else setNovaOnline(false, "Нова · офлайн")
            }
        }
    }

    private fun typeReply(full: String) {
        typingJob?.let { main.removeCallbacks(it) }
        novaReply.visibility = View.VISIBLE
        val step = maxOf(1, full.length / 150)
        var i = 0
        val job = object : Runnable {
            override fun run() {
                i = minOf(full.length, i + step)
                novaReply.text = if (i < full.length) full.substring(0, i) + "▍" else full
                if (i < full.length) main.postDelayed(this, 22)
            }
        }
        typingJob = job
        main.post(job)
    }

    private fun sendNova() {
        val msg = novaInput.text.toString().trim()
        if (msg.isEmpty()) return
        novaInput.setText("")
        hideKeyboard(novaInput)
        typingJob?.let { main.removeCallbacks(it) }
        novaReply.visibility = View.VISIBLE
        novaReply.text = "…"
        novaStatus.text = "Нова · печатает…"
        val url = prefs.novaUrl
        val path = prefs.novaChatPath
        net.execute {
            val r = try {
                NovaClient.chat(url, path, msg)
            } catch (e: Exception) {
                "Нет связи с Новой (${e.javaClass.simpleName}). Мост в Termux запущен?"
            }
            main.post {
                prefs.lastReply = r.take(2000)
                typeReply(r)
                refreshNova()
            }
        }
    }

    private fun showFullReply() {
        val tv = Ui.text(this, prefs.lastReply, 15f, Ui.FG).apply {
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

    // ================= фонарь =================

    private fun setupTorch() {
        try {
            torchId = cam.cameraIdList.firstOrNull {
                cam.getCameraCharacteristics(it).get(CameraCharacteristics.FLASH_INFO_AVAILABLE) == true
            }
            cam.registerTorchCallback(object : CameraManager.TorchCallback() {
                override fun onTorchModeChanged(cameraId: String, enabled: Boolean) {
                    if (cameraId != torchId) return
                    torchOn = enabled
                    torchIcon.alpha = if (enabled) 1f else 0.6f
                    (torchIcon.parent as? View)?.background = if (enabled) Ui.ring(this@MainActivity) else null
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

    // ================= настройки =================

    private fun openSettings() {
        val box = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(22), dp(8), dp(22), dp(8))
        }
        fun field(title: String, value: String): EditText {
            box.addView(Ui.text(this, title, 12f, Ui.DIM).apply { setPadding(0, dp(10), 0, 0) })
            val e = EditText(this).apply {
                setText(value)
                setTextColor(Ui.FG)
                textSize = 15f
                setSingleLine(true)
            }
            box.addView(e, matchWrap())
            return e
        }
        fun check(title: String, value: Boolean): CheckBox {
            val c = CheckBox(this).apply {
                text = title
                isChecked = value
                setTextColor(Ui.FG)
                buttonTintList = ColorStateList.valueOf(Color.WHITE)
            }
            box.addView(c, matchWrap())
            return c
        }
        fun action(title: String, f: () -> Unit) {
            box.addView(Ui.text(this, title, 14f, Ui.FG, Ui.MEDIUM).apply {
                setPadding(0, dp(12), 0, dp(12))
                setOnClickListener { f() }
            })
        }

        val night = check("Ночной режим (23:00–7:00)", prefs.nightMode)
        val lock = check("Nova Lock — свой экран поверх блокировки", prefs.novaLock)
        val city = field("Город", prefs.city)
        val lat = field("Широта", prefs.lat)
        val lon = field("Долгота", prefs.lon)
        val url = field("Адрес моста Новы", prefs.novaUrl)
        val st = field("Путь статуса", prefs.novaStatusPath)
        val chat = field("Путь чата", prefs.novaChatPath)
        val rUrl = field("Адрес моста Рейны", prefs.reinaUrl)
        val rTok = field("Токен Рейны (API_TOKEN, пусто — скрыть)", prefs.reinaToken)
        action("Доступ к уведомлениям →") { safeStart(Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS)) }
        action("Блокировка двойным тапом →") { safeStart(Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS)) }
        action("Сделать лаунчером по умолчанию →") { safeStart(Intent(Settings.ACTION_HOME_SETTINGS)) }

        AlertDialog.Builder(this, android.R.style.Theme_Material_Dialog_Alert)
            .setTitle("Nova Home")
            .setView(ScrollView(this).apply { addView(box) })
            .setPositiveButton("Сохранить") { _, _ ->
                prefs.nightMode = night.isChecked
                prefs.novaLock = lock.isChecked
                prefs.city = city.text.toString().trim()
                prefs.lat = lat.text.toString().trim().replace(',', '.')
                prefs.lon = lon.text.toString().trim().replace(',', '.')
                prefs.novaUrl = url.text.toString().trim()
                prefs.novaStatusPath = st.text.toString().trim()
                prefs.novaChatPath = chat.text.toString().trim()
                prefs.reinaUrl = rUrl.text.toString().trim()
                prefs.reinaToken = rTok.text.toString().trim()
                weatherNow = null
                weatherAt = 0
                refreshWeather()
                refreshNova()
                applyNight()
                if (lock.isChecked && !Settings.canDrawOverlays(this)) {
                    toast("Разреши Nova Home «Поверх других приложений»")
                    safeStart(Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, Uri.parse("package:$packageName")))
                }
                if (!NotifService.enabled(this)) toast("Для уведомлений и плеера дай доступ к уведомлениям")
            }
            .setNegativeButton("Отмена", null)
            .show()
    }

    private fun toast(s: String) {
        Toast.makeText(this, s, Toast.LENGTH_SHORT).show()
    }
}
