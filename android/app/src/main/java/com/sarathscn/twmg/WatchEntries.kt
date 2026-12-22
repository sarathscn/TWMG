package com.sarathscn.twmg

import android.content.Context
import com.google.android.gms.wearable.MessageEvent
import com.google.android.gms.wearable.Wearable
import com.google.android.gms.wearable.WearableListenerService
import org.json.JSONArray
import org.json.JSONObject
import java.io.File

/**
 * Expenses added on the watch. Each arrives as a small message (amount in minor units, category, account,
 * date) and is checked here before anything is stored:
 * - Signed in: it becomes a normal queued save in SyncQueue, so it uploads in the background like any change
 *   made offline, and the server applies the usual rules (a refused one shows in the app with Retry/Discard).
 * - Guest mode: there's no server, so it waits in this inbox (app-private, never backed up) until the app is
 *   open; the web app then saves it with the guest rules and removes it.
 * The watch is told which of the two happened, or that the phone refused the entry.
 */
object WatchEntries {
    const val PATH_ADD = "/twmg/add"
    const val PATH_RESULT = "/twmg/added"
    /** Called when an entry arrives while the app is open, so the screen can show it. */
    @Volatile var listener: (() -> Unit)? = null
    private val lock = Any()
    private val ID = Regex("^[A-Za-z0-9-]{8,64}$")
    private val DATE = Regex("^\\d{4}-\\d{2}-\\d{2}$")
    private val TIME = Regex("^\\d{2}:\\d{2}$")
    private const val MAX_INBOX = 200

    /** The record a watch message describes, or null if anything about it is off. */
    fun read(json: String): Pair<String, JSONObject>? = try {
        val m = JSONObject(json)
        val id = m.getString("id"); val profile = m.getString("profile"); val account = m.getString("account")
        val category = m.getString("category").trim(); val amount = m.getLong("amount")
        val date = m.getString("date"); val time = m.optString("time")
        if (!ID.matches(id) || profile.isEmpty() || profile.length > 64 || account.isEmpty() || account.length > 64 ||
            category.isEmpty() || category.length > 60 || amount <= 0 || amount > 1_000_000_000_000L || !DATE.matches(date) ||
            (time.isNotEmpty() && !TIME.matches(time))) null
        else profile to JSONObject().apply {
            put("id", id); put("name", category); put("type", "expense"); put("amount", amount)
            put("account", account); put("category", category); put("date", date)
            if (time.isNotEmpty()) put("time", time)
        }
    } catch (e: Exception) { null }

    /** Stores one watch entry. Returns "saved" (queued for upload), "queued" (waits for the app) or "refused". */
    fun receive(context: Context, json: String): String {
        val (profile, record) = read(json) ?: return "refused"
        val id = record.getString("id")
        if (GuestStore.active(context)) {
            synchronized(lock) {
                val items = inbox(context)
                if ((0 until items.length()).none { items.getJSONObject(it).getString("id") == id }) {
                    if (items.length() >= MAX_INBOX) return "refused"
                    items.put(JSONObject().put("id", id).put("profile", profile).put("value", record))
                    file(context).writeText(items.toString())
                }
            }
            listener?.invoke()
            return "queued"
        }
        val user = SyncQueue.activeUser(context) ?: return "refused"
        val op = JSONObject().put("opId", id).put("user", user).put("profile", profile).put("kind", "transactions")
            .put("action", "save").put("id", id).put("value", record).put("createdAt", System.currentTimeMillis())
        if (!SyncQueue.add(context, op.toString())) return "refused"
        SyncQueue.schedule(context)
        listener?.invoke()
        return "saved"
    }

    private fun file(context: Context) = File(context.noBackupFilesDir, "watch-inbox.json")
    private fun inbox(context: Context): JSONArray = try { JSONArray(file(context).readText()) } catch (e: Exception) { JSONArray() }

    /** Guest entries waiting for the app, as JSON: [{id, profile, value}]. */
    fun waiting(context: Context): String = synchronized(lock) { inbox(context).toString() }

    /** The app saved this entry: remove it from the inbox. */
    fun done(context: Context, id: String) = synchronized(lock) {
        val items = inbox(context)
        val left = JSONArray()
        for (i in 0 until items.length()) items.getJSONObject(i).let { if (it.getString("id") != id) left.put(it) }
        if (left.length() == 0) file(context).delete() else file(context).writeText(left.toString())
    }

    /** Guest data removed or signed out: nothing from the watch is kept for it. */
    fun clear(context: Context) = synchronized(lock) { file(context).delete() }
}

/** Woken by the Data Layer when the watch sends an expense, even while the phone app is closed. */
class WatchEntryListener : WearableListenerService() {
    override fun onMessageReceived(event: MessageEvent) {
        if (event.path != WatchEntries.PATH_ADD) return
        val result = WatchEntries.receive(this, String(event.data, Charsets.UTF_8))
        val id = try { JSONObject(String(event.data, Charsets.UTF_8)).optString("id") } catch (e: Exception) { "" }
        Wearable.getMessageClient(this).sendMessage(event.sourceNodeId, WatchEntries.PATH_RESULT, JSONObject().put("id", id).put("result", result).toString().toByteArray())
    }
}
