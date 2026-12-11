package kg.orvi.novahome

import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.view.View
import android.view.ViewGroup
import android.widget.LinearLayout
import android.widget.TextView

object Ui {
    val FG = Color.WHITE
    val SOFT = 0xFFE6E6E6.toInt()
    val DIM = 0xFF8A8A8A.toInt()
    val DIM2 = 0xFF4A4A4A.toInt()
    val THIN: Typeface = Typeface.create("sans-serif-thin", Typeface.NORMAL)
    val LIGHT: Typeface = Typeface.create("sans-serif-light", Typeface.NORMAL)
    val MEDIUM: Typeface = Typeface.create("sans-serif-medium", Typeface.NORMAL)
    val MONO: Typeface = Typeface.MONOSPACE

    fun dp(c: Context, v: Float): Int = (v * c.resources.displayMetrics.density + 0.5f).toInt()

    fun text(c: Context, s: CharSequence, size: Float, color: Int = FG, tf: Typeface = LIGHT): TextView =
        TextView(c).apply {
            text = s
            textSize = size
            setTextColor(color)
            typeface = tf
        }

    fun caps(c: Context, s: String, size: Float = 11f, color: Int = DIM): TextView =
        text(c, s, size, color, MEDIUM).apply { letterSpacing = 0.22f }

    fun ring(c: Context, color: Int = FG): GradientDrawable = GradientDrawable().apply {
        shape = GradientDrawable.OVAL
        setColor(Color.TRANSPARENT)
        setStroke(dp(c, 1f), color)
    }

    fun dot(c: Context): View = View(c).apply {
        background = GradientDrawable().apply {
            shape = GradientDrawable.OVAL
            setColor(FG)
        }
    }

    /** Карточка с тонкой вертикальной линией слева. */
    fun leftLine(c: Context, content: View, lineColor: Int = FG): LinearLayout = LinearLayout(c).apply {
        orientation = LinearLayout.HORIZONTAL
        addView(
            View(c).apply { setBackgroundColor(lineColor) },
            LinearLayout.LayoutParams(dp(c, 1.5f), ViewGroup.LayoutParams.MATCH_PARENT)
        )
        addView(
            content,
            LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f).apply { marginStart = dp(c, 16f) }
        )
    }
}

/** Тонкая полоска прогресса для плеера. */
class ProgressLine(c: Context) : View(c) {
    var fraction = 0f
        set(v) {
            field = v
            invalidate()
        }
    private val bg = Paint().apply { color = 0xFF222222.toInt() }
    private val fg = Paint().apply { color = Color.WHITE }

    override fun onDraw(canvas: Canvas) {
        super.onDraw(canvas)
        canvas.drawRect(0f, 0f, width.toFloat(), height.toFloat(), bg)
        canvas.drawRect(0f, 0f, width * fraction, height.toFloat(), fg)
    }
}
