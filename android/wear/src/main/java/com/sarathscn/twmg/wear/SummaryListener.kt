package com.sarathscn.twmg.wear

import com.google.android.gms.wearable.DataEvent
import com.google.android.gms.wearable.DataEventBuffer
import com.google.android.gms.wearable.WearableListenerService

/** Woken by the Data Layer when the phone sends or deletes the summary, even while the app is closed. */
class SummaryListener : WearableListenerService() {
    override fun onDataChanged(events: DataEventBuffer) {
        events.forEach { event ->
            if (event.dataItem.uri.path != SummaryStore.PATH) return@forEach
            if (event.type == DataEvent.TYPE_DELETED) SummaryStore.save(this, null, 0) else SummaryStore.take(this, event.dataItem)
        }
        events.release()
    }
}
