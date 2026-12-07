package com.sarathscn.twmg

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.AtomicFile
import java.io.File
import java.nio.ByteBuffer
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/**
 * Guest mode's data: the whole guest store (profiles and records, as JSON from the web app) kept in the
 * app's private storage, encrypted with AES-256-GCM. The key is created inside the Android Keystore and
 * can't be read out or copied off the phone, so the file is useless anywhere else. Uninstalling the app
 * or clearing its storage deletes both; the web app offers passphrase-protected backups for that reason.
 *
 * Writes go to a temporary file that replaces the old one only once complete, so a crash or a full disk
 * mid-write leaves the previous copy intact.
 */
object GuestStore {
    private const val KEY_ALIAS = "twmg_guest_store_v1"
    private const val PREFS = "twmg"
    private const val KEY_ACTIVE = "guest_mode"
    private const val MAGIC = 0x54574731 // "TWG1"
    const val MAX_BYTES = 20_000_000

    private fun file(context: Context) = AtomicFile(File(File(context.filesDir, "guest").apply { mkdirs() }, "store.bin"))

    fun active(context: Context) = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getBoolean(KEY_ACTIVE, false)
    fun setActive(context: Context, on: Boolean) = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putBoolean(KEY_ACTIVE, on).apply()
    fun exists(context: Context) = file(context).baseFile.exists()

    private fun key(): SecretKey {
        val store = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        (store.getKey(KEY_ALIAS, null) as? SecretKey)?.let { return it }
        val generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")
        generator.init(KeyGenParameterSpec.Builder(KEY_ALIAS, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setKeySize(256)
            .build())
        return generator.generateKey()
    }

    /** The saved store as JSON, or "" when there is none. Throws if the file exists but can't be decrypted. */
    fun read(context: Context): String {
        val f = file(context)
        if (!f.baseFile.exists()) return ""
        val bytes = f.readFully()
        val buffer = ByteBuffer.wrap(bytes)
        require(bytes.size > 20 && buffer.int == MAGIC) { "Unrecognised guest store" }
        val iv = ByteArray(buffer.get().toInt()).also { buffer.get(it) }
        val sealed = ByteArray(buffer.remaining()).also { buffer.get(it) }
        val cipher = Cipher.getInstance("AES/GCM/NoPadding").apply { init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(128, iv)) }
        return String(cipher.doFinal(sealed), Charsets.UTF_8)
    }

    fun write(context: Context, json: String): Boolean {
        val plain = json.toByteArray(Charsets.UTF_8)
        if (plain.isEmpty() || plain.size > MAX_BYTES) return false
        val cipher = Cipher.getInstance("AES/GCM/NoPadding").apply { init(Cipher.ENCRYPT_MODE, key()) }
        val sealed = cipher.doFinal(plain)
        val iv = cipher.iv
        val out = ByteBuffer.allocate(4 + 1 + iv.size + sealed.size).putInt(MAGIC).put(iv.size.toByte()).put(iv).put(sealed).array()
        val f = file(context)
        val stream = f.startWrite()
        return try { stream.write(out); f.finishWrite(stream); true } catch (e: Exception) { f.failWrite(stream); false }
    }

    /** Removes the guest data from this phone. The web app only calls this after the person confirms. */
    fun clear(context: Context) {
        file(context).delete()
        setActive(context, false)
    }
}
