package com.shahriarrifat.multiaiswitcher

import android.content.Context
import android.os.Process
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream

/**
 * Crash-safe mirror of the local metadata store.
 *
 * SharedPreferences stays the primary store (profile processes read it
 * directly). After every mutation we also write a snapshot file —
 * the same content as backup export: profile metadata, settings,
 * saved vault and prompt library. It NEVER contains the app PIN hash,
 * passwords, cookies, tokens or WebView/session data.
 *
 * Writes are atomic: write to a per-process temp file, fsync, keep the
 * previous snapshot as ".bak", then rename over the target. A crash or
 * power loss mid-write therefore leaves either the old or the new
 * snapshot intact, never a half-written file. On load, if the
 * preferences copy is missing or corrupt, profiles are restored from
 * the snapshot (falling back to the ".bak" copy).
 */
object CrashSafeStore {

    private const val SNAPSHOT_NAME = "profile-store-snapshot.json"

    fun snapshotFile(context: Context): File =
        File(context.filesDir, SNAPSHOT_NAME)

    private fun backupFile(context: Context): File =
        File(context.filesDir, "$SNAPSHOT_NAME.bak")

    /** Snapshot current metadata. Best-effort: never throws to callers. */
    fun writeSnapshot(context: Context) {
        try {
            val text = ProfileStore.exportJson(context)
            JSONObject(text) // validate before it becomes the safety copy
            atomicWrite(snapshotFile(context), text)
        } catch (e: Exception) {
            // The primary SharedPreferences store is already committed;
            // a failed mirror must not break the user's action.
        }
    }

    fun atomicWrite(target: File, text: String) {
        val dir = target.parentFile ?: return
        if (!dir.exists()) dir.mkdirs()
        // Per-process temp name: profile processes may snapshot at the
        // same time and must not clobber each other's temp file.
        val tmp = File(dir, target.name + ".tmp." + Process.myPid())
        FileOutputStream(tmp).use { out ->
            out.write(text.toByteArray(Charsets.UTF_8))
            out.flush()
            out.fd.sync()
        }
        if (target.exists()) {
            try {
                // The .bak copy gets the same atomic treatment: temp
                // file, fsync, rename — never a torn backup.
                val bakTmp = File(
                    dir, target.name + ".bak.tmp." + Process.myPid()
                )
                FileOutputStream(bakTmp).use { out ->
                    out.write(target.readBytes())
                    out.flush()
                    out.fd.sync()
                }
                if (!bakTmp.renameTo(File(dir, target.name + ".bak"))) {
                    bakTmp.copyTo(
                        File(dir, target.name + ".bak"), overwrite = true
                    )
                    bakTmp.delete()
                }
            } catch (e: Exception) {
                // Keeping the previous copy is best-effort.
            }
        }
        if (!tmp.renameTo(target)) {
            // Same-directory rename should not fail; fall back to copy.
            tmp.copyTo(target, overwrite = true)
            tmp.delete()
        }
    }

    /** Latest valid snapshot text, or null. Tries main, then ".bak". */
    fun readSnapshot(context: Context): String? {
        for (file in listOf(snapshotFile(context), backupFile(context))) {
            try {
                if (!file.exists() || file.length() == 0L) continue
                val text = file.readText(Charsets.UTF_8)
                // Must parse AND look like our snapshot to be trusted.
                if (!JSONObject(text).has("profiles")) continue
                return text
            } catch (e: Exception) {
                // Corrupt copy: try the next one.
            }
        }
        return null
    }

    /** Human-readable status for the stats screen. */
    fun statusLabel(context: Context): String {
        val file = snapshotFile(context)
        return if (file.exists() && file.length() > 0L) {
            val minutes = (System.currentTimeMillis() - file.lastModified()) / 60_000L
            val whenLabel = when {
                minutes < 1L -> "just now"
                minutes < 60L -> "${minutes}m ago"
                minutes < 60L * 24L -> "${minutes / 60L}h ago"
                else -> "${minutes / (60L * 24L)}d ago"
            }
            "Crash-safe backup: saved $whenLabel (atomic write + .bak copy, " +
                "no PIN/passwords/sessions inside)"
        } else {
            "Crash-safe backup: not written yet — it is created automatically " +
                "the first time profiles, vault, prompts or settings change."
        }
    }
}
