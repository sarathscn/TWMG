package com.sarathscn.twmg.wear

import org.json.JSONObject
import java.math.BigDecimal
import java.time.LocalDateTime
import java.time.format.DateTimeFormatter
import java.util.UUID

/** The rules of quick add, apart from the screen: what may be typed, and the message sent to the phone. */
object QuickAdd {
    const val PATH_ADD = "/twmg/add"
    const val PATH_RESULT = "/twmg/added"
    const val MAX_DIGITS = 9

    /** Decimal places the currency allows (scale 100 → 2, 1 → 0, 1000 → 3). */
    fun decimals(scale: Long) = scale.toString().length - 1

    /** The amount typed so far after pressing [key] ("0"–"9", "." or "⌫"), or the old one if the key isn't allowed. */
    fun press(text: String, key: String, scale: Long): String = when (key) {
        "⌫" -> text.dropLast(1)
        "." -> if (decimals(scale) == 0 || text.contains('.')) text else if (text.isEmpty()) "0." else "$text."
        else -> {
            val next = if (text == "0") key else text + key
            val whole = next.substringBefore('.')
            val fraction = if (next.contains('.')) next.substringAfter('.') else ""
            if (key.length != 1 || !key[0].isDigit() || whole.length > MAX_DIGITS || fraction.length > decimals(scale)) text else next
        }
    }

    /** The typed amount in minor units (₹120.50 → 12050), or null when it isn't a positive amount. */
    fun minorUnits(text: String, scale: Long): Long? = try {
        val v = BigDecimal(text.trimEnd('.')).multiply(BigDecimal.valueOf(scale))
        if (v.signum() <= 0 || v.stripTrailingZeros().scale() > 0) null else v.longValueExact()
    } catch (e: Exception) { null }

    /** The message for the phone (WatchEntries.kt reads it). The id also lets the phone ignore a repeat. */
    fun message(profile: String, account: String, category: String, amount: Long, now: LocalDateTime = LocalDateTime.now(), id: String = UUID.randomUUID().toString()): JSONObject =
        JSONObject().put("id", id).put("profile", profile).put("account", account).put("category", category).put("amount", amount)
            .put("date", now.format(DateTimeFormatter.ISO_LOCAL_DATE)).put("time", now.format(DateTimeFormatter.ofPattern("HH:mm")))
}
