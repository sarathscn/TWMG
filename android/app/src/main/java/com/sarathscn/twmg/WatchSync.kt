package com.sarathscn.twmg

import android.content.Context
import android.net.Uri
import android.util.Log
import com.google.android.gms.common.api.ApiException
import com.google.android.gms.wearable.PutDataMapRequest
import com.google.android.gms.wearable.Wearable
import java.security.MessageDigest

/**
 * Sends the watch summary (built and worded by the web app, see lib/watch-summary.ts) to the paired Wear OS
 * watch through the Wearable Data Layer. The Data Layer only delivers to watches paired with this phone that
 * run this same app signed with the same key, and keeps the latest copy so a watch that was away catches up
 * when it reconnects. Only a fingerprint of what was sent is kept here, to skip sending the same thing twice.
 * An empty summary (signed out, guest data removed) deletes it from the watch.
 */
object WatchSync {
    const val PATH = "/twmg/summary"
    private const val PREFS = "twmg-watch"
    private const val SENT = "sent"
    const val MAX_CHARS = 50_000
    private const val TAG = "TWMGWatch"

    fun update(context: Context, json: String) {
        if (json.length > MAX_CHARS) return
        val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        val fingerprint = fingerprint(json)
        if (prefs.getString(SENT, null) == fingerprint) return
        val data = Wearable.getDataClient(context.applicationContext)
        // A phone without Google Play services, or with no watch, simply has nowhere to send it.
        val task = if (json.isEmpty()) data.deleteDataItems(Uri.Builder().scheme("wear").path(PATH).build())
        else data.putDataItem(PutDataMapRequest.create(PATH).apply {
            dataMap.putString("json", json)
            dataMap.putLong("at", System.currentTimeMillis())
        }.asPutDataRequest().setUrgent())
        // Sizes only in the log, never the content: `adb logcat -s TWMGWatch`.
        task.addOnSuccessListener { prefs.edit().putString(SENT, fingerprint).apply(); Log.i(TAG, if (json.isEmpty()) "cleared" else "sent ${json.length} chars") }
            .addOnFailureListener { Log.i(TAG, "not sent: ${(it as? ApiException)?.statusCode ?: it.javaClass.simpleName}") }
    }

    fun clear(context: Context) = update(context, "")

    private fun fingerprint(json: String) =
        MessageDigest.getInstance("SHA-256").digest(json.toByteArray()).joinToString("") { "%02x".format(it) }
}
