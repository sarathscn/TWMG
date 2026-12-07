package com.sarathscn.twmg

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class OfflineShellTest {
    @Test fun onlyAppPagesHaveAnOfflineCopy() {
        assertEquals("index.html", OfflineShell.pageFor("/"))
        assertEquals("index.html", OfflineShell.pageFor(""))
        assertEquals("login.html", OfflineShell.pageFor("/login"))
        assertEquals("privacy.html", OfflineShell.pageFor("/privacy"))
        assertNull(OfflineShell.pageFor("/api/finance"))
        assertNull(OfflineShell.pageFor("/auth/callback"))
        assertNull(OfflineShell.pageFor("/logout"))
    }

    @Test fun buildFilesAreServedButNothingOutsideTheFolder() {
        assertEquals("next/static/chunks/abc123.js", OfflineShell.assetFor("/_next/static/chunks/abc123.js"))
        assertEquals("favicon.svg", OfflineShell.assetFor("/favicon.svg"))
        assertNull(OfflineShell.assetFor("/_next/static/../headers.json"))
        assertNull(OfflineShell.assetFor("/_next/static/./x.js"))
        assertNull(OfflineShell.assetFor("/_next/data/x.json"))
        assertNull(OfflineShell.assetFor("/api/reminders"))
        assertNull(OfflineShell.assetFor("/_next/static/a%2F..%2Fb"))
        assertNull(OfflineShell.assetFor(null))
    }

    @Test fun typesMatchTheFiles() {
        assertEquals("text/javascript", OfflineShell.mimeFor("_next/static/chunks/a.js"))
        assertEquals("text/css", OfflineShell.mimeFor("a.css"))
        assertEquals("font/woff2", OfflineShell.mimeFor("media/x.woff2"))
        assertEquals("application/octet-stream", OfflineShell.mimeFor("unknown.bin"))
    }
}
