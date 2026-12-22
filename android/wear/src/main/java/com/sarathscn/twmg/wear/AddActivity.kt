package com.sarathscn.twmg.wear

import android.app.Activity
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.text.TextUtils
import android.util.TypedValue
import android.view.Gravity
import android.view.InputDevice
import android.view.MotionEvent
import android.view.ViewConfiguration
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import androidx.core.view.ViewConfigurationCompat
import com.google.android.gms.wearable.MessageClient
import com.google.android.gms.wearable.Wearable
import org.json.JSONObject

/**
 * Quick add: amount on a number pad, then category, then account (skipped when there is only one), then it is
 * sent to the phone, which saves it (see WatchEntries.kt on the phone). Nothing is kept on the watch: if the
 * phone can't be reached, the screen says so and offers to send again.
 */
class AddActivity : Activity() {
    private lateinit var summary: Summary
    private lateinit var scroll: ScrollView
    private val main = Handler(Looper.getMainLooper())
    private var amount = ""
    private var category: String? = null
    private var account: Summary.PickAccount? = null
    private var pending: JSONObject? = null
    private val results = MessageClient.OnMessageReceivedListener { e ->
        if (e.path != QuickAdd.PATH_RESULT) return@OnMessageReceivedListener
        val r = try { JSONObject(String(e.data, Charsets.UTF_8)) } catch (x: Exception) { return@OnMessageReceivedListener }
        if (r.optString("id") != pending?.optString("id")) return@OnMessageReceivedListener
        main.post { finished(r.optString("result")) }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        summary = SummaryStore.cached(this)?.takeIf { it.canAdd } ?: run { finish(); return }
        account = summary.pickAccounts.singleOrNull()
        scroll = ScrollView(this).apply {
            setBackgroundColor(Color.BLACK)
            isFocusable = true
            isFocusableInTouchMode = true
            setOnGenericMotionListener { v, ev ->
                if (ev.action == MotionEvent.ACTION_SCROLL && ev.isFromSource(InputDevice.SOURCE_ROTARY_ENCODER)) {
                    v.scrollBy(0, Math.round(-ev.getAxisValue(MotionEvent.AXIS_SCROLL) * ViewConfigurationCompat.getScaledVerticalScrollFactor(ViewConfiguration.get(this@AddActivity), this@AddActivity))); true
                } else false
            }
        }
        setContentView(scroll)
        showAmount()
    }

    override fun onResume() { super.onResume(); scroll.requestFocus(); Wearable.getMessageClient(this).addListener(results) }
    override fun onPause() { Wearable.getMessageClient(this).removeListener(results); super.onPause() }
    override fun onDestroy() { main.removeCallbacksAndMessages(null); super.onDestroy() }

    private val scale get() = account?.scale ?: summary.pickAccounts.first().scale

    private fun page(build: LinearLayout.() -> Unit) {
        val w = resources.displayMetrics.widthPixels
        scroll.removeAllViews()
        scroll.addView(LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER_HORIZONTAL
            setPadding((w * 0.12).toInt(), (w * 0.1).toInt(), (w * 0.12).toInt(), (w * 0.2).toInt())
            build()
        })
        scroll.scrollTo(0, 0)
    }

    private fun showAmount() = page {
        val display = text(amount.ifEmpty { "0" }, 26f, Color.WHITE, bold = true)
        addView(text(summary.labels.amount, 12f, MUTED))
        addView(display)
        val keys = listOf("1", "2", "3", "4", "5", "6", "7", "8", "9", if (QuickAdd.decimals(scale) > 0) "." else "", "0", "⌫")
        keys.chunked(3).forEach { row ->
            addView(LinearLayout(this@AddActivity).apply {
                orientation = LinearLayout.HORIZONTAL
                row.forEach { k ->
                    addView(key(k) { amount = QuickAdd.press(amount, k, scale); display.text = amount.ifEmpty { "0" } }, LinearLayout.LayoutParams(0, dp(40), 1f).apply { setMargins(dp(2), dp(2), dp(2), dp(2)) })
                }
            }, LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT))
        }
        addView(button("✓", GREEN, Color.BLACK) { if (QuickAdd.minorUnits(amount, scale) != null) showCategories() }, wide())
    }

    private fun showCategories() = page {
        addView(text(summary.labels.category, 12f, MUTED))
        summary.pickCategories.forEach { c -> addView(button(c, CHIP, Color.WHITE) { category = c; if (account == null) showAccounts() else send() }, wide()) }
    }

    private fun showAccounts() = page {
        addView(text(summary.labels.account, 12f, MUTED))
        summary.pickAccounts.forEach { a -> addView(button(a.name, CHIP, Color.WHITE) { account = a; send() }, wide()) }
    }

    private fun send() {
        val a = account ?: return
        val minor = QuickAdd.minorUnits(amount, a.scale) ?: return showAmount()
        val msg = pending ?: QuickAdd.message(summary.profileId, a.id, category ?: return, minor).also { pending = it }
        page { addView(text("…", 26f, Color.WHITE, bold = true)) }
        Wearable.getNodeClient(this).connectedNodes
            .addOnSuccessListener { nodes ->
                val phone = nodes.firstOrNull { it.isNearby } ?: nodes.firstOrNull()
                if (phone == null) { finished("unreachable"); return@addOnSuccessListener }
                Wearable.getMessageClient(this).sendMessage(phone.id, QuickAdd.PATH_ADD, msg.toString().toByteArray())
                    .addOnSuccessListener { main.postDelayed({ if (!isFinishing && pending != null) finished("delivered") }, 6000) }
                    .addOnFailureListener { finished("unreachable") }
            }
            .addOnFailureListener { finished("unreachable") }
    }

    /** What the phone answered ("saved", "queued", "refused"), or what happened on the way. */
    private fun finished(result: String) {
        if (isFinishing || pending == null) return
        main.removeCallbacksAndMessages(null)
        val ok = result == "saved" || result == "queued" || result == "delivered"
        val message = when (result) {
            "saved" -> summary.labels.sent
            "queued", "delivered" -> summary.labels.queued
            "refused" -> getString(R.string.refused)
            else -> summary.labels.failed
        }
        if (ok) pending = null
        page {
            addView(text(if (ok) "✓" else "!", 30f, if (ok) GREEN else RED, bold = true))
            addView(text(message, 14f, Color.WHITE).also { it.maxLines = 4 })
            if (!ok && result != "refused") addView(button(getString(R.string.retry), CHIP, Color.WHITE) { send() }, wide())
        }
        if (ok) main.postDelayed({ finish() }, 2500)
    }

    private fun wide() = LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, dp(44)).apply { setMargins(0, dp(4), 0, 0) }

    private fun key(label: String, onTap: () -> Unit) = if (label.isEmpty()) TextView(this) else button(label, CHIP, Color.WHITE, onTap)

    private fun button(label: String, fill: Int, color: Int, onTap: () -> Unit) = text(label, 15f, color, bold = true).apply {
        gravity = Gravity.CENTER
        maxLines = 1
        background = GradientDrawable().apply { cornerRadius = dp(22).toFloat(); setColor(fill) }
        isClickable = true
        setOnClickListener { onTap() }
    }

    private fun text(value: String, sp: Float, color: Int, bold: Boolean = false) = TextView(this).apply {
        text = value
        setTextSize(TypedValue.COMPLEX_UNIT_SP, sp)
        setTextColor(color)
        if (bold) typeface = Typeface.create(Typeface.DEFAULT, Typeface.BOLD)
        gravity = Gravity.CENTER_HORIZONTAL
        maxLines = 2
        ellipsize = TextUtils.TruncateAt.END
    }

    private fun dp(v: Int) = Math.round(v * resources.displayMetrics.density)

    private companion object {
        val GREEN = Color.parseColor("#9CCB9F")
        val MUTED = Color.parseColor("#A7B0A5")
        val RED = Color.parseColor("#F28B82")
        val CHIP = Color.parseColor("#26332B")
    }
}
