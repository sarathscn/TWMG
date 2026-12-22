package com.sarathscn.twmg.wear

import android.app.Activity
import android.graphics.Color
import android.graphics.Typeface
import android.os.Bundle
import android.text.TextUtils
import android.text.format.DateFormat
import android.util.TypedValue
import android.view.Gravity
import android.view.InputDevice
import android.view.MotionEvent
import android.view.View
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import androidx.core.view.ViewConfigurationCompat
import com.google.android.gms.wearable.DataClient
import com.google.android.gms.wearable.DataEvent
import com.google.android.gms.wearable.Wearable
import java.util.Date

/**
 * One scrolling screen: this month's spending and income, account balances, what's due, and the latest
 * transactions, for the profile open on the phone. Read only; the phone app is where records are added.
 */
class WatchActivity : Activity() {
    private lateinit var scroll: ScrollView
    // Debug builds only: a summary handed in by a test stays on screen instead of being replaced from the Data Layer.
    private var testing = false
    private val changes = DataClient.OnDataChangedListener { events ->
        events.forEach { e ->
            if (e.dataItem.uri.path != SummaryStore.PATH) return@forEach
            if (e.type == DataEvent.TYPE_DELETED) SummaryStore.save(this, null, 0) else SummaryStore.take(this, e.dataItem)
        }
        events.release()
        show(SummaryStore.cached(this))
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        // Debug builds only: lets a test put a summary on screen without a paired phone.
        if (BuildConfig.DEBUG) intent.getStringExtra("summary")?.let { SummaryStore.save(this, it, System.currentTimeMillis()); testing = true }
        scroll = ScrollView(this).apply {
            setBackgroundColor(Color.BLACK)
            isVerticalScrollBarEnabled = true
            isFocusable = true
            isFocusableInTouchMode = true
            // Rotating crown or bezel scrolls the list.
            setOnGenericMotionListener { v, ev ->
                if (ev.action == MotionEvent.ACTION_SCROLL && ev.isFromSource(InputDevice.SOURCE_ROTARY_ENCODER)) {
                    val delta = -ev.getAxisValue(MotionEvent.AXIS_SCROLL) * ViewConfigurationCompat.getScaledVerticalScrollFactor(android.view.ViewConfiguration.get(this@WatchActivity), this@WatchActivity)
                    v.scrollBy(0, Math.round(delta)); true
                } else false
            }
        }
        setContentView(scroll)
        show(SummaryStore.cached(this))
    }

    override fun onResume() {
        super.onResume()
        scroll.requestFocus()
        if (testing) return
        Wearable.getDataClient(this).addListener(changes)
        SummaryStore.refresh(this) { if (!isFinishing) show(it) }
    }

    override fun onPause() {
        if (!testing) Wearable.getDataClient(this).removeListener(changes)
        super.onPause()
    }

    private fun show(s: Summary?) {
        val width = resources.displayMetrics.widthPixels
        val side = (width * 0.13).toInt()
        val column = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(side, (width * 0.12).toInt(), side, (width * 0.22).toInt())
        }
        if (s == null) {
            column.gravity = Gravity.CENTER_HORIZONTAL
            column.addView(text(getString(R.string.app_name), 15f, GREEN, bold = true, center = true))
            column.addView(text(getString(R.string.empty_title), 16f, Color.WHITE, bold = true, center = true).also { it.setPadding(0, dp(10), 0, dp(4)) })
            column.addView(text(getString(R.string.empty_body), 13f, MUTED, center = true))
        } else {
            column.addView(text("TWMG", 12f, GREEN, bold = true, center = true))
            column.addView(text(s.profile, 17f, Color.WHITE, bold = true, center = true))
            column.addView(text(s.month, 12f, MUTED, center = true).also { it.setPadding(0, 0, 0, dp(8)) })
            if (s.canAdd) column.addView(text("+ " + s.labels.add, 14f, Color.BLACK, bold = true, center = true).apply {
                gravity = Gravity.CENTER
                background = android.graphics.drawable.GradientDrawable().apply { cornerRadius = dp(20).toFloat(); setColor(GREEN) }
                isClickable = true
                setOnClickListener { startActivity(android.content.Intent(this@WatchActivity, AddActivity::class.java)) }
            }, LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, dp(40)).apply { setMargins(0, 0, 0, dp(10)) })
            column.addView(row(s.labels.spent, s.spent, Color.WHITE, big = true))
            column.addView(row(s.labels.income, s.income, GREEN, big = true))
            section(column, s.labels.due)
            if (s.due.isEmpty()) column.addView(text(s.labels.none, 13f, MUTED))
            s.due.forEach { d ->
                column.addView(row(d.name, d.amount, Color.WHITE))
                column.addView(text(d.whenText, 12f, if (d.overdue) RED else MUTED).also { it.setPadding(0, 0, 0, dp(4)) })
            }
            if (s.accounts.isNotEmpty()) section(column, s.labels.accounts)
            s.accounts.forEach { a -> column.addView(row(listOfNotNull(a.emoji, a.name).joinToString(" "), a.balance, if (a.negative) RED else Color.WHITE)) }
            section(column, s.labels.recent)
            if (s.recent.isEmpty()) column.addView(text(s.labels.empty, 13f, MUTED))
            s.recent.forEach { e ->
                column.addView(row(e.name, e.amount, if (e.type == "income") GREEN else Color.WHITE))
                column.addView(text(e.date, 12f, MUTED).also { it.setPadding(0, 0, 0, dp(4)) })
            }
            if (s.sentAt > 0) column.addView(text(getString(R.string.updated, DateFormat.getTimeFormat(this).format(Date(s.sentAt))), 11f, MUTED, center = true).also { it.setPadding(0, dp(12), 0, 0) })
        }
        val y = scroll.scrollY
        scroll.removeAllViews()
        scroll.addView(column)
        scroll.post { scroll.scrollTo(0, y) }
    }

    private fun section(column: LinearLayout, title: String) =
        column.addView(text(title.uppercase(), 11f, GREEN, bold = true).also { it.setPadding(0, dp(14), 0, dp(4)); it.letterSpacing = 0.08f })

    private fun row(label: String, value: String, valueColor: Int, big: Boolean = false) = LinearLayout(this).apply {
        orientation = LinearLayout.HORIZONTAL
        gravity = Gravity.CENTER_VERTICAL
        addView(text(label, if (big) 14f else 13f, if (big) MUTED else Color.WHITE), LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f))
        addView(text(value, if (big) 15f else 13f, valueColor, bold = big).also { it.setPadding(dp(6), 0, 0, 0) })
    }

    private fun text(value: String, sp: Float, color: Int, bold: Boolean = false, center: Boolean = false) = TextView(this).apply {
        text = value
        setTextSize(TypedValue.COMPLEX_UNIT_SP, sp)
        setTextColor(color)
        if (bold) typeface = Typeface.create(Typeface.DEFAULT, Typeface.BOLD)
        maxLines = 2
        ellipsize = TextUtils.TruncateAt.END
        if (center) { gravity = Gravity.CENTER_HORIZONTAL; textAlignment = View.TEXT_ALIGNMENT_CENTER }
    }

    private fun dp(v: Int) = Math.round(v * resources.displayMetrics.density)

    private companion object {
        val GREEN = Color.parseColor("#9CCB9F")
        val MUTED = Color.parseColor("#A7B0A5")
        val RED = Color.parseColor("#F28B82")
    }
}
