package com.sarathscn.twmg.wear

import android.app.PendingIntent
import android.content.Intent
import androidx.wear.watchface.complications.data.ComplicationData
import androidx.wear.watchface.complications.data.ComplicationType
import androidx.wear.watchface.complications.data.LongTextComplicationData
import androidx.wear.watchface.complications.data.NoDataComplicationData
import androidx.wear.watchface.complications.data.PlainComplicationText
import androidx.wear.watchface.complications.data.ShortTextComplicationData
import androidx.wear.watchface.complications.datasource.ComplicationDataSourceService
import androidx.wear.watchface.complications.datasource.ComplicationRequest

/**
 * A watch face complication: this month's spending ("₹15K" in a small slot, the full amount in a wide one).
 * It doesn't poll: SummaryStore.save asks for a redraw whenever the phone sends a new summary.
 */
class SpendingComplication : ComplicationDataSourceService() {
    override fun onComplicationRequest(request: ComplicationRequest, listener: ComplicationRequestListener) {
        listener.onComplicationData(data(request.complicationType, SummaryStore.cached(this)))
    }

    override fun getPreviewData(type: ComplicationType): ComplicationData? = when (type) {
        ComplicationType.SHORT_TEXT -> short("₹15K", getString(R.string.complication_label))
        ComplicationType.LONG_TEXT -> long("₹15,020.00", getString(R.string.complication_label))
        else -> null
    }

    private fun data(type: ComplicationType, s: Summary?): ComplicationData = when {
        s == null -> NoDataComplicationData()
        type == ComplicationType.SHORT_TEXT -> short(s.spentShort, s.labels.spentMonth)
        type == ComplicationType.LONG_TEXT -> long(s.spent, s.labels.spentMonth)
        else -> NoDataComplicationData()
    }

    private fun open() = PendingIntent.getActivity(this, 0, Intent(this, WatchActivity::class.java), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)

    private fun short(text: String, title: String) = ShortTextComplicationData.Builder(plain(text), plain("$title: $text"))
        .setTitle(plain(title.take(12))).setTapAction(open()).build()

    private fun long(text: String, title: String) = LongTextComplicationData.Builder(plain(text), plain("$title: $text"))
        .setTitle(plain(title)).setTapAction(open()).build()

    private fun plain(text: String) = PlainComplicationText.Builder(text).build()
}
