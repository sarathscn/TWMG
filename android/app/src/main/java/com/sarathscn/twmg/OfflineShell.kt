package com.sarathscn.twmg

import android.content.Context
import android.webkit.WebResourceResponse
import org.json.JSONObject
import java.io.IOException

/**
 * The web app built into the APK (assets/web, copied by scripts/android-web-bundle.mjs), so TWMG starts
 * with no internet, even on first launch, and guest mode works fully offline.
 *
 * Pages are served for the app's own https address, so the page keeps its origin: its storage, the
 * native bridge and sign-in behave exactly as online. A page comes from the APK only when the phone is
 * offline or the site couldn't be reached; online, the live site is used so updates arrive as usual.
 * Hashed build files (/_next/static/…) never change once published, so they always come from the APK
 * when it has them, which also makes startup faster. Bundled pages carry the site's security headers.
 */
object OfflineShell {
    private const val ROOT = "web"
    @Volatile private var headerCache: Map<String, String>? = null

    /** The bundled file for a page the app can show offline, or null. */
    fun pageFor(path: String?): String? = when (path ?: "") {
        "", "/" -> "index.html"
        "/login" -> "login.html"
        "/terms" -> "terms.html"
        "/privacy" -> "privacy.html"
        else -> null
    }

    private val staticPath = Regex("^/_next/static/[A-Za-z0-9._~\\-/]+$")

    /** The bundled file for a build asset, or null. Anything that could step outside the folder is refused. */
    fun assetFor(path: String?): String? {
        val p = path ?: return null
        if (p == "/favicon.svg") return "favicon.svg"
        if (!staticPath.matches(p) || p.split('/').any { it == ".." || it == "." }) return null
        // Stored without the leading "_": the Android build leaves out asset folders whose names start with it.
        return p.removePrefix("/_")
    }

    fun mimeFor(file: String): String = when (file.substringAfterLast('.', "").lowercase()) {
        "html" -> "text/html"
        "js", "mjs" -> "text/javascript"
        "css" -> "text/css"
        "json" -> "application/json"
        "svg" -> "image/svg+xml"
        "png" -> "image/png"
        "ico" -> "image/x-icon"
        "woff2" -> "font/woff2"
        "woff" -> "font/woff"
        "txt" -> "text/plain"
        else -> "application/octet-stream"
    }

    fun available(context: Context) = try { context.assets.open("$ROOT/index.html").close(); true } catch (e: IOException) { false }

    private fun securityHeaders(context: Context): Map<String, String> = headerCache ?: try {
        val o = JSONObject(context.assets.open("$ROOT/headers.json").bufferedReader().use { it.readText() })
        o.keys().asSequence().associateWith { o.getString(it) }
    } catch (e: Exception) { emptyMap<String, String>() }.also { headerCache = it }

    private fun open(context: Context, file: String, headers: Map<String, String>): WebResourceResponse? = try {
        WebResourceResponse(mimeFor(file), if (mimeFor(file).startsWith("text/") || file.endsWith(".svg") || file.endsWith(".json")) "utf-8" else null,
            200, "OK", headers, context.assets.open("$ROOT/$file"))
    } catch (e: IOException) { null }

    /** A bundled page, with the site's security headers. Refuses to serve one if those headers are missing. */
    fun page(context: Context, path: String?): WebResourceResponse? {
        val file = pageFor(path) ?: return null
        val headers = securityHeaders(context)
        if (headers["Content-Security-Policy"].isNullOrBlank()) return null
        return open(context, file, headers + ("Cache-Control" to "no-store"))
    }

    fun asset(context: Context, path: String?): WebResourceResponse? {
        val file = assetFor(path) ?: return null
        return open(context, file, mapOf("Cache-Control" to "public, max-age=31536000, immutable", "X-Content-Type-Options" to "nosniff"))
    }
}
