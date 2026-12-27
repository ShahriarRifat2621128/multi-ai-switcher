package com.shahriarrifat.multiaiswitcher

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject
import java.util.UUID

/**
 * Prompt library + snippets: reusable prompt text the user saves
 * explicitly, stored locally only (same preferences file as profile
 * metadata, mirrored into the crash-safe snapshot and backup export).
 * Copying a prompt puts it on the clipboard for pasting into any
 * profile. Never paste passwords into a prompt — the UI warns, and
 * nothing here is ever sent anywhere by the app.
 */
object PromptStore {

    data class Prompt(
        val id: String,
        val title: String,
        val body: String,
        val tags: String = "",
        val pinned: Boolean = false,
        val updatedAt: Long = 0L,
        val useCount: Int = 0
    ) {
        fun tagList(): List<String> = ProfileStore.parseTags(tags)
        fun preview(maxChars: Int = 120): String {
            val flat = body.replace(Regex("\\s+"), " ").trim()
            return if (flat.length <= maxChars) flat
            else flat.substring(0, maxChars - 1).trimEnd() + "…"
        }
    }

    const val MAX_PROMPTS = 200
    const val MAX_TITLE = 80
    const val MAX_BODY = 20_000

    private const val KEY = "prompts"

    /** Pinned first, then most recently updated. */
    fun load(context: Context): List<Prompt> {
        val raw = ProfileStore.prefs(context).getString(KEY, null)
            ?: return emptyList()
        val arr = try {
            JSONArray(raw)
        } catch (e: Exception) {
            return emptyList()
        }
        return List(arr.length()) { i ->
            val o = arr.getJSONObject(i)
            Prompt(
                id = o.optString("id", "prompt_$i"),
                title = o.optString("title", "Untitled").take(MAX_TITLE),
                body = o.optString("body", "").take(MAX_BODY),
                tags = ProfileStore.normalizeTags(o.optString("tags", "")),
                pinned = o.optBoolean("pinned", false),
                updatedAt = o.optLong("updatedAt", 0L),
                useCount = o.optInt("useCount", 0).coerceAtLeast(0)
            )
        }.filter { it.title.isNotBlank() || it.body.isNotBlank() }
            .sortedWith(
                compareByDescending<Prompt> { it.pinned }
                    .thenByDescending { it.updatedAt }
            )
    }

    private fun saveAll(context: Context, list: List<Prompt>) {
        val arr = JSONArray()
        list.take(MAX_PROMPTS).forEach { p ->
            arr.put(
                JSONObject()
                    .put("id", p.id)
                    .put("title", p.title.trim().take(MAX_TITLE))
                    .put("body", p.body.take(MAX_BODY))
                    .put("tags", ProfileStore.normalizeTags(p.tags))
                    .put("pinned", p.pinned)
                    .put("updatedAt", p.updatedAt)
                    .put("useCount", p.useCount)
            )
        }
        ProfileStore.prefs(context).edit().putString(KEY, arr.toString()).commit()
        CrashSafeStore.writeSnapshot(context)
    }

    /** Create or update. Returns the saved prompt, or null at the cap. */
    fun upsert(
        context: Context,
        id: String?,
        title: String,
        body: String,
        tags: String,
        pinned: Boolean
    ): Prompt? {
        val list = load(context).toMutableList()
        val now = System.currentTimeMillis()
        val existing = list.firstOrNull { it.id == id }
        val saved = Prompt(
            id = existing?.id ?: UUID.randomUUID().toString(),
            title = title.trim().ifEmpty { "Untitled" }.take(MAX_TITLE),
            body = body.take(MAX_BODY),
            tags = ProfileStore.normalizeTags(tags),
            pinned = pinned,
            updatedAt = now,
            useCount = existing?.useCount ?: 0
        )
        if (existing == null) {
            if (list.size >= MAX_PROMPTS) return null
            list.add(saved)
        } else {
            val index = list.indexOfFirst { it.id == existing.id }
            list[index] = saved
        }
        saveAll(context, list)
        return saved
    }

    fun delete(context: Context, id: String) {
        saveAll(context, load(context).filter { it.id != id })
    }

    fun setPinned(context: Context, id: String, pinned: Boolean) {
        saveAll(
            context,
            load(context).map { if (it.id == id) it.copy(pinned = pinned) else it }
        )
    }

    /** Count a copy/use for local stats. */
    fun recordUse(context: Context, id: String) {
        saveAll(
            context,
            load(context).map {
                if (it.id == id) it.copy(useCount = it.useCount + 1) else it
            }
        )
    }

    fun search(list: List<Prompt>, query: String): List<Prompt> {
        val q = query.trim().lowercase().removePrefix("#")
        if (q.isEmpty()) return list
        return list.filter {
            it.title.lowercase().contains(q) ||
                it.body.lowercase().contains(q) ||
                it.tagList().any { tag -> tag.lowercase().contains(q) }
        }
    }

    fun toJsonArray(list: List<Prompt>): JSONArray {
        val arr = JSONArray()
        list.forEach { p ->
            arr.put(
                JSONObject()
                    .put("id", p.id)
                    .put("title", p.title)
                    .put("body", p.body)
                    .put("tags", p.tags)
                    .put("pinned", p.pinned)
                    .put("updatedAt", p.updatedAt)
                    .put("useCount", p.useCount)
            )
        }
        return arr
    }

    // ---- prompt packs: shareable JSON, merge-import (web/desktop parity) ----

    data class PackResult(val added: Int, val duplicates: Int, val skipped: Int)

    private val secretRe = Regex(
        "-----BEGIN (?:[A-Z0-9 ]+ )?PRIVATE KEY-----|" +
            "\\b(?:sk-[A-Za-z0-9_-]{16,}|gh[pousr]_[A-Za-z0-9]{20,}|" +
            "github_pat_[A-Za-z0-9_]{20,}|AKIA[0-9A-Z]{16}|" +
            "xox[baprs]-[A-Za-z0-9-]{10,}|AIza[0-9A-Za-z_-]{20,}|" +
            "eyJ[A-Za-z0-9_-]{10,}\\.[A-Za-z0-9_-]{10,}\\.[A-Za-z0-9_-]{5,})\\b|" +
            "\\b(?:Bearer|Basic)\\s+[A-Za-z0-9._~+/=-]{12,}|" +
            "\\b[a-z][a-z0-9+.-]*://[^\\s/:@]+:[^\\s/@]+@|" +
            "\\b[\\w-]*?(?:password|passwd|pwd|api[_ -]?key|access[_ -]?token|" +
            "auth[_ -]?token|refresh[_ -]?token|id[_ -]?token|" +
            "client[_ -]?secret|private[_ -]?key|secret|token|cookie|" +
            "session[_ -]?(?:id|token|cookie))(?:[_-][\\w-]+)*\\s*[:=]\\s*\\S+",
        RegexOption.IGNORE_CASE
    )

    private fun packSlug(title: String, index: Int): String {
        val slug = title.lowercase()
            .replace(Regex("[^a-z0-9]+"), "-")
            .trim('-')
            .take(48)
        return "${slug.ifEmpty { "prompt" }}-${index + 1}"
    }

    /**
     * Pack JSON carrying BOTH shapes every build reads: the web shape
     * (type:"prompt-pack", version:1, items) and the reference schema
     * (schemaVersion:1, name, prompts). No profile/session data, ever.
     */
    fun exportPackJson(context: Context): String {
        val items = JSONArray()
        // A pack is a shareable file: secret-shaped items never leave in
        // it (web/desktop parity). Private backups stay faithful.
        load(context)
            .filter { !secretRe.containsMatchIn(it.title + "\n" + it.body) }
            .forEachIndexed { index, p ->
            val tags = JSONArray()
            p.tagList().forEach { tags.put(it) }
            items.put(
                JSONObject()
                    .put("id", packSlug(p.title, index))
                    .put("kind", "prompt")
                    .put("title", p.title)
                    .put("tags", tags)
                    .put("body", p.body)
            )
        }
        return JSONObject()
            .put("app", "multi-ai-switcher")
            .put("type", "prompt-pack")
            .put("version", 1)
            .put("schemaVersion", 1)
            .put("name", "My prompt pack")
            .put("exportedAt", java.time.Instant.now().toString())
            .put("items", items)
            .put("prompts", items)
            .toString(2)
    }

    /**
     * Merge-import a pack (web items, reference prompts, or a bare
     * array). Existing prompts are kept; duplicates (title+body) are
     * skipped; secret-shaped items are refused, never imported.
     * Throws on a wrong/newer pack shape or when nothing is usable.
     */
    fun importPackJson(context: Context, raw: String): PackResult {
        val trimmed = raw.trim()
        val root = if (trimmed.startsWith("[")) null else JSONObject(trimmed)
        val arr = when {
            root == null -> JSONArray(trimmed)
            root.has("items") -> root.optJSONArray("items")
            else -> root.optJSONArray("prompts")
        } ?: throw IllegalArgumentException("Not a prompt pack file.")
        if (root != null) {
            val type = root.optString("type", "")
            if (type.isNotEmpty() && type != "prompt-pack") {
                throw IllegalArgumentException("Not a prompt pack file.")
            }
            if (root.optInt("version", 1) > 1 ||
                root.optInt("schemaVersion", 1) > 1
            ) {
                throw IllegalArgumentException(
                    "Prompt pack was made by a newer version of the app."
                )
            }
        }
        val existing = load(context)
        val seen = existing.map { "${it.title}\n${it.body}" }.toMutableSet()
        val fresh = mutableListOf<Prompt>()
        var duplicates = 0
        var skipped = 0
        for (i in 0 until minOf(arr.length(), 500)) {
            val o = arr.optJSONObject(i)
            val title = o?.optString("title", "")?.trim().orEmpty()
                .take(MAX_TITLE)
            val body = o?.optString("body", "").orEmpty().take(MAX_BODY)
            if (o == null || title.isEmpty() || body.isBlank() ||
                secretRe.containsMatchIn(body) ||
                secretRe.containsMatchIn(title)
            ) {
                skipped++
                continue
            }
            val key = "$title\n$body"
            if (key in seen) {
                duplicates++
                continue
            }
            seen.add(key)
            val tagsRaw = when (val tagsValue = o.opt("tags")) {
                is JSONArray -> List(tagsValue.length()) { j ->
                    tagsValue.optString(j, "")
                }.joinToString(", ")
                is String -> tagsValue
                else -> ""
            }
            fresh.add(
                Prompt(
                    id = UUID.randomUUID().toString(),
                    title = title,
                    body = body,
                    tags = ProfileStore.normalizeTags(tagsRaw),
                    pinned = false,
                    updatedAt = System.currentTimeMillis(),
                    useCount = 0
                )
            )
        }
        if (fresh.isEmpty() && duplicates == 0) {
            throw IllegalArgumentException("No usable prompts in this pack.")
        }
        val room = (MAX_PROMPTS - existing.size).coerceAtLeast(0)
        val toAdd = fresh.take(room)
        if (toAdd.isNotEmpty()) saveAll(context, toAdd + existing)
        return PackResult(
            added = toAdd.size,
            duplicates = duplicates,
            skipped = skipped + (fresh.size - toAdd.size)
        )
    }

    /** Replace the library from a validated backup array. */
    fun importFrom(context: Context, arr: JSONArray): Int {
        val imported = mutableListOf<Prompt>()
        for (i in 0 until arr.length()) {
            if (imported.size >= MAX_PROMPTS) break
            val o = arr.optJSONObject(i) ?: continue
            val title = o.optString("title", "").trim().take(MAX_TITLE)
            val body = o.optString("body", "").take(MAX_BODY)
            if (title.isEmpty() && body.isBlank()) continue
            imported.add(
                Prompt(
                    id = o.optString("id", "").ifBlank {
                        UUID.randomUUID().toString()
                    },
                    title = title.ifEmpty { "Untitled" },
                    body = body,
                    tags = ProfileStore.normalizeTags(o.optString("tags", "")),
                    pinned = o.optBoolean("pinned", false),
                    updatedAt = o.optLong("updatedAt", 0L)
                        .coerceIn(0L, System.currentTimeMillis()),
                    useCount = o.optInt("useCount", 0).coerceIn(0, 1_000_000)
                )
            )
        }
        // De-duplicate ids a crafted file might repeat.
        val deduped = imported.distinctBy { it.id }
        saveAll(context, deduped)
        return deduped.size
    }
}
