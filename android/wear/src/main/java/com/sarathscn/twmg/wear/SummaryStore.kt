package com.sarathscn.twmg.wear

import android.content.ComponentName
import android.content.Context
import androidx.wear.tiles.TileService
import androidx.wear.watchface.complications.datasource.ComplicationDataSourceUpdateRequester
import android.net.Uri
import com.google.android.gms.wearable.DataItem
import com.google.android.gms.wearable.DataMapItem
import com.google.android.gms.wearable.Wearable

/**
 * The latest summary on the watch: read from the Data Layer (which keeps what the phone last sent, even while the
 * phone is out of range) and copied to the app's private storage so the screen can draw it instantly on open.
 * When the phone deletes it (signed out, guest data removed), the copy here goes too.
 */
object SummaryStore {
    const val PATH = "/twmg/summary"
    private const val PREFS = "twmg-watch"
    private const val JSON = "json"
    private const val AT = "at"

    fun cached(context: Context): Summary? {
        val p = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        return Summary.parse(p.getString(JSON, null), p.getLong(AT, 0))
    }

    fun save(context: Context, json: String?, at: Long) {
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().apply {
            if (json.isNullOrEmpty()) clear() else putString(JSON, json).putLong(AT, at)
        }.apply()
        // The tile and the watch face complication show the same numbers: redraw them too.
        try { TileService.getUpdater(context).requestUpdate(SpendingTile::class.java) } catch (e: Exception) { /* no tile added */ }
        try { ComplicationDataSourceUpdateRequester.create(context, ComponentName(context, SpendingComplication::class.java)).requestUpdateAll() } catch (e: Exception) { /* not on a watch face */ }
    }

    /** Copies one Data Layer item into the cache. Returns false for items that aren't the summary. */
    fun take(context: Context, item: DataItem): Boolean {
        if (item.uri.path != PATH) return false
        val map = DataMapItem.fromDataItem(item).dataMap
        save(context, map.getString("json"), map.getLong("at"))
        return true
    }

    /** Asks the Data Layer for the current summary; [done] runs on the main thread with what's known afterwards. */
    fun refresh(context: Context, done: (Summary?) -> Unit) {
        val app = context.applicationContext
        Wearable.getDataClient(app).getDataItems(Uri.Builder().scheme("wear").path(PATH).build())
            .addOnSuccessListener { items ->
                var found = false
                items.forEach { if (take(app, it)) found = true }
                items.release()
                if (!found) save(app, null, 0)
                done(cached(app))
            }
            .addOnFailureListener { done(cached(app)) }
    }
}
