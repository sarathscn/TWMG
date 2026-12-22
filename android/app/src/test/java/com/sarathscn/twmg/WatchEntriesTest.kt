package com.sarathscn.twmg

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class WatchEntriesTest {
    private val ok = """{"id":"0b5e3c1e-1111-4a2b-9c3d-123456789abc","profile":"p1","account":"bank","category":"Food & dining","amount":12050,"date":"2026-12-22","time":"09:41"}"""

    @Test fun aWatchEntryBecomesAnExpenseRecord() {
        val (profile, r) = WatchEntries.read(ok)!!
        assertEquals("p1", profile)
        assertEquals("expense", r.getString("type"))
        assertEquals(12050L, r.getLong("amount"))
        assertEquals("Food & dining", r.getString("name"))
        assertEquals("bank", r.getString("account"))
        assertEquals("2026-12-22", r.getString("date"))
        assertEquals("09:41", r.getString("time"))
    }

    @Test fun anythingOffIsRefused() {
        for (bad in listOf(
            ok.replace("12050", "0"), ok.replace("12050", "-5"), ok.replace("12050", "9000000000000"),
            ok.replace("2026-12-22", "22/12/2026"), ok.replace("09:41", "9am"),
            ok.replace("0b5e3c1e-1111-4a2b-9c3d-123456789abc", "../x"), ok.replace("Food & dining", ""),
            ok.replace("\"bank\"", "\"\""), "not json", "{}",
        )) assertNull(bad, WatchEntries.read(bad))
    }
}
