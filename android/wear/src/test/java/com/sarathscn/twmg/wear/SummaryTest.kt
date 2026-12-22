package com.sarathscn.twmg.wear

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class SummaryTest {
    // The shape lib/watch-summary.ts sends (tests/watch-summary.test.ts checks that side).
    private val sample = """{"v":1,"profile":"Personal","currency":"INR","today":"2026-12-21",
        "month":{"label":"December 2026","spent":"₹15,020.00","income":"₹50,000.00"},
        "accounts":[{"name":"Bank","emoji":"🏦","balance":"₹39,901.00","negative":false},{"name":"Cash","balance":"-₹20.00","negative":true}],
        "recent":[{"name":"Tea","date":"20 Dec","type":"expense","amount":"−₹20.00"}],
        "due":[{"name":"Gym","when":"Overdue by 2 days","amount":"₹1,500.00","overdue":true}],
        "labels":{"spent":"Spent","income":"Income","accounts":"Accounts","recent":"Recent transactions","due":"Coming up","none":"Nothing due soon","empty":"No transactions yet"}}"""

    @Test fun readsWhatThePhoneSends() {
        val s = Summary.parse(sample, 42)!!
        assertEquals("Personal", s.profile)
        assertEquals("₹15,020.00", s.spent)
        assertEquals(listOf("Bank", "Cash"), s.accounts.map { it.name })
        assertEquals("🏦", s.accounts[0].emoji)
        assertNull(s.accounts[1].emoji)
        assertTrue(s.accounts[1].negative)
        assertEquals("Overdue by 2 days", s.due[0].whenText)
        assertEquals("Coming up", s.labels.due)
        assertEquals(42L, s.sentAt)
    }

    @Test fun nothingOrSomethingElseShowsTheEmptyScreen() {
        assertNull(Summary.parse(null))
        assertNull(Summary.parse(""))
        assertNull(Summary.parse("not json"))
        assertNull(Summary.parse(sample.replace("\"v\":1", "\"v\":2")))
        assertNull(Summary.parse("""{"v":1,"profile":"P"}"""))
    }

    @Test fun listsAreCapped() {
        val many = (1..50).joinToString(",") { """{"name":"T$it","date":"1 Dec","type":"expense","amount":"₹1"}""" }
        val s = Summary.parse(sample.replace(Regex("\"recent\":\\[[^\\]]*\\]"), "\"recent\":[$many]"))!!
        assertEquals(20, s.recent.size)
    }
}
