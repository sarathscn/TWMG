package com.sarathscn.twmg.wear

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test
import java.time.LocalDateTime

class QuickAddTest {
    private fun type(keys: String, scale: Long = 100) = keys.map { it.toString() }.fold("") { t, k -> QuickAdd.press(t, k, scale) }

    @Test fun thePadOnlyAllowsAmountsTheCurrencyCanHold() {
        assertEquals("120.5", type("120.5"))
        assertEquals("two decimals for rupees", "120.55", type("120.555"))
        assertEquals("12", type("1.2".replace(".", ""), 1))
        assertEquals("no decimal point for a currency without minor units", "12", type("1.2", 1))
        assertEquals("three for dinars", "120.555", type("120.555", 1000))
        assertEquals("0.5", type(".5"))
        assertEquals("no leading zero", "5", type("05"))
        assertEquals("1.5", type("1..5"))
        assertEquals("nine digits at most", "123456789", type("1234567890"))
        assertEquals("12", QuickAdd.press("120", "⌫", 100))
    }

    @Test fun amountsBecomeMinorUnits() {
        assertEquals(12050L, QuickAdd.minorUnits("120.5", 100))
        assertEquals(12000L, QuickAdd.minorUnits("120.", 100))
        assertEquals(120L, QuickAdd.minorUnits("120", 1))
        assertEquals(120555L, QuickAdd.minorUnits("120.555", 1000))
        assertNull(QuickAdd.minorUnits("", 100))
        assertNull(QuickAdd.minorUnits("0", 100))
        assertNull(QuickAdd.minorUnits("0.001", 100))
    }

    @Test fun theMessageHasWhatThePhoneChecks() {
        val m = QuickAdd.message("p1", "bank", "Food & dining", 12050, LocalDateTime.of(2026, 12, 22, 9, 41), "0b5e3c1e-1111-4a2b-9c3d-123456789abc")
        assertEquals("0b5e3c1e-1111-4a2b-9c3d-123456789abc", m.getString("id"))
        assertEquals("p1", m.getString("profile"))
        assertEquals("bank", m.getString("account"))
        assertEquals("Food & dining", m.getString("category"))
        assertEquals(12050L, m.getLong("amount"))
        assertEquals("2026-12-22", m.getString("date"))
        assertEquals("09:41", m.getString("time"))
    }
}
