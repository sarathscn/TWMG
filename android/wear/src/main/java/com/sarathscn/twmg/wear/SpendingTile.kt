package com.sarathscn.twmg.wear

import android.content.Context
import androidx.concurrent.futures.CallbackToFutureAdapter
import androidx.wear.protolayout.ActionBuilders
import androidx.wear.protolayout.ColorBuilders.argb
import androidx.wear.protolayout.DimensionBuilders.dp
import androidx.wear.protolayout.DimensionBuilders.expand
import androidx.wear.protolayout.DimensionBuilders.sp
import androidx.wear.protolayout.LayoutElementBuilders
import androidx.wear.protolayout.ModifiersBuilders
import androidx.wear.protolayout.ResourceBuilders
import androidx.wear.protolayout.TimelineBuilders
import androidx.wear.tiles.RequestBuilders
import androidx.wear.tiles.TileBuilders
import androidx.wear.tiles.TileService
import com.google.common.util.concurrent.ListenableFuture

/**
 * The tile: this month's spending and the next thing due, one swipe from the watch face. Tapping it opens the app.
 * Drawn from the summary already on the watch; it is redrawn whenever a new one arrives (SummaryStore.save).
 */
class SpendingTile : TileService() {
    override fun onTileRequest(requestParams: RequestBuilders.TileRequest): ListenableFuture<TileBuilders.Tile> =
        CallbackToFutureAdapter.getFuture { done ->
            done.set(TileBuilders.Tile.Builder()
                .setResourcesVersion(RESOURCES)
                .setTileTimeline(TimelineBuilders.Timeline.fromLayoutElement(layout(this, SummaryStore.cached(this))))
                .build())
            "tile"
        }

    override fun onTileResourcesRequest(requestParams: RequestBuilders.ResourcesRequest): ListenableFuture<ResourceBuilders.Resources> =
        CallbackToFutureAdapter.getFuture { done -> done.set(ResourceBuilders.Resources.Builder().setVersion(RESOURCES).build()); "resources" }

    companion object {
        private const val RESOURCES = "1"
        private val GREEN = 0xFF9CCB9F.toInt()
        private val MUTED = 0xFFA7B0A5.toInt()
        private val RED = 0xFFF28B82.toInt()
        private const val WHITE = 0xFFFFFFFF.toInt()

        fun layout(context: Context, s: Summary?): LayoutElementBuilders.LayoutElement {
            val column = LayoutElementBuilders.Column.Builder().setHorizontalAlignment(LayoutElementBuilders.HORIZONTAL_ALIGN_CENTER)
            if (s == null) {
                column.addContent(text("TWMG", 14f, GREEN, bold = true))
                column.addContent(text(context.getString(R.string.empty_body), 13f, MUTED, lines = 3))
            } else {
                column.addContent(text(s.labels.spentMonth, 12f, MUTED))
                column.addContent(text(s.spent, 22f, WHITE, bold = true))
                column.addContent(text(s.profile, 12f, GREEN))
                s.due.firstOrNull()?.let { d ->
                    column.addContent(LayoutElementBuilders.Spacer.Builder().setHeight(dp(8f)).build())
                    column.addContent(text("${s.labels.next}: ${d.name}", 13f, WHITE))
                    column.addContent(text("${d.amount} · ${d.whenText}", 12f, if (d.overdue) RED else MUTED))
                }
            }
            val open = ModifiersBuilders.Clickable.Builder().setId("open").setOnClick(
                ActionBuilders.LaunchAction.Builder().setAndroidActivity(
                    ActionBuilders.AndroidActivity.Builder().setPackageName(context.packageName).setClassName(WatchActivity::class.java.name).build()
                ).build()
            ).build()
            return LayoutElementBuilders.Box.Builder()
                .setWidth(expand()).setHeight(expand())
                .setModifiers(ModifiersBuilders.Modifiers.Builder().setClickable(open).setPadding(ModifiersBuilders.Padding.Builder().setAll(dp(18f)).build()).build())
                .addContent(column.build())
                .build()
        }

        private fun text(value: String, size: Float, color: Int, bold: Boolean = false, lines: Int = 1) = LayoutElementBuilders.Text.Builder()
            .setText(value)
            .setMaxLines(lines)
            .setMultilineAlignment(LayoutElementBuilders.TEXT_ALIGN_CENTER)
            .setFontStyle(LayoutElementBuilders.FontStyle.Builder().setSize(sp(size)).setColor(argb(color))
                .setWeight(if (bold) LayoutElementBuilders.FONT_WEIGHT_BOLD else LayoutElementBuilders.FONT_WEIGHT_NORMAL).build())
            .build()
    }
}
