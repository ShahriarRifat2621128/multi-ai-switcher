package com.shahriarrifat.multiaiswitcher

import java.text.Normalizer
import java.util.Locale
import kotlin.math.roundToInt

/**
 * Wave3 parity logic, ported from the pure helpers in index.html
 * (WAVE3-START..WAVE3-END, unit-tested there by
 * tests/wave3-features.test.js): ranked multi-word search, recent
 * searches, pinned/sortable vault briefs, favorite/most-used prompt
 * sorting, remembered {{variable}} values, stats insights + CSV, and
 * the resumable getting-started checklist.
 *
 * Pure Kotlin: no Android types, no storage, no network, so the rules
 * stay identical across platforms. Nothing here ever handles account
 * passwords — login stays on official sites only, and secret-looking
 * text is never remembered (recent searches / variable values).
 */
object Wave3 {

    // Same secret-shape guard as the web SECRET_LIKE / prompt-pack
    // filter. A safety net for obvious shapes, not a guarantee.
    val secretRegex = Regex(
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

    fun looksSecret(text: String?): Boolean =
        !text.isNullOrEmpty() && secretRegex.containsMatchIn(text)

    // ------------------------------------------------------------ search
    /**
     * NFKD + strip Latin combining accents only (U+0300–U+036F): Bangla
     * vowel signs are combining marks too and must survive. Zero-width
     * characters are dropped.
     */
    fun searchNormalize(text: String?): String =
        Normalizer.normalize(text.orEmpty(), Normalizer.Form.NFKD)
            .replace(Regex("[\\u0300-\\u036f\\u200b-\\u200d\\ufeff]"), "")
            .lowercase(Locale.ROOT)

    /** Android search has always accepted "#tag"; keep that per word. */
    fun stripTagHashes(query: String): String =
        query.replace(Regex("(^|\\s)#"), "$1")

    fun searchTokens(query: String?): List<String> =
        searchNormalize(stripTagHashes(query.orEmpty()))
            .split(Regex("\\s+"))
            .filter { it.isNotEmpty() }
            .distinct()
            .take(8)

    /**
     * Every query word must match somewhere (AND); title hits outrank
     * tag hits, which outrank body hits; word-prefix and exact-title
     * matches earn a bonus. Returns -1 for no match.
     */
    fun searchScore(
        title: String?,
        tags: List<String>,
        body: String?,
        query: String?
    ): Int {
        val tokens = searchTokens(query)
        if (tokens.isEmpty()) return -1
        val normTitle = searchNormalize(title)
        val normTags = searchNormalize(tags.joinToString(" "))
        val normBody = searchNormalize(body)
        val wordSplit = Regex("[^a-z0-9\\u0980-\\u09ff]+")
        val titleWords = normTitle.split(wordSplit).filter { it.isNotEmpty() }
        val tagWords = normTags.split(wordSplit).filter { it.isNotEmpty() }
        var score = 0
        for (tok in tokens) {
            var best = 0
            if (normTitle == tok) {
                best = 120
            } else if (titleWords.any { it.startsWith(tok) }) {
                best = 80
            } else if (normTitle.contains(tok)) {
                best = 55
            }
            if (tagWords.any { it.startsWith(tok) }) {
                best = maxOf(best, 45)
            } else if (normTags.contains(tok)) {
                best = maxOf(best, 30)
            }
            if (normBody.contains(tok)) best = maxOf(best, 12)
            if (best == 0) return -1
            score += best
        }
        if (tokens.size > 1 && normTitle.contains(tokens.joinToString(" "))) {
            score += 40
        }
        return score
    }

    fun searchMatches(text: String?, query: String?): Boolean {
        val tokens = searchTokens(query)
        if (tokens.isEmpty()) return true
        val hay = searchNormalize(text)
        return tokens.all { hay.contains(it) }
    }

    fun searchSnippet(text: String?, query: String?, radius: Int = 60): String {
        val raw = text.orEmpty().replace(Regex("\\s+"), " ").trim()
        val r = radius.coerceIn(20, 160)
        if (raw.length <= r * 2) return raw
        val hay = searchNormalize(raw)
        var at = -1
        for (tok in searchTokens(query)) {
            val i = hay.indexOf(tok)
            if (i >= 0 && (at < 0 || i < at)) at = i
        }
        if (at < 0) return raw.substring(0, r * 2).trim() + "…"
        // Normalized offsets can drift from raw offsets (NFKD
        // expansion); clamp both ends into the raw string.
        val end = minOf(raw.length, at + r)
        val start = minOf(maxOf(0, at - r), end)
        return (if (start > 0) "…" else "") +
            raw.substring(start, end).trim() +
            if (end < raw.length) "…" else ""
    }

    /**
     * Recent searches: newest first, de-duplicated case/accent-
     * insensitively, capped at 8. Too-short and secret-looking queries
     * are never remembered.
     */
    fun recentSearchesAdd(list: List<String>, query: String?): List<String> {
        val q = query.orEmpty().trim().replace(Regex("\\s+"), " ").take(60)
        val clean = list.filter { it.isNotBlank() }
            .map { it.trim().take(60) }
        if (q.length < 2 || looksSecret(q)) return clean.take(8)
        return (listOf(q) + clean.filter {
            searchNormalize(it) != searchNormalize(q)
        }).take(8)
    }

    // ------------------------------------------------------------- sorts
    /** Vault briefs: pinned first in every sort (web vaultSortItems). */
    fun <T> vaultSort(
        items: List<T>,
        mode: String,
        pinned: (T) -> Boolean,
        at: (T) -> Long,
        title: (T) -> String,
        size: (T) -> Int
    ): List<T> {
        val byMode: Comparator<T> = when (mode) {
            "oldest" -> compareBy { at(it) }
            "title" -> compareBy { title(it).lowercase(Locale.ROOT) }
            "largest" -> compareByDescending { size(it) }
            else -> compareByDescending { at(it) } // newest + fallback
        }
        return items.sortedWith(
            compareByDescending<T> { pinned(it) }.then(byMode)
        )
    }

    /**
     * Prompt library: favorites first, then pinned (Android's older
     * pin), then the chosen mode (web librarySortItems + pin).
     */
    fun <T> librarySort(
        items: List<T>,
        mode: String,
        favorite: (T) -> Boolean,
        pinned: (T) -> Boolean,
        lastUsed: (T) -> Long,
        useCount: (T) -> Int,
        at: (T) -> Long,
        title: (T) -> String
    ): List<T> {
        val byMode: Comparator<T> = when (mode) {
            "copied" -> compareByDescending<T> { useCount(it) }
                .thenByDescending { lastUsed(it) }
            "newest" -> compareByDescending { at(it) }
            "title" -> compareBy { title(it).lowercase(Locale.ROOT) }
            else -> compareByDescending<T> { lastUsed(it) } // used
                .thenByDescending { at(it) }
        }
        return items.sortedWith(
            compareByDescending<T> { favorite(it) }
                .thenByDescending { pinned(it) }
                .then(byMode)
        )
    }

    // ------------------------------------------- remembered {{variables}}
    /** Cap count/lengths; drop secret-looking keys and values. */
    fun sanitizeVarMemory(memory: Map<String, String>): Map<String, String> {
        val out = LinkedHashMap<String, String>()
        for ((k, v) in memory.entries.take(60)) {
            val key = k.trim().take(40)
            val value = v.take(200)
            if (key.isEmpty() || value.isEmpty()) continue
            if (looksSecret(key) || looksSecret(value)) continue
            out[key] = value
            if (out.size >= 40) break
        }
        return out
    }

    /** {{variable}} names in a prompt body, in order, de-duplicated. */
    fun promptVariables(body: String): List<String> =
        Regex("\\{\\{\\s*([^{}]+?)\\s*\\}\\}")
            .findAll(body)
            .map { it.groupValues[1].trim() }
            .filter { it.isNotEmpty() }
            .distinct()
            .take(20)
            .toList()

    fun fillVariables(body: String, values: Map<String, String>): String {
        var text = body
        for ((name, value) in values) {
            text = text.replace(
                Regex(
                    "\\{\\{\\s*" + Regex.escape(name) + "\\s*\\}\\}"
                )
            ) { value }
        }
        return text
    }

    // ------------------------------------------------------------- stats
    data class DayCount(val opens: Int = 0, val switches: Int = 0)

    data class StatsInsights(
        val last7: Int,
        val prev7: Int,
        val deltaPct: Int,
        val totalOpens: Int,
        val totalSwitches: Int,
        val activeDays: Int,
        val bestDayKey: String?,
        val bestDayOpens: Int,
        val avgPerActiveDay: Double,
        val switchRate: Int
    )

    private val dayKeyRe = Regex("^\\d{4}-\\d{2}-\\d{2}$")

    fun isDayKey(key: String): Boolean = dayKeyRe.matches(key)

    /**
     * [last14Keys] are the 14 local date keys ending today, oldest
     * first. Counts are sanitised (never negative); junk keys ignored.
     */
    fun statsInsights(
        perDay: Map<String, DayCount>,
        last14Keys: List<String>
    ): StatsInsights {
        fun opens(key: String): Int =
            maxOf(0, perDay[key]?.opens ?: 0)
        val last7 = last14Keys.takeLast(7).sumOf { opens(it) }
        val prev7 = last14Keys.dropLast(7).sumOf { opens(it) }
        var totalOpens = 0
        var totalSwitches = 0
        var activeDays = 0
        var bestKey: String? = null
        var bestOpens = 0
        for ((key, day) in perDay) {
            if (!isDayKey(key)) continue
            val o = maxOf(0, day.opens)
            totalOpens += o
            totalSwitches += maxOf(0, day.switches)
            if (o > 0) activeDays++
            if (o > bestOpens) {
                bestOpens = o
                bestKey = key
            }
        }
        return StatsInsights(
            last7 = last7,
            prev7 = prev7,
            deltaPct = when {
                prev7 > 0 -> ((last7 - prev7) * 100.0 / prev7).roundToInt()
                last7 > 0 -> 100
                else -> 0
            },
            totalOpens = totalOpens,
            totalSwitches = totalSwitches,
            activeDays = activeDays,
            bestDayKey = bestKey,
            bestDayOpens = bestOpens,
            avgPerActiveDay = if (activeDays > 0) {
                (totalOpens * 10.0 / activeDays).roundToInt() / 10.0
            } else {
                0.0
            },
            switchRate = if (totalOpens > 0) {
                (totalSwitches * 100.0 / totalOpens).roundToInt()
            } else {
                0
            }
        )
    }

    /** Counts-only CSV: date,opens,switches — nothing else, ever. */
    fun statsCsv(perDay: Map<String, DayCount>): String {
        val rows = mutableListOf("date,opens,switches")
        for (key in perDay.keys.filter { isDayKey(it) }.sorted()) {
            val day = perDay[key] ?: DayCount()
            rows.add(
                "$key,${maxOf(0, day.opens)},${maxOf(0, day.switches)}"
            )
        }
        return rows.joinToString("\n") + "\n"
    }

    // --------------------------------------------------------- checklist
    val checklistSteps =
        listOf("profile", "open", "vault", "prompt", "search", "backup")

    data class ChecklistProgress(
        val done: Int,
        val total: Int,
        val pct: Int,
        val next: String?,
        val complete: Boolean
    )

    fun onboardingProgress(flags: Map<String, Boolean>): ChecklistProgress {
        val done = checklistSteps.count { flags[it] == true }
        return ChecklistProgress(
            done = done,
            total = checklistSteps.size,
            pct = (done * 100.0 / checklistSteps.size).roundToInt(),
            next = checklistSteps.firstOrNull { flags[it] != true },
            complete = done == checklistSteps.size
        )
    }

    fun wordCount(text: String?): Int {
        val trimmed = text.orEmpty().trim()
        return if (trimmed.isEmpty()) 0
        else trimmed.split(Regex("\\s+")).size
    }

    // ------------------------------------------- WebView media permission
    // PermissionRequest resource names (kept as literals so this file
    // stays Android-free and the allowlist is explicit).
    const val RESOURCE_AUDIO_CAPTURE =
        "android.webkit.resource.AUDIO_CAPTURE"
    const val RESOURCE_VIDEO_CAPTURE =
        "android.webkit.resource.VIDEO_CAPTURE"

    /**
     * Mic/camera only, and only for an allowlisted official origin —
     * the same rule as the desktop build. Geolocation, notifications,
     * MIDI, protected media etc. are never granted here.
     */
    fun allowedWebResources(
        requested: List<String>,
        originAllowed: Boolean
    ): List<String> {
        if (!originAllowed) return emptyList()
        return requested.filter {
            it == RESOURCE_AUDIO_CAPTURE || it == RESOURCE_VIDEO_CAPTURE
        }.distinct()
    }

    /**
     * Sanitise a page's file-chooser accept types into MIME types for
     * the system picker. The page only hints; the user still picks the
     * file explicitly. Anything unusable falls back to all files.
     */
    fun chooserMimeTypes(acceptTypes: Array<String>?): List<String> {
        val mimeRe = Regex("^[a-z0-9][a-z0-9!#$&^_.+-]*/" +
            "(?:[a-z0-9][a-z0-9!#$&^_.+-]*|\\*)$")
        val clean = acceptTypes.orEmpty()
            .flatMap { it.split(',') }
            .map { it.trim().lowercase(Locale.ROOT) }
            .filter { mimeRe.matches(it) }
            .distinct()
            .take(16)
        return clean.ifEmpty { listOf("*/*") }
    }
}
