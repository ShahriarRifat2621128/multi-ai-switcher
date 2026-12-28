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
        val useCount: Int = 0,
        /** Wave3: star favorite — stays on top in every library sort. */
        val favorite: Boolean = false,
        /** Wave3: last copy/use time (0 = never), for recently-used sort. */
        val lastUsed: Long = 0L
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

    /** Favorites first, then pinned, then most recently updated. */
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
                useCount = o.optInt("useCount", 0).coerceIn(0, 1_000_000),
                favorite = o.optBoolean("favorite", false),
                lastUsed = o.optLong("lastUsed", 0L).coerceAtLeast(0L)
            )
        }.filter { it.title.isNotBlank() || it.body.isNotBlank() }
            .sortedWith(
                compareByDescending<Prompt> { it.favorite }
                    .thenByDescending { it.pinned }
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
                    .put("favorite", p.favorite)
                    .put("lastUsed", p.lastUsed)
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
        pinned: Boolean,
        favorite: Boolean = false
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
            // Editing keeps count/last-used (web parity); favorite is
            // passed in from the edit form's checkbox.
            useCount = existing?.useCount ?: 0,
            favorite = favorite,
            lastUsed = existing?.lastUsed ?: 0L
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

    fun setFavorite(context: Context, id: String, favorite: Boolean) {
        saveAll(
            context,
            load(context).map {
                if (it.id == id) it.copy(favorite = favorite) else it
            }
        )
    }

    /** Count a copy/use for local stats + recently-used sort. */
    fun recordUse(context: Context, id: String) {
        val now = System.currentTimeMillis()
        saveAll(
            context,
            load(context).map {
                if (it.id == id) {
                    it.copy(
                        useCount = (it.useCount + 1).coerceAtMost(1_000_000),
                        lastUsed = now
                    )
                } else {
                    it
                }
            }
        )
    }

    /** Duplicate as a fresh prompt (counts/favorite reset, web parity). */
    fun duplicate(context: Context, id: String): Boolean {
        val list = load(context)
        val source = list.firstOrNull { it.id == id } ?: return false
        if (list.size >= MAX_PROMPTS) return false
        saveAll(
            context,
            listOf(
                source.copy(
                    id = UUID.randomUUID().toString(),
                    title = (source.title + " (copy)").take(MAX_TITLE),
                    pinned = false,
                    favorite = false,
                    useCount = 0,
                    lastUsed = 0L,
                    updatedAt = System.currentTimeMillis()
                )
            ) + list
        )
        return true
    }

    val sortModes = listOf("used", "copied", "newest", "title")

    fun sortMode(context: Context): String =
        ProfileStore.prefs(context).getString("libSort", "used")
            ?.takeIf { it in sortModes } ?: "used"

    fun setSortMode(context: Context, mode: String) {
        ProfileStore.prefs(context).edit()
            .putString("libSort", mode.takeIf { it in sortModes } ?: "used")
            .commit()
    }

    /** Favorites (then pinned) first, then the chosen sort mode. */
    fun sorted(list: List<Prompt>, mode: String): List<Prompt> =
        Wave3.librarySort(
            list, mode,
            favorite = { it.favorite },
            pinned = { it.pinned },
            lastUsed = { it.lastUsed },
            useCount = { it.useCount },
            at = { it.updatedAt },
            title = { it.title }
        )

    // ---- remembered {{variable}} values (local only, never exported) ----
    private const val VAR_MEMORY_KEY = "promptVarMemory"

    fun varMemory(context: Context): Map<String, String> {
        val raw = ProfileStore.prefs(context)
            .getString(VAR_MEMORY_KEY, null) ?: return emptyMap()
        val obj = try {
            JSONObject(raw)
        } catch (e: Exception) {
            return emptyMap()
        }
        val map = mutableMapOf<String, String>()
        obj.keys().forEach { key -> map[key] = obj.optString(key, "") }
        return Wave3.sanitizeVarMemory(map)
    }

    fun saveVarMemory(context: Context, memory: Map<String, String>) {
        val clean = Wave3.sanitizeVarMemory(memory)
        val obj = JSONObject()
        clean.forEach { (key, value) -> obj.put(key, value) }
        ProfileStore.prefs(context).edit()
            .putString(VAR_MEMORY_KEY, obj.toString()).commit()
    }

    /**
     * Ranked multi-word search (Wave3): every word must match, title
     * hits outrank tags, which outrank body; accent-insensitive and
     * Bangla-safe. Empty query keeps the incoming (display) order.
     */
    fun search(list: List<Prompt>, query: String): List<Prompt> {
        if (query.isBlank()) return list
        return list.map {
            it to Wave3.searchScore(it.title, it.tagList(), it.body, query)
        }.filter { it.second >= 0 }
            .sortedByDescending { it.second }
            .map { it.first }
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
                    .put("favorite", p.favorite)
                    .put("lastUsed", p.lastUsed)
            )
        }
        return arr
    }

    // ---- prompt packs: shareable JSON, merge-import (web/desktop parity) ----

    data class PackResult(val added: Int, val duplicates: Int, val skipped: Int)

    // Single definition in Wave3 (web SECRET_LIKE parity).
    private val secretRe = Wave3.secretRegex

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
                    useCount = 0,
                    favorite = false,
                    lastUsed = 0L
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
                    useCount = o.optInt("useCount", 0).coerceIn(0, 1_000_000),
                    favorite = o.optBoolean("favorite", false),
                    lastUsed = o.optLong("lastUsed", 0L)
                        .coerceIn(0L, System.currentTimeMillis())
                )
            )
        }
        // De-duplicate ids a crafted file might repeat.
        val deduped = imported.distinctBy { it.id }
        saveAll(context, deduped)
        return deduped.size
    }
}
