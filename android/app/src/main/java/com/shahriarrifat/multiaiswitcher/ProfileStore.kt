package com.shahriarrifat.multiaiswitcher

import android.content.Context
import android.content.Intent
import org.json.JSONArray
import org.json.JSONObject

/**
 * Shared profile metadata for the home screen and the left hamburger
 * switcher shown inside every profile.
 *
 * SECURITY: only profile names, chosen service, slot, colour, group,
 * tags, display order, last-opened time, an optional per-profile note,
 * favorite/pinned flags, and local usage days/streaks are stored. The optional
 * Context Vault note/brief is user-pasted text the user explicitly
 * saves. No account passwords, tokens, cookies or session data are
 * read or stored here, and backup export never includes the app PIN
 * hash. Login happens only on the official site in each profile.
 *
 * Backward compatibility: profiles saved by older versions only have
 * name/service/slot. New fields are read with opt* defaults, so an old
 * install upgrades in place with no migration step.
 */
object ProfileStore {
    data class Profile(
        val name: String,
        val service: String,
        val slot: Int,
        val colorIndex: Int = slot,
        val lastOpenedAt: Long = 0L,
        val sortOrder: Int = slot,
        val group: String = "",
        val tags: String = "",
        val createdAt: Long = 0L,
        val openCount: Int = 0,
        /** When the current login session was first opened (0 = none/cleared). */
        val sessionStartedAt: Long = 0L,
        /** User-written reminder for this profile. Never a password. */
        val note: String = "",
        val favorite: Boolean = false,
        /** Pinned to the top of lists (after favorites, as on desktop). */
        val pinned: Boolean = false,
        /** Local epoch day this profile was last opened (0 = never). */
        val lastOpenEpochDay: Long = 0L,
        val currentStreak: Int = 0,
        val bestStreak: Int = 0
    ) {
        /** Avatar initial: first letter/digit of the name, else "?". */
        fun initial(): String =
            name.firstOrNull { it.isLetterOrDigit() }?.uppercase() ?: "?"

        fun tagList(): List<String> = parseTags(tags)

        fun groupLabel(): String = group.trim().ifEmpty { "Ungrouped" }
    }

    data class ImportResult(
        val profiles: Int,
        val skipped: Int,
        val hasVault: Boolean,
        val prompts: Int = 0,
        val briefs: Int = 0
    )

    val services = linkedMapOf(
        "Muse" to "https://muse.ai",
        "ChatGPT" to "https://chatgpt.com",
        "Claude" to "https://claude.ai",
        "Gemini" to "https://gemini.google.com"
    )

    /**
     * Official hosts a profile may navigate to in-app: the service host
     * (and its subdomains) plus the identity-provider hosts its official
     * login redirects to. Mirrors the Electron SERVICES allowlist —
     * keep the two in sync (tests/security-audit.test.js checks parity).
     */
    // Parent domains, not just www/accounts hosts: mobile login
    // redirects land on e.g. m.facebook.com, facebook.com,
    // auth.openai.com and (personal Microsoft accounts) login.live.com.
    // A "www.facebook.com" entry would NOT match those (matching is
    // host == entry or host ends with ".entry"), so the official
    // parent domain is listed and its subdomains inherit.
    val officialHosts = mapOf(
        "Muse" to listOf(
            "muse.ai", "meta.com", "facebook.com",
            "instagram.com", "accounts.google.com"
        ),
        "ChatGPT" to listOf(
            "chatgpt.com", "openai.com",
            "accounts.google.com", "login.microsoftonline.com",
            "login.live.com", "appleid.apple.com"
        ),
        "Claude" to listOf(
            "claude.ai", "accounts.google.com", "appleid.apple.com"
        ),
        "Gemini" to listOf(
            "gemini.google.com", "accounts.google.com",
            "myaccount.google.com"
        )
    )

    /**
     * True only for an https URL on an official host for [service], with
     * no embedded credentials and no non-standard port. Anything else
     * must not load inside the isolated profile (where a look-alike
     * login page could harvest the password the user types).
     */
    fun isAllowedProfileUrl(service: String, url: String?): Boolean {
        if (url.isNullOrEmpty()) return false
        val uri = try {
            android.net.Uri.parse(url)
        } catch (e: Exception) {
            return false
        }
        if (!uri.scheme.equals("https", ignoreCase = true)) return false
        if (!uri.userInfo.isNullOrEmpty()) return false
        if (uri.port != -1 && uri.port != 443) return false
        val host = uri.host?.lowercase() ?: return false
        val hosts = officialHosts[service] ?: return false
        return hosts.any { host == it || host.endsWith(".$it") }
    }

    const val MAX_PROFILES = 8
    private const val MAX_NAME = 60
    private const val MAX_GROUP = 30
    private const val MAX_TAGS = 80
    private const val MAX_VAULT = 20_000
    const val MAX_NOTE = 1_000

    fun prefs(context: Context) =
        context.getSharedPreferences("profiles", Context.MODE_PRIVATE)

    /** Normalise "work, #Study, work" -> [work, Study] (order kept). */
    fun parseTags(raw: String): List<String> =
        raw.split(',')
            .map { it.trim().removePrefix("#").trim().take(24) }
            .filter { it.isNotEmpty() }
            .distinctBy { it.lowercase() }
            .take(8)

    fun normalizeTags(raw: String): String =
        parseTags(raw).joinToString(", ").take(MAX_TAGS)

    /** Profiles in the user's saved (reorderable) order. */
    fun loadProfiles(context: Context): List<Profile> {
        val raw = prefs(context).getString("list", null)
        if (raw != null) {
            try {
                val parsed = parseProfiles(JSONArray(raw))
                    .filter { it.service in services && it.slot in 0 until MAX_PROFILES }
                    .distinctBy { it.slot }
                if (parsed.isNotEmpty()) return parsed
                // Every stored profile was invalid: try the snapshot below
                // instead of presenting an empty/broken list.
            } catch (e: Exception) {
                // Corrupt preferences copy: fall through to the
                // crash-safe snapshot instead of losing every profile.
            }
        }
        val restored = restoreFromSnapshot(context)
        if (restored != null) return restored
        if (raw != null) return emptyList()
        return listOf(
            Profile("Muse — Main", "Muse", 0, colorIndex = 0, sortOrder = 0),
            Profile("Muse — Second", "Muse", 1, colorIndex = 1, sortOrder = 1),
            Profile("ChatGPT — Main", "ChatGPT", 2, colorIndex = 2, sortOrder = 2),
            Profile("Claude — Main", "Claude", 3, colorIndex = 3, sortOrder = 3)
        )
    }

    private fun parseProfiles(arr: JSONArray): List<Profile> =
        List(arr.length()) { i ->
            val o = arr.getJSONObject(i)
            val slot = o.optInt("slot", i)
            Profile(
                name = o.optString("name", "Profile ${slot + 1}")
                    .trim().take(MAX_NAME).ifEmpty { "Profile ${slot + 1}" },
                service = o.optString("service", services.keys.first()),
                slot = slot,
                colorIndex = o.optInt("colorIndex", slot),
                lastOpenedAt = o.optLong("lastOpenedAt", 0L),
                sortOrder = o.optInt("sortOrder", i),
                group = o.optString("group", "").trim().take(MAX_GROUP),
                tags = normalizeTags(o.optString("tags", "")),
                createdAt = o.optLong("createdAt", 0L),
                openCount = o.optInt("openCount", 0).coerceAtLeast(0),
                sessionStartedAt = o.optLong("sessionStartedAt", 0L),
                note = o.optString("note", "").take(MAX_NOTE),
                favorite = o.optBoolean("favorite", false),
                pinned = o.optBoolean("pinned", false),
                lastOpenEpochDay = o.optLong("lastOpenEpochDay", 0L)
                    .coerceAtLeast(0L),
                currentStreak = o.optInt("currentStreak", 0).coerceAtLeast(0),
                bestStreak = o.optInt("bestStreak", 0).coerceAtLeast(0)
            )
        }.sortedWith(compareBy({ it.sortOrder }, { it.slot }))

    /**
     * Restore profiles from the crash-safe snapshot file when the
     * preferences copy is missing/corrupt, and heal preferences.
     * The snapshot holds metadata only — sessions are never restored.
     */
    private fun restoreFromSnapshot(context: Context): List<Profile>? {
        val text = CrashSafeStore.readSnapshot(context) ?: return null
        return try {
            val arr = JSONObject(text).optJSONArray("profiles") ?: return null
            val profiles = parseProfiles(arr)
                .filter { it.service in services && it.slot in 0 until MAX_PROFILES }
                .distinctBy { it.slot }
            if (profiles.isEmpty()) return null
            // Heal the primary store directly (no snapshot rewrite here,
            // to avoid recursion through exportJson -> loadProfiles).
            val healed = JSONArray()
            profiles.forEachIndexed { index, profile ->
                healed.put(profileToJson(profile, index))
            }
            prefs(context).edit().putString("list", healed.toString()).commit()
            profiles
        } catch (e: Exception) {
            null
        }
    }

    private fun profileToJson(p: Profile, index: Int): JSONObject =
        JSONObject()
            .put("name", p.name.trim().take(MAX_NAME))
            .put("service", p.service)
            .put("slot", p.slot)
            .put("colorIndex", p.colorIndex)
            .put("lastOpenedAt", p.lastOpenedAt)
            .put("group", p.group.trim().take(MAX_GROUP))
            .put("tags", normalizeTags(p.tags))
            .put("createdAt", p.createdAt)
            .put("openCount", p.openCount)
            .put("sessionStartedAt", p.sessionStartedAt)
            .put("note", p.note.take(MAX_NOTE))
            .put("favorite", p.favorite)
            .put("pinned", p.pinned)
            .put("lastOpenEpochDay", p.lastOpenEpochDay)
            .put("currentStreak", p.currentStreak)
            .put("bestStreak", p.bestStreak)
            // Stored position IS the display order after a reorder.
            .put("sortOrder", index)

    fun saveProfiles(context: Context, list: List<Profile>) {
        val arr = JSONArray()
        list.forEachIndexed { index, p -> arr.put(profileToJson(p, index)) }
        // commit() so a profile process can read the latest list.
        prefs(context).edit().putString("list", arr.toString()).commit()
        CrashSafeStore.writeSnapshot(context)
    }

    /**
     * Profiles in display order: recent-first when that setting is on
     * (never-opened profiles keep their saved order at the end),
     * otherwise the user's saved/reordered order.
     */
    fun displayProfiles(context: Context): List<Profile> {
        val list = loadProfiles(context)
        val ordered = if (recentFirst(context)) {
            list.sortedWith(
                compareByDescending<Profile> { it.lastOpenedAt }
                    .thenBy { it.sortOrder }
                    .thenBy { it.slot }
            )
        } else {
            list
        }
        // Favorites first, then pinned (stable within each group) —
        // the same display order as the desktop/web builds.
        return ordered.sortedWith(
            compareByDescending<Profile> { it.favorite }
                .thenByDescending { it.pinned }
        )
    }

    /** Favorite profiles in display order, for quick-switch surfaces. */
    fun favoriteProfiles(context: Context): List<Profile> =
        displayProfiles(context).filter { it.favorite }

    /** Pinned (non-favorite) profiles, for quick-switch surfaces. */
    fun pinnedProfiles(context: Context): List<Profile> =
        displayProfiles(context).filter { it.pinned && !it.favorite }

    /** Most recently opened profiles, for quick-switch in the drawer. */
    fun recentProfiles(context: Context, limit: Int = 3): List<Profile> =
        loadProfiles(context)
            .filter { it.lastOpenedAt > 0L }
            .sortedByDescending { it.lastOpenedAt }
            .take(limit.coerceIn(0, MAX_PROFILES))

    fun allGroups(list: List<Profile>): List<String> =
        list.map { it.group.trim() }.filter { it.isNotEmpty() }
            .distinctBy { it.lowercase() }
            .sortedBy { it.lowercase() }

    fun allTags(list: List<Profile>): List<String> =
        list.flatMap { it.tagList() }
            .distinctBy { it.lowercase() }
            .sortedBy { it.lowercase() }

    /**
     * Profile filter. [filter] is null/"All", "favorites", "pinned",
     * "group:<name>" or "tag:<name>" (case-insensitive).
     */
    fun filterProfiles(list: List<Profile>, filter: String?): List<Profile> {
        val f = filter?.trim().orEmpty()
        return when {
            f.isEmpty() || f.equals("All", ignoreCase = true) -> list
            f.equals("favorites", ignoreCase = true) ->
                list.filter { it.favorite }
            f.equals("pinned", ignoreCase = true) ->
                list.filter { it.pinned }
            f.startsWith("group:", ignoreCase = true) -> {
                val wanted = f.substringAfter(':').trim()
                list.filter { it.group.trim().equals(wanted, ignoreCase = true) }
            }
            f.startsWith("tag:", ignoreCase = true) -> {
                val wanted = f.substringAfter(':').trim()
                list.filter { p ->
                    p.tagList().any { it.equals(wanted, ignoreCase = true) }
                }
            }
            else -> list
        }
    }

    /**
     * Ranked multi-word search (Wave3): every word must match, name
     * hits outrank tags/group, which outrank service/note; accent-
     * insensitive and Bangla-safe. Empty query keeps display order.
     */
    fun searchProfiles(list: List<Profile>, query: String): List<Profile> {
        if (query.isBlank()) return list
        return list.map { profile ->
            val body = buildString {
                append(profile.service).append(' ').append(profile.note)
                if (profile.favorite) append(" favorite ★")
                if (profile.pinned) append(" pinned 📌")
            }
            profile to Wave3.searchScore(
                profile.name,
                profile.tagList() + listOf(profile.group),
                body,
                query
            )
        }.filter { it.second >= 0 }
            .sortedByDescending { it.second }
            .map { it.first }
    }

    /** Local calendar day as an epoch day (java.time, minSdk 28). */
    fun todayEpochDay(): Long = java.time.LocalDate.now().toEpochDay()

    /**
     * Stamp lastOpenedAt = now, count the open, update this profile's
     * day streak and the app-wide usage days, and mark active.
     * Streaks are local metadata only — which days the app was used,
     * never what was done inside a profile.
     */
    fun touchProfile(context: Context, slot: Int) {
        val now = System.currentTimeMillis()
        val today = todayEpochDay()
        val updated = loadProfiles(context).map {
            if (it.slot == slot) {
                val streak = when {
                    it.lastOpenEpochDay == today ->
                        it.currentStreak.coerceAtLeast(1)
                    it.lastOpenEpochDay == today - 1L ->
                        it.currentStreak + 1
                    else -> 1
                }
                it.copy(
                    lastOpenedAt = now,
                    openCount = it.openCount + 1,
                    createdAt = if (it.createdAt > 0L) it.createdAt else now,
                    sessionStartedAt =
                        if (it.sessionStartedAt > 0L) it.sessionStartedAt else now,
                    lastOpenEpochDay = today,
                    currentStreak = streak,
                    bestStreak = maxOf(it.bestStreak, streak)
                )
            } else it
        }
        // Usage day first, so the crash-safe snapshot saveProfiles
        // writes already contains today's streak. A switch is opening
        // a different profile than the currently active one (web rule).
        val previousActive = activeSlot(context)
        recordUsageDay(context, today)
        recordPerDayOpen(
            context,
            wasSwitch = previousActive >= 0 && previousActive != slot
        )
        saveProfiles(context, updated)
        setActiveSlot(context, slot)
    }

    // ---- local usage days / streaks (metadata only) ----
    /** Epoch days the app opened a profile, oldest first. */
    fun usageDays(context: Context): List<Long> =
        prefs(context).getString("usageDays", "").orEmpty()
            .split(',')
            .mapNotNull { it.trim().toLongOrNull() }
            .filter { it > 0L }
            .distinct()
            .sorted()

    private fun recordUsageDay(context: Context, today: Long) {
        // Keep roughly two years; streaks only need recent continuity.
        val days = (usageDays(context) + today).distinct().sorted()
            .takeLast(732)
        prefs(context).edit()
            .putString("usageDays", days.joinToString(","))
            .commit()
    }

    // ---- Wave3: per-day open/switch counts (metadata only) ----
    /** Local date key yyyy-MM-dd for today (stats/CSV day buckets). */
    fun todayKey(): String = java.time.LocalDate.now().toString()

    /** The 14 local date keys ending today, oldest first. */
    fun last14DayKeys(): List<String> {
        val today = java.time.LocalDate.now()
        return (13 downTo 0).map { today.minusDays(it.toLong()).toString() }
    }

    /**
     * Opens/switches per local day, pruned to ~366 days. Counts only —
     * never which profile, service or page. Days before this tracking
     * existed are simply absent (never back-filled with guesses).
     */
    fun perDayStats(context: Context): Map<String, Wave3.DayCount> {
        val raw = prefs(context).getString("perDayStats", null)
            ?: return emptyMap()
        val obj = try {
            JSONObject(raw)
        } catch (e: Exception) {
            return emptyMap()
        }
        val out = mutableMapOf<String, Wave3.DayCount>()
        obj.keys().forEach { key ->
            if (Wave3.isDayKey(key)) {
                val day = obj.optJSONObject(key)
                out[key] = Wave3.DayCount(
                    opens = (day?.optInt("opens", 0) ?: 0)
                        .coerceIn(0, 1_000_000),
                    switches = (day?.optInt("switches", 0) ?: 0)
                        .coerceIn(0, 1_000_000)
                )
            }
        }
        return out
    }

    private fun writePerDayStats(
        context: Context,
        perDay: Map<String, Wave3.DayCount>
    ) {
        val cutoff = java.time.LocalDate.now().minusDays(366).toString()
        val obj = JSONObject()
        perDay.entries
            .filter {
                Wave3.isDayKey(it.key) && it.key >= cutoff &&
                    it.key <= todayKey()
            }
            .sortedBy { it.key }
            .takeLast(367)
            .forEach { (key, day) ->
                obj.put(
                    key,
                    JSONObject()
                        .put("opens", day.opens.coerceIn(0, 1_000_000))
                        .put("switches", day.switches.coerceIn(0, 1_000_000))
                )
            }
        prefs(context).edit().putString("perDayStats", obj.toString())
            .commit()
    }

    private fun recordPerDayOpen(context: Context, wasSwitch: Boolean) {
        val perDay = perDayStats(context).toMutableMap()
        val key = todayKey()
        val day = perDay[key] ?: Wave3.DayCount()
        perDay[key] = Wave3.DayCount(
            opens = day.opens + 1,
            switches = day.switches + if (wasSwitch) 1 else 0
        )
        writePerDayStats(context, perDay)
    }

    // ---- Wave3: recent searches (local only, never in backups) ----
    fun recentSearches(context: Context): List<String> {
        val raw = prefs(context).getString("recentSearches", null)
            ?: return emptyList()
        val arr = try {
            JSONArray(raw)
        } catch (e: Exception) {
            return emptyList()
        }
        val list = List(arr.length()) { arr.optString(it, "") }
        // Re-run the guard on load: a tampered/old value can never
        // resurrect a secret-looking query.
        return Wave3.recentSearchesAdd(
            list.filter { !Wave3.looksSecret(it) }, ""
        )
    }

    /** Remember a search that led somewhere; secrets never stored. */
    fun rememberRecentSearch(context: Context, query: String) {
        val next = Wave3.recentSearchesAdd(recentSearches(context), query)
        val arr = JSONArray()
        next.forEach { arr.put(it) }
        prefs(context).edit().putString("recentSearches", arr.toString())
            .commit()
        checklistFlag(context, "search")
    }

    fun clearRecentSearches(context: Context) {
        prefs(context).edit().remove("recentSearches").commit()
    }

    // ---- Wave3: getting-started checklist (resumable, local only) ----
    fun checklistFlag(context: Context, key: String) {
        if (key !in Wave3.checklistSteps) return
        val flags = storedChecklistFlags(context).toMutableSet()
        if (flags.add(key)) {
            prefs(context).edit()
                .putString("checklistFlags", flags.joinToString(","))
                .commit()
        }
    }

    private fun storedChecklistFlags(context: Context): Set<String> =
        prefs(context).getString("checklistFlags", "").orEmpty()
            .split(',')
            .map { it.trim() }
            .filter { it in Wave3.checklistSteps }
            .toSet()

    /**
     * Step state: stored flags plus auto-detection from local data
     * (opened a profile, saved vault, copied a prompt), like the web.
     */
    fun checklistFlags(context: Context): Map<String, Boolean> {
        val stored = storedChecklistFlags(context)
        val profiles = loadProfiles(context)
        return mapOf(
            "profile" to ("profile" in stored),
            "open" to profiles.any {
                it.lastOpenedAt > 0L || it.openCount > 0
            },
            "vault" to (vaultNote(context).isNotBlank() ||
                vaultBrief(context).isNotBlank() ||
                savedBriefs(context).isNotEmpty()),
            "prompt" to ("prompt" in stored ||
                PromptStore.load(context).any { it.useCount > 0 }),
            "search" to ("search" in stored),
            "backup" to ("backup" in stored)
        )
    }

    fun checklistDismissed(context: Context): Boolean =
        prefs(context).getBoolean("checklistDismissed", false)

    fun setChecklistDismissed(context: Context, dismissed: Boolean) {
        prefs(context).edit()
            .putBoolean("checklistDismissed", dismissed).commit()
    }

    /**
     * Current app-wide streak in days. Opening a profile yesterday
     * still counts today (the streak breaks only after a full missed
     * day), matching how streaks are usually shown.
     */
    fun currentStreak(
        context: Context,
        today: Long = todayEpochDay()
    ): Int {
        val days = usageDays(context).toSet()
        var cursor = when {
            today in days -> today
            today - 1L in days -> today - 1L
            else -> return 0
        }
        var streak = 0
        while (cursor in days) {
            streak++
            cursor--
        }
        return streak
    }

    /** Longest app-wide streak ever recorded, in days. */
    fun bestStreak(context: Context): Int {
        var best = 0
        var run = 0
        var previous = Long.MIN_VALUE
        for (day in usageDays(context)) {
            run = if (day == previous + 1L) run + 1 else 1
            if (run > best) best = run
            previous = day
        }
        return best
    }

    /** Distinct active days within the last [windowDays] days. */
    fun activeDays(
        context: Context,
        windowDays: Int,
        today: Long = todayEpochDay()
    ): Int = usageDays(context).count {
        it > today - windowDays.coerceAtLeast(1) && it <= today
    }

    /** A profile's streak as shown now (0 once a full day is missed). */
    fun liveStreak(
        profile: Profile,
        today: Long = todayEpochDay()
    ): Int = if (profile.lastOpenEpochDay >= today - 1L) {
        profile.currentStreak
    } else {
        0
    }

    fun setFavorite(context: Context, slot: Int, favorite: Boolean) {
        saveProfiles(
            context,
            loadProfiles(context).map {
                if (it.slot == slot) it.copy(favorite = favorite) else it
            }
        )
    }

    fun setPinned(context: Context, slot: Int, pinned: Boolean) {
        saveProfiles(
            context,
            loadProfiles(context).map {
                if (it.slot == slot) it.copy(pinned = pinned) else it
            }
        )
    }

    fun saveNote(context: Context, slot: Int, note: String) {
        saveProfiles(
            context,
            loadProfiles(context).map {
                if (it.slot == slot) {
                    it.copy(note = note.trim().take(MAX_NOTE))
                } else it
            }
        )
    }

    /** Forget the session start (after clear-data / logout). */
    fun resetSession(context: Context, slot: Int) {
        saveProfiles(
            context,
            loadProfiles(context).map {
                if (it.slot == slot) it.copy(sessionStartedAt = 0L) else it
            }
        )
    }

    // ---- profile health / session-age reminders (local metadata) ----
    /** 0 = healthy, 1 = aging, 2 = needs attention. */
    fun healthLevel(profile: Profile, now: Long = System.currentTimeMillis()): Int {
        if (profile.lastOpenedAt <= 0L) return 1
        val daysSinceOpen = (now - profile.lastOpenedAt) / 86_400_000L
        val sessionDays = if (profile.sessionStartedAt > 0L) {
            (now - profile.sessionStartedAt) / 86_400_000L
        } else {
            0L
        }
        return when {
            daysSinceOpen >= 30L || sessionDays >= 90L -> 2
            daysSinceOpen >= 14L || sessionDays >= 45L -> 1
            else -> 0
        }
    }

    fun healthLabel(profile: Profile, now: Long = System.currentTimeMillis()): String {
        if (profile.lastOpenedAt <= 0L) return "Never opened yet"
        val daysSinceOpen = (now - profile.lastOpenedAt) / 86_400_000L
        val sessionDays = if (profile.sessionStartedAt > 0L) {
            (now - profile.sessionStartedAt) / 86_400_000L
        } else {
            -1L
        }
        return when {
            daysSinceOpen >= 30L ->
                "Needs attention · not opened in ${daysSinceOpen}d — " +
                    "open it to check the login still works"
            sessionDays >= 90L ->
                "Needs attention · session is ${sessionDays}d old — " +
                    "consider clearing data and logging in fresh"
            sessionDays >= 45L -> "Aging · session ${sessionDays}d old"
            daysSinceOpen >= 14L -> "Aging · not opened in ${daysSinceOpen}d"
            sessionDays >= 0L -> "Healthy · session ${sessionDays}d old"
            else -> "Healthy"
        }
    }

    fun sessionAgeLabel(profile: Profile, now: Long = System.currentTimeMillis()): String {
        if (profile.sessionStartedAt <= 0L) return "No session started yet"
        val days = (now - profile.sessionStartedAt) / 86_400_000L
        return when {
            days <= 0L -> "Session started today"
            days == 1L -> "Session 1 day old"
            else -> "Session $days days old"
        }
    }

    /** Profiles whose health reminder should be shown on home. */
    fun attentionProfiles(list: List<Profile>): List<Profile> =
        list.filter { healthLevel(it) >= 2 }

    fun updateProfile(context: Context, updated: Profile) {
        saveProfiles(
            context,
            loadProfiles(context).map { if (it.slot == updated.slot) updated else it }
        )
    }

    fun deleteProfile(context: Context, slot: Int) {
        saveProfiles(context, loadProfiles(context).filter { it.slot != slot })
        if (activeSlot(context) == slot) setActiveSlot(context, -1)
    }

    /** Move a profile one step up (-1) or down (+1) in saved order. */
    fun moveProfile(context: Context, slot: Int, delta: Int): Boolean {
        val list = loadProfiles(context).toMutableList()
        val from = list.indexOfFirst { it.slot == slot }
        val to = from + delta
        if (from < 0 || to < 0 || to >= list.size) return false
        val moved = list.removeAt(from)
        list.add(to, moved)
        saveProfiles(context, list)
        return true
    }

    fun lastOpenedLabel(profile: Profile, now: Long = System.currentTimeMillis()): String {
        val opened = profile.lastOpenedAt
        if (opened <= 0L) return "Never opened"
        val minutes = (now - opened) / 60_000L
        return when {
            minutes < 1L -> "Opened just now"
            minutes < 60L -> "Opened ${minutes}m ago"
            minutes < 60L * 24L -> "Opened ${minutes / 60L}h ago"
            minutes < 60L * 24L * 30L -> "Opened ${minutes / (60L * 24L)}d ago"
            else -> "Opened a while ago"
        }
    }

    // ---- Context Vault (explicitly saved, local only) ----
    /** One previous saved vault (note + brief), newest history first. */
    data class VaultVersion(
        val at: Long,
        val note: String,
        val brief: String
    )

    const val MAX_VAULT_VERSIONS = 20 // matching web/desktop history

    fun vaultNote(context: Context): String =
        prefs(context).getString("vaultNote", "").orEmpty()

    fun vaultBrief(context: Context): String =
        prefs(context).getString("vaultBrief", "").orEmpty()

    /** Previous saved vaults, newest first (last 20 kept, local only). */
    fun vaultHistory(context: Context): List<VaultVersion> {
        val raw = prefs(context).getString("vaultHistory", null)
            ?: return emptyList()
        val arr = try {
            JSONArray(raw)
        } catch (e: Exception) {
            return emptyList()
        }
        return List(arr.length()) { i ->
            val o = arr.optJSONObject(i)
            VaultVersion(
                at = o?.optLong("at", 0L) ?: 0L,
                note = o?.optString("note", "").orEmpty().take(MAX_VAULT),
                brief = o?.optString("brief", "").orEmpty().take(MAX_VAULT)
            )
        }.filter { it.note.isNotBlank() || it.brief.isNotBlank() }
            .take(MAX_VAULT_VERSIONS)
    }

    private fun vaultHistoryJson(history: List<VaultVersion>): JSONArray {
        val arr = JSONArray()
        history.take(MAX_VAULT_VERSIONS).forEach { v ->
            arr.put(
                JSONObject()
                    .put("at", v.at)
                    .put("note", v.note.take(MAX_VAULT))
                    .put("brief", v.brief.take(MAX_VAULT))
            )
        }
        return arr
    }

    private fun writeVault(
        context: Context,
        note: String,
        brief: String,
        history: List<VaultVersion>
    ) {
        prefs(context).edit()
            .putString("vaultNote", note.take(MAX_VAULT))
            .putString("vaultBrief", brief.take(MAX_VAULT))
            .putString("vaultHistory", vaultHistoryJson(history).toString())
            .commit()
        CrashSafeStore.writeSnapshot(context)
    }

    /**
     * Save the vault. When the previous saved vault differs, it is kept
     * in history first (last 20), so an overwrite never loses it.
     * Backup import passes [recordHistory] = false and supplies the
     * imported history instead.
     */
    fun saveVault(
        context: Context,
        note: String,
        brief: String,
        recordHistory: Boolean = true
    ) {
        val oldNote = vaultNote(context)
        val oldBrief = vaultBrief(context)
        val changed = oldNote != note.take(MAX_VAULT) ||
            oldBrief != brief.take(MAX_VAULT)
        val history = if (recordHistory && changed &&
            (oldNote.isNotBlank() || oldBrief.isNotBlank())
        ) {
            listOf(
                VaultVersion(System.currentTimeMillis(), oldNote, oldBrief)
            ) + vaultHistory(context)
        } else {
            vaultHistory(context)
        }
        writeVault(context, note, brief, history)
    }

    /**
     * Restore a history entry as the current vault. The vault it
     * replaces is kept in history, so restore is itself undoable.
     */
    fun restoreVaultVersion(context: Context, index: Int): Boolean {
        val history = vaultHistory(context)
        val version = history.getOrNull(index) ?: return false
        val currentNote = vaultNote(context)
        val currentBrief = vaultBrief(context)
        val rest = history.filterIndexed { i, _ -> i != index }
        val nextHistory = if (currentNote.isNotBlank() ||
            currentBrief.isNotBlank()
        ) {
            listOf(
                VaultVersion(
                    System.currentTimeMillis(), currentNote, currentBrief
                )
            ) + rest
        } else {
            rest
        }
        writeVault(context, version.note, version.brief, nextHistory)
        return true
    }

    /**
     * Clear the vault, its history AND saved briefs (privacy: nothing
     * vault-shaped is left behind).
     */
    fun clearVault(context: Context) {
        prefs(context).edit()
            .remove("vaultNote")
            .remove("vaultBrief")
            .remove("vaultHistory")
            .remove("vaultBriefs")
            .commit()
        CrashSafeStore.writeSnapshot(context)
    }

    // ---- Wave3: saved vault briefs (pinned + sortable, local only) ----
    /**
     * One titled saved brief, beside the single working vault above.
     * Pinned briefs stay on top in every sort; duplicate makes a fresh
     * unpinned copy. Included in backup export (user-saved text only).
     */
    data class SavedBrief(
        val id: String,
        val title: String,
        val brief: String,
        val at: Long = 0L,
        val pinned: Boolean = false
    )

    const val MAX_SAVED_BRIEFS = 200 // matching web VAULT_MAX_BRIEFS
    private const val MAX_BRIEF_TITLE = 80

    fun savedBriefs(context: Context): List<SavedBrief> {
        val raw = prefs(context).getString("vaultBriefs", null)
            ?: return emptyList()
        val arr = try {
            JSONArray(raw)
        } catch (e: Exception) {
            return emptyList()
        }
        return List(arr.length()) { i ->
            val o = arr.optJSONObject(i)
            SavedBrief(
                id = o?.optString("id", "").orEmpty()
                    .ifBlank { "brief_$i" },
                title = o?.optString("title", "Brief").orEmpty()
                    .trim().take(MAX_BRIEF_TITLE).ifEmpty { "Brief" },
                brief = o?.optString("brief", "").orEmpty().take(MAX_VAULT),
                at = (o?.optLong("at", 0L) ?: 0L).coerceAtLeast(0L),
                pinned = o?.optBoolean("pinned", false) ?: false
            )
        }.filter { it.brief.isNotBlank() }
            .distinctBy { it.id }
            .take(MAX_SAVED_BRIEFS)
    }

    private fun savedBriefsJson(briefs: List<SavedBrief>): JSONArray {
        val arr = JSONArray()
        briefs.take(MAX_SAVED_BRIEFS).forEach { b ->
            arr.put(
                JSONObject()
                    .put("id", b.id)
                    .put("title", b.title.trim().take(MAX_BRIEF_TITLE))
                    .put("brief", b.brief.take(MAX_VAULT))
                    .put("at", b.at)
                    .put("pinned", b.pinned)
            )
        }
        return arr
    }

    private fun writeSavedBriefs(context: Context, briefs: List<SavedBrief>) {
        prefs(context).edit()
            .putString("vaultBriefs", savedBriefsJson(briefs).toString())
            .commit()
        CrashSafeStore.writeSnapshot(context)
    }

    /** Save a titled brief; returns null when the vault is full. */
    fun addSavedBrief(
        context: Context,
        title: String,
        brief: String
    ): SavedBrief? {
        val list = savedBriefs(context)
        if (list.size >= MAX_SAVED_BRIEFS || brief.isBlank()) return null
        val saved = SavedBrief(
            id = java.util.UUID.randomUUID().toString(),
            title = title.trim().take(MAX_BRIEF_TITLE).ifEmpty { "Brief" },
            brief = brief.take(MAX_VAULT),
            at = System.currentTimeMillis(),
            pinned = false
        )
        writeSavedBriefs(context, listOf(saved) + list)
        checklistFlag(context, "vault")
        return saved
    }

    fun setSavedBriefPinned(context: Context, id: String, pinned: Boolean) {
        writeSavedBriefs(
            context,
            savedBriefs(context).map {
                if (it.id == id) it.copy(pinned = pinned) else it
            }
        )
    }

    fun duplicateSavedBrief(context: Context, id: String): Boolean {
        val list = savedBriefs(context)
        val source = list.firstOrNull { it.id == id } ?: return false
        if (list.size >= MAX_SAVED_BRIEFS) return false
        writeSavedBriefs(
            context,
            listOf(
                source.copy(
                    id = java.util.UUID.randomUUID().toString(),
                    title = (source.title + " (copy)")
                        .take(MAX_BRIEF_TITLE),
                    at = System.currentTimeMillis(),
                    pinned = false
                )
            ) + list
        )
        return true
    }

    fun deleteSavedBrief(context: Context, id: String) {
        writeSavedBriefs(
            context, savedBriefs(context).filter { it.id != id }
        )
    }

    val vaultSortModes = listOf("newest", "oldest", "title", "largest")

    fun vaultSortMode(context: Context): String =
        prefs(context).getString("vaultSort", "newest")
            ?.takeIf { it in vaultSortModes } ?: "newest"

    fun setVaultSortMode(context: Context, mode: String) {
        prefs(context).edit()
            .putString(
                "vaultSort",
                mode.takeIf { it in vaultSortModes } ?: "newest"
            )
            .commit()
    }

    /** Saved briefs in display order: pinned first, then [mode]. */
    fun sortedSavedBriefs(
        briefs: List<SavedBrief>,
        mode: String
    ): List<SavedBrief> = Wave3.vaultSort(
        briefs, mode,
        pinned = { it.pinned },
        at = { it.at },
        title = { it.title },
        size = { it.brief.length }
    )

    /**
     * Vault as Markdown for sharing/saving elsewhere. Contains exactly
     * what the user saved in the vault — the share UI warns first,
     * because the raw note is included as-is.
     */
    fun vaultMarkdown(context: Context): String {
        val date = java.text.SimpleDateFormat(
            "yyyy-MM-dd HH:mm", java.util.Locale.US
        ).format(java.util.Date())
        val note = vaultNote(context).trim()
        val brief = vaultBrief(context).trim()
        return buildString {
            appendLine("# Multi AI Switcher — Context Vault")
            appendLine()
            val historyCount = vaultHistory(context).size
            appendLine("_Exported $date · local vault only · no passwords, " +
                "cookies or logins are stored in this app" +
                (if (historyCount > 0) {
                    " · $historyCount previous version(s) kept on device " +
                        "(latest shown)"
                } else {
                    ""
                }) + "._")
            appendLine()
            appendLine("## Transfer brief")
            appendLine()
            appendLine(brief.ifEmpty { "_(empty)_" })
            appendLine()
            appendLine("## Saved note")
            appendLine()
            appendLine(note.ifEmpty { "_(empty)_" })
            appendLine()
            // Saved briefs too (pinned first), capped so a huge vault
            // cannot blow up the share intent; truncation is stated.
            val briefs = sortedSavedBriefs(
                savedBriefs(context), vaultSortMode(context)
            )
            if (briefs.isNotEmpty()) {
                appendLine("## Saved briefs (${briefs.size})")
                appendLine()
                var budget = 200_000
                var shown = 0
                for (item in briefs) {
                    if (item.brief.length > budget) break
                    budget -= item.brief.length
                    shown++
                    appendLine(
                        "### " + (if (item.pinned) "★ " else "") +
                            item.title.replace("\n", " ")
                    )
                    appendLine()
                    appendLine(item.brief.trim())
                    appendLine()
                }
                if (shown < briefs.size) {
                    appendLine(
                        "_(${briefs.size - shown} more saved brief(s) " +
                            "not included — export a backup for all.)_"
                    )
                    appendLine()
                }
            }
        }
    }

    // ---- backup export / import (metadata + saved vault, no secrets) ----

    /**
     * JSON backup of profile metadata, display settings and the saved
     * vault. Deliberately excludes: app PIN hash, cookies, tokens,
     * WebView/session data — sessions cannot and must not be restored;
     * the user logs in again on each official site after import.
     */
    fun exportJson(context: Context): String {
        val profiles = JSONArray()
        loadProfiles(context).forEachIndexed { index, p ->
            profiles.put(
                JSONObject()
                    .put("name", p.name)
                    .put("service", p.service)
                    .put("slot", p.slot)
                    .put("colorIndex", p.colorIndex)
                    .put("group", p.group)
                    .put("tags", p.tags)
                    .put("sortOrder", index)
                    .put("lastOpenedAt", p.lastOpenedAt)
                    .put("createdAt", p.createdAt)
                    .put("openCount", p.openCount)
                    .put("sessionStartedAt", p.sessionStartedAt)
                    .put("note", p.note.take(MAX_NOTE))
                    .put("favorite", p.favorite)
                    .put("pinned", p.pinned)
                    .put("lastOpenEpochDay", p.lastOpenEpochDay)
                    .put("currentStreak", p.currentStreak)
                    .put("bestStreak", p.bestStreak)
            )
        }
        val usage = JSONArray()
        usageDays(context).forEach { usage.put(it) }
        val perDay = JSONObject()
        perDayStats(context).entries.sortedBy { it.key }
            .forEach { (key, day) ->
                perDay.put(
                    key,
                    JSONObject()
                        .put("opens", day.opens)
                        .put("switches", day.switches)
                )
            }
        return JSONObject()
            .put("app", "Multi AI Switcher")
            .put("backupVersion", 1)
            .put("exportedAt", System.currentTimeMillis())
            .put("profiles", profiles)
            .put(
                "settings", JSONObject()
                    .put("accentIndex", accentIndex(context))
                    .put("recentFirst", recentFirst(context))
                    .put("confirmClear", confirmClear(context))
                    .put("dataSaver", dataSaver(context))
                    .put("fontScaleIndex", fontScaleIndex(context))
                    .put("compactMode", compactMode(context))
                    .put("language", language(context))
            )
            .put("usageDays", usage)
            .put("perDayStats", perDay)
            .put("vaultBriefs", savedBriefsJson(savedBriefs(context)))
            .put("prompts", PromptStore.toJsonArray(PromptStore.load(context)))
            .put(
                "vault", JSONObject()
                    .put("note", vaultNote(context))
                    .put("brief", vaultBrief(context))
                    .put("history", vaultHistoryJson(vaultHistory(context)))
            )
            .toString(2)
    }

    /**
     * Validate (and, when [apply] is true, import) a backup.
     * Unknown fields are ignored — a crafted file cannot inject a PIN,
     * password, token or cookie because those keys are never read.
     * Invalid/unknown-service/overflow profiles are skipped, slots are
     * de-duplicated into free process slots, and nothing is written
     * until the whole file has validated. Throws on a malformed file
     * or when no usable profile is present.
     */
    fun importJson(context: Context, raw: String, apply: Boolean): ImportResult {
        val root = JSONObject(raw)
        val arr = root.optJSONArray("profiles")
            ?: throw IllegalArgumentException("No profiles in this backup file.")
        val usedSlots = mutableSetOf<Int>()
        val imported = mutableListOf<Profile>()
        var skipped = 0
        for (i in 0 until arr.length()) {
            val o = arr.optJSONObject(i)
            if (o == null) { skipped++; continue }
            val name = o.optString("name", "").trim().take(MAX_NAME)
            val service = o.optString("service", "").trim()
            if (name.isEmpty() || service !in services ||
                imported.size >= MAX_PROFILES
            ) {
                skipped++; continue
            }
            var slot = o.optInt("slot", -1)
            if (slot !in 0 until MAX_PROFILES || slot in usedSlots) {
                slot = (0 until MAX_PROFILES).firstOrNull { it !in usedSlots } ?: -1
            }
            if (slot < 0) { skipped++; continue }
            usedSlots.add(slot)
            imported.add(
                Profile(
                    name = name,
                    service = service,
                    slot = slot,
                    colorIndex = o.optInt("colorIndex", slot)
                        .coerceIn(0, MatteTheme.profileColorNames.lastIndex),
                    lastOpenedAt = o.optLong("lastOpenedAt", 0L)
                        .coerceIn(0L, System.currentTimeMillis()),
                    sortOrder = imported.size,
                    group = o.optString("group", "").trim().take(MAX_GROUP),
                    tags = normalizeTags(o.optString("tags", "")),
                    createdAt = o.optLong("createdAt", 0L)
                        .coerceIn(0L, System.currentTimeMillis()),
                    openCount = o.optInt("openCount", 0).coerceIn(0, 1_000_000),
                    sessionStartedAt = o.optLong("sessionStartedAt", 0L)
                        .coerceIn(0L, System.currentTimeMillis()),
                    note = o.optString("note", "").take(MAX_NOTE),
                    favorite = o.optBoolean("favorite", false),
                    pinned = o.optBoolean("pinned", false),
                    lastOpenEpochDay = o.optLong("lastOpenEpochDay", 0L)
                        .coerceIn(0L, todayEpochDay()),
                    currentStreak = o.optInt("currentStreak", 0)
                        .coerceIn(0, 100_000),
                    bestStreak = o.optInt("bestStreak", 0)
                        .coerceIn(0, 100_000)
                )
            )
        }
        if (imported.isEmpty()) {
            throw IllegalArgumentException("No usable profiles in this backup file.")
        }
        val vault = root.optJSONObject("vault")
        val note = vault?.optString("note", "").orEmpty().take(MAX_VAULT)
        val brief = vault?.optString("brief", "").orEmpty().take(MAX_VAULT)
        val historyArr = vault?.optJSONArray("history")
        val importedHistory = if (historyArr == null) {
            emptyList()
        } else {
            List(historyArr.length()) { i ->
                val o = historyArr.optJSONObject(i)
                VaultVersion(
                    at = (o?.optLong("at", 0L) ?: 0L)
                        .coerceIn(0L, System.currentTimeMillis()),
                    note = o?.optString("note", "").orEmpty().take(MAX_VAULT),
                    brief = o?.optString("brief", "").orEmpty().take(MAX_VAULT)
                )
            }.filter { it.note.isNotBlank() || it.brief.isNotBlank() }
                .take(MAX_VAULT_VERSIONS)
        }
        val hasVault = note.isNotBlank() || brief.isNotBlank() ||
            importedHistory.isNotEmpty()
        // Wave3 saved briefs: allowlisted fields, capped, ids deduped.
        // Absent in older backups -> current briefs are left alone.
        val briefsArr = root.optJSONArray("vaultBriefs")
        val importedBriefs = if (briefsArr == null) {
            null
        } else {
            List(briefsArr.length()) { i ->
                val o = briefsArr.optJSONObject(i)
                SavedBrief(
                    id = o?.optString("id", "").orEmpty()
                        .ifBlank { java.util.UUID.randomUUID().toString() },
                    title = o?.optString("title", "Brief").orEmpty()
                        .trim().take(MAX_BRIEF_TITLE).ifEmpty { "Brief" },
                    brief = o?.optString("brief", "").orEmpty()
                        .take(MAX_VAULT),
                    at = (o?.optLong("at", 0L) ?: 0L)
                        .coerceIn(0L, System.currentTimeMillis()),
                    pinned = o?.optBoolean("pinned", false) ?: false
                )
            }.filter { it.brief.isNotBlank() }
                .distinctBy { it.id }
                .take(MAX_SAVED_BRIEFS)
        }
        // Wave3 per-day counts: valid date keys + capped counts only.
        val perDayObj = root.optJSONObject("perDayStats")
        val importedPerDay = if (perDayObj == null) {
            null
        } else {
            val map = mutableMapOf<String, Wave3.DayCount>()
            perDayObj.keys().forEach { key ->
                if (Wave3.isDayKey(key)) {
                    val day = perDayObj.optJSONObject(key)
                    map[key] = Wave3.DayCount(
                        opens = (day?.optInt("opens", 0) ?: 0)
                            .coerceIn(0, 1_000_000),
                        switches = (day?.optInt("switches", 0) ?: 0)
                            .coerceIn(0, 1_000_000)
                    )
                }
            }
            map
        }
        if (apply) {
            saveProfiles(context, imported)
            setActiveSlot(context, -1)
            val settings = root.optJSONObject("settings")
            if (settings != null) {
                setAccentIndex(
                    context,
                    settings.optInt("accentIndex", accentIndex(context))
                        .coerceIn(0, MatteTheme.accentNames.lastIndex)
                )
                setRecentFirst(context, settings.optBoolean("recentFirst", false))
                setConfirmClear(context, settings.optBoolean("confirmClear", true))
                setDataSaver(context, settings.optBoolean("dataSaver", false))
                setFontScaleIndex(
                    context,
                    settings.optInt("fontScaleIndex", 1)
                        .coerceIn(0, fontScaleNames.lastIndex)
                )
                setCompactMode(context, settings.optBoolean("compactMode", false))
                setLanguage(
                    context,
                    settings.optString("language", language(context))
                )
            }
            val usageArr = root.optJSONArray("usageDays")
            if (usageArr != null) {
                val today = todayEpochDay()
                val days = (0 until usageArr.length())
                    .mapNotNull { i ->
                        usageArr.optLong(i, 0L).takeIf { it in 1..today }
                    }
                    .distinct().sorted().takeLast(732)
                prefs(context).edit()
                    .putString("usageDays", days.joinToString(","))
                    .commit()
            }
            if (hasVault) {
                writeVault(context, note, brief, importedHistory)
            }
            if (importedBriefs != null) {
                writeSavedBriefs(context, importedBriefs)
            }
            if (importedPerDay != null) {
                writePerDayStats(context, importedPerDay)
            }
        }
        val promptsArr = root.optJSONArray("prompts")
        val promptCount = when {
            promptsArr == null -> 0
            apply -> PromptStore.importFrom(context, promptsArr)
            else -> (0 until promptsArr.length()).count { i ->
                val o = promptsArr.optJSONObject(i)
                o != null && (o.optString("title", "").isNotBlank() ||
                    o.optString("body", "").isNotBlank())
            }
        }
        return ImportResult(
            imported.size, skipped, hasVault, promptCount,
            briefs = importedBriefs?.size ?: 0
        )
    }

    // ---- settings (all local, no account data) ----
    // commit() so a profile process reads the latest value promptly.
    fun recentFirst(context: Context): Boolean =
        prefs(context).getBoolean("recentFirst", false)

    fun setRecentFirst(context: Context, value: Boolean) {
        prefs(context).edit().putBoolean("recentFirst", value).commit()
    }

    /** Ask before clearing a profile's data. Default: yes. */
    fun confirmClear(context: Context): Boolean =
        prefs(context).getBoolean("confirmClear", true)

    fun setConfirmClear(context: Context, value: Boolean) {
        prefs(context).edit().putBoolean("confirmClear", value).commit()
    }

    fun accentIndex(context: Context): Int =
        prefs(context).getInt("accentIndex", 0)

    fun setAccentIndex(context: Context, value: Int) {
        prefs(context).edit().putInt("accentIndex", value).commit()
    }

    /** Data saver: block image loading in profiles. Default: off. */
    fun dataSaver(context: Context): Boolean =
        prefs(context).getBoolean("dataSaver", false)

    fun setDataSaver(context: Context, value: Boolean) {
        prefs(context).edit().putBoolean("dataSaver", value).commit()
    }

    // ---- display size: font scale + compact rows (accessibility) ----
    val fontScaleNames = listOf("Small", "Default", "Large", "Extra large")
    private val fontScales = listOf(0.9f, 1.0f, 1.15f, 1.3f)

    fun fontScaleIndex(context: Context): Int =
        prefs(context).getInt("fontScaleIndex", 1)
            .coerceIn(0, fontScaleNames.lastIndex)

    fun setFontScaleIndex(context: Context, value: Int) {
        prefs(context).edit()
            .putInt("fontScaleIndex", value.coerceIn(0, fontScaleNames.lastIndex))
            .commit()
        CrashSafeStore.writeSnapshot(context)
    }

    /** Multiplier applied to in-app text sizes (on top of system font). */
    fun fontScale(context: Context): Float = fontScales[fontScaleIndex(context)]

    fun compactMode(context: Context): Boolean =
        prefs(context).getBoolean("compactMode", false)

    fun setCompactMode(context: Context, value: Boolean) {
        prefs(context).edit().putBoolean("compactMode", value).commit()
        CrashSafeStore.writeSnapshot(context)
    }

    /**
     * UI language: "en" (default) or "bn" (Bangla, optional toggle in
     * settings). Core screens use strings.xml / values-bn; long help
     * text stays English either way.
     */
    fun language(context: Context): String =
        if (prefs(context).getString("uiLanguage", "en") == "bn") {
            "bn"
        } else {
            "en"
        }

    fun setLanguage(context: Context, value: String) {
        prefs(context).edit()
            .putString("uiLanguage", if (value == "bn") "bn" else "en")
            .commit()
        CrashSafeStore.writeSnapshot(context)
    }

    fun onboarded(context: Context): Boolean =
        prefs(context).getBoolean("onboarded", false)

    fun setOnboarded(context: Context) {
        prefs(context).edit().putBoolean("onboarded", true).commit()
    }

    fun activeSlot(context: Context): Int =
        prefs(context).getInt("activeSlot", -1)

    fun setActiveSlot(context: Context, slot: Int) {
        // commit() so a profile process can read the latest active marker.
        prefs(context).edit().putInt("activeSlot", slot).commit()
    }

    fun activityClass(slot: Int): Class<out ProfileActivity> = when (slot % 8) {
        0 -> ProfileActivity::class.java
        1 -> ProfileActivity1::class.java
        2 -> ProfileActivity2::class.java
        3 -> ProfileActivity3::class.java
        4 -> ProfileActivity4::class.java
        5 -> ProfileActivity5::class.java
        6 -> ProfileActivity6::class.java
        else -> ProfileActivity7::class.java
    }

    fun openIntent(context: Context, profile: Profile): Intent =
        Intent(context, activityClass(profile.slot)).apply {
            putExtra("profileId", "profile_${profile.slot}")
            putExtra("slot", profile.slot)
            putExtra("url", services[profile.service])
            putExtra("title", profile.name)
            putExtra("service", profile.service)
        }
}
