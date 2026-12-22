package com.sarathscn.twmg.wear

import org.json.JSONArray
import org.json.JSONObject

/**
 * The summary the phone sends (lib/watch-summary.ts on the web side). Everything arrives already formatted and
 * translated, so the watch only lays it out. Anything malformed or from an unknown version reads as null.
 */
data class Summary(
    val profile: String,
    val profileId: String,
    val guest: Boolean,
    val month: String,
    val spent: String,
    val spentShort: String,
    val income: String,
    val accounts: List<Account>,
    val recent: List<Entry>,
    val due: List<Due>,
    val labels: Labels,
    val sentAt: Long,
    /** What quick add picks from; empty for a summary from an older phone app, which hides quick add. */
    val pickAccounts: List<PickAccount> = emptyList(),
    val pickCategories: List<String> = emptyList(),
) {
    data class PickAccount(val id: String, val name: String, val scale: Long)
    data class Account(val name: String, val emoji: String?, val balance: String, val negative: Boolean)
    data class Entry(val name: String, val date: String, val amount: String, val type: String)
    data class Due(val name: String, val whenText: String, val amount: String, val overdue: Boolean)
    data class Labels(val spent: String, val income: String, val accounts: String, val recent: String, val due: String, val none: String, val empty: String,
                      val add: String, val amount: String, val category: String, val account: String, val sent: String, val queued: String, val failed: String, val spentMonth: String, val next: String)

    val canAdd get() = profileId.isNotEmpty() && pickAccounts.isNotEmpty() && pickCategories.isNotEmpty()

    companion object {
        private const val MAX_ITEMS = 20

        fun parse(json: String?, sentAt: Long = 0): Summary? = try {
            if (json.isNullOrBlank()) null else {
                val o = JSONObject(json)
                if (o.optInt("v") != 1) null else {
                    val month = o.getJSONObject("month")
                    val l = o.getJSONObject("labels")
                    Summary(
                        profile = o.getString("profile"),
                        profileId = o.optString("profileId"),
                        guest = o.optString("mode") == "guest",
                        month = month.getString("label"),
                        spent = month.getString("spent"),
                        spentShort = month.optString("spentShort").ifBlank { month.getString("spent") },
                        income = month.getString("income"),
                        accounts = o.optJSONArray("accounts").items { Account(it.getString("name"), it.optString("emoji").ifBlank { null }, it.getString("balance"), it.optBoolean("negative")) },
                        recent = o.optJSONArray("recent").items { Entry(it.getString("name"), it.getString("date"), it.getString("amount"), it.optString("type")) },
                        due = o.optJSONArray("due").items { Due(it.getString("name"), it.getString("when"), it.getString("amount"), it.optBoolean("overdue")) },
                        labels = Labels(l.getString("spent"), l.getString("income"), l.getString("accounts"), l.getString("recent"), l.getString("due"), l.getString("none"), l.getString("empty"),
                            l.optString("add", "Add expense"), l.optString("amount", "Amount"), l.optString("category", "Category"), l.optString("account", "Account"),
                            l.optString("sent", "Saved on your phone"), l.optString("queued", "Sent"), l.optString("failed", "Could not reach your phone. Try again."),
                            l.optString("spentMonth", l.getString("spent")), l.optString("next", "Next")),
                        sentAt = sentAt,
                        pickAccounts = o.optJSONObject("pick")?.optJSONArray("accounts").items { PickAccount(it.getString("id"), it.getString("name"), it.optLong("scale", 100).coerceIn(1, 1000)) },
                        pickCategories = o.optJSONObject("pick")?.optJSONArray("categories").let { a -> if (a == null) emptyList() else (0 until minOf(a.length(), MAX_ITEMS)).map { a.getString(it) }.filter { it.isNotBlank() } },
                    )
                }
            }
        } catch (e: Exception) { null }

        private fun <T> JSONArray?.items(read: (JSONObject) -> T): List<T> =
            if (this == null) emptyList() else (0 until minOf(length(), MAX_ITEMS)).map { read(getJSONObject(it)) }
    }
}
