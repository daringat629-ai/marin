package kg.orvi.novahome

import android.app.Activity
import android.app.Application
import android.app.KeyguardManager
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.graphics.Color
import android.os.BatteryManager
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import android.text.TextUtils
import android.view.GestureDetector
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.view.ViewGroup
import android.widget.LinearLayout
import android.widget.TextView
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import kotlin.math.abs

/** Следит за выключением экрана и заранее открывает Nova Lock (если включён). */
class App : Application() {
    override fun onCreate() {
        super.onCreate()
        val rx = object : BroadcastReceiver() {
            override fun onReceive(c: Context?, i: Intent?) {
                if (i?.action == Intent.ACTION_SCREEN_ON) {
                    val km = getSystemService(Context.KEYGUARD_SERVICE) as KeyguardManager
                    if (!km.isKeyguardLocked) return
                }
                LockActivity.maybeShow(this@App)
            }
        }
        val f = IntentFilter().apply {
            addAction(Intent.ACTION_SCREEN_OFF)
            addAction(Intent.ACTION_SCREEN_ON)
        }
        if (Build.VERSION.SDK_INT >= 33) registerReceiver(rx, f, Context.RECEIVER_EXPORTED)
        else registerReceiver(rx, f)
    }
}

/**
 * Экран поверх системной блокировки. Сам замок остаётся системным:
 * отпечаток/PIN работают как обычно, после разблокировки экран закрывается.
 */
class LockActivity : Activity() {
    private lateinit var clock: TextView
    private lateinit var dateLine: TextView
    private lateinit var info: TextView
    private lateinit var gestures: GestureDetector
    private val match = ViewGroup.LayoutParams.MATCH_PARENT
    private val wrap = ViewGroup.LayoutParams.WRAP_CONTENT

    private val rx = object : BroadcastReceiver() {
        override fun onReceive(c: Context?, i: Intent?) {
            if (i?.action == Intent.ACTION_USER_PRESENT) finish() else update()
        }
    }

    private fun dp(v: Int) = Ui.dp(this, v.toFloat())

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setShowWhenLocked(true)
        showing = true
        val prefs = Prefs(this)

        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setBackgroundColor(Color.BLACK)
            setPadding(dp(30), dp(40), dp(30), dp(40))
        }
        root.addView(View(this), LinearLayout.LayoutParams(match, 0, 1f))
        clock = Ui.text(this, "", 100f, Ui.FG, Ui.THIN).apply {
            gravity = Gravity.CENTER
            includeFontPadding = false
        }
        dateLine = Ui.caps(this, "", 12f, 0xFFBBBBBB.toInt()).apply {
            gravity = Gravity.CENTER
            setPadding(0, dp(10), 0, 0)
        }
        root.addView(clock, LinearLayout.LayoutParams(match, wrap))
        root.addView(dateLine, LinearLayout.LayoutParams(match, wrap))
        root.addView(View(this), LinearLayout.LayoutParams(match, dp(56)))

        val reply = prefs.lastReply
        if (reply.isNotEmpty()) {
            val c = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
            c.addView(Ui.text(this, "Нова", 12f, Ui.DIM))
            c.addView(Ui.text(this, reply, 15f, Ui.SOFT).apply {
                maxLines = 3
                ellipsize = TextUtils.TruncateAt.END
                setPadding(0, dp(6), 0, 0)
            })
            root.addView(Ui.leftLine(this, c), LinearLayout.LayoutParams(match, wrap))
        }
        info = Ui.caps(this, "", 10f, Ui.DIM).apply {
            gravity = Gravity.CENTER
            setPadding(0, dp(26), 0, 0)
        }
        root.addView(info, LinearLayout.LayoutParams(match, wrap))
        root.addView(View(this), LinearLayout.LayoutParams(match, 0, 1.3f))
        root.addView(Ui.caps(this, "↑   РАЗБЛОКИРОВАТЬ", 10f, Ui.DIM2).apply { gravity = Gravity.CENTER },
            LinearLayout.LayoutParams(match, wrap))
        setContentView(root)

        gestures = GestureDetector(this, object : GestureDetector.SimpleOnGestureListener() {
            override fun onFling(e1: MotionEvent?, e2: MotionEvent, velocityX: Float, velocityY: Float): Boolean {
                if (e1 == null) return false
                if (e1.y - e2.y > dp(60) && abs(velocityY) > 400f) {
                    unlock(); return true
                }
                return false
            }
        })

        val f = IntentFilter().apply {
            addAction(Intent.ACTION_USER_PRESENT)
            addAction(Intent.ACTION_TIME_TICK)
        }
        if (Build.VERSION.SDK_INT >= 33) registerReceiver(rx, f, Context.RECEIVER_EXPORTED)
        else registerReceiver(rx, f)
        update()
    }

    override fun onResume() {
        super.onResume()
        update()
    }

    override fun dispatchTouchEvent(ev: MotionEvent): Boolean {
        gestures.onTouchEvent(ev)
        return super.dispatchTouchEvent(ev)
    }

    @Deprecated("Deprecated in Java")
    override fun onBackPressed() {
    }

    override fun onDestroy() {
        super.onDestroy()
        showing = false
        try {
            unregisterReceiver(rx)
        } catch (e: Exception) {
        }
    }

    private fun update() {
        val now = Date()
        clock.text = SimpleDateFormat("HH:mm", Locale.getDefault()).format(now)
        val bm = getSystemService(Context.BATTERY_SERVICE) as BatteryManager
        val pct = bm.getIntProperty(BatteryManager.BATTERY_PROPERTY_CAPACITY)
        val d = SimpleDateFormat("EE, d MMM", Locale("ru")).format(now).uppercase()
        dateLine.text = if (pct in 0..100) "$d  ·  $pct%" else d
        val parts = mutableListOf<String>()
        val n = NotifService.items.size
        if (n > 0) parts.add("УВЕДОМЛЕНИЙ: $n")
        val title = NotifService.mediaController(this)?.metadata?.getString(android.media.MediaMetadata.METADATA_KEY_TITLE)
        if (!title.isNullOrEmpty()) parts.add("♪ ${title.uppercase()}")
        info.text = parts.joinToString("    ")
    }

    private fun unlock() {
        val km = getSystemService(Context.KEYGUARD_SERVICE) as KeyguardManager
        if (!km.isKeyguardLocked) {
            finish(); return
        }
        km.requestDismissKeyguard(this, object : KeyguardManager.KeyguardDismissCallback() {
            override fun onDismissSucceeded() {
                finish()
            }
        })
    }

    companion object {
        @Volatile
        var showing = false

        fun maybeShow(ctx: Context) {
            if (showing) return
            if (!Prefs(ctx).novaLock) return
            if (!Settings.canDrawOverlays(ctx)) return
            try {
                ctx.startActivity(
                    Intent(ctx, LockActivity::class.java)
                        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_NO_ANIMATION)
                )
            } catch (e: Exception) {
            }
        }
    }
}
