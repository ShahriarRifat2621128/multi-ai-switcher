package com.shahriarrifat.multiaiswitcher

import android.app.Activity
import android.app.AlertDialog
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.text.Editable
import android.text.InputType
import android.text.TextWatcher
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.view.inputmethod.EditorInfo
import android.widget.*
import androidx.appcompat.app.AppCompatActivity
import androidx.core.view.ViewCompat
import java.security.MessageDigest

/**
 * Multi AI Switcher — safe profile switcher.
 *
 * SECURITY MODEL:
 * - This app has NO account-password fields and stores NO passwords
 *   or tokens. (The optional app PIN below is a local UI lock only,
 *   stored as a SHA-256 hash; it is never an account credential.)
 * - It stores only profile metadata (name, service, colour, group,
 *   tags, order, last-opened time, optional note/favorite/pinned,
 *   usage days/streaks), display settings, and a Context
 *   Vault note/brief the user explicitly saves.
 * - Backup export contains that metadata + saved vault only — never
 *   the PIN hash, cookies or sessions. Import ignores unknown fields.
 * - Login happens only on the official website inside an isolated WebView.
 * - Each profile runs in its own process with its own WebView data
 *   directory, so cookies/sessions never mix between profiles.
 * - The left ☰ hamburger drawer (with Recent quick-switch) switches
 *   profiles from any screen; left-edge swipe opens it too.
 * - App shortcuts/widget/pinned profiles land here first, so the PIN
 *   gate always applies. Prompt library, health reminders, local
 *   stats and font/compact settings are local metadata only, mirrored
 *   to a crash-safe atomic snapshot (CrashSafeStore).
 */
class MainActivity : AppCompatActivity() {

    private lateinit var listLayout: LinearLayout
    private lateinit var rowsLayout: LinearLayout
    private lateinit var drawer: SwitchDrawer
    private var searchQuery: String = ""
    // All | favorites | pinned | group:<name> | tag:<name>
    private var activeFilter: String = "All"
    private var pendingImportJson: String? = null
    private var searchInput: EditText? = null
    // Refreshes the open prompt-library list after a pack import returns.
    private var pendingPromptRebuild: (() -> Unit)? = null

    // Left-edge swipe opens the switcher drawer (☰ stays available).
    private val edgeSwipe by lazy {
        EdgeSwipeDetector(resources.displayMetrics.density) {
            if (::drawer.isInitialized && !drawer.isOpen()) showDrawer()
        }
    }

    override fun attachBaseContext(newBase: Context) {
        super.attachBaseContext(UiLanguage.wrap(newBase))
    }

    override fun dispatchTouchEvent(event: MotionEvent): Boolean {
        if (::drawer.isInitialized && !drawer.isOpen() &&
            edgeSwipe.onTouch(event)
        ) {
            return true
        }
        return super.dispatchTouchEvent(event)
    }

    /** In-app font scale setting applied to a base sp size. */
    private fun fs(base: Float): Float = base * ProfileStore.fontScale(this)

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        if (pinHash() != null && !unlocked) { askPin { buildUi() }; return }
        buildUi()
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        if (::listLayout.isInitialized) {
            render()
            handleDrawerDestination(intent)
        }
    }

    override fun onResume() {
        super.onResume()
        // Refresh last-opened labels / active marker after returning
        // from a profile. renderRows only, so search focus survives.
        if (::rowsLayout.isInitialized) renderRows()
    }

    private fun accent(): Int =
        MatteTheme.accentColor(ProfileStore.accentIndex(this))

    private fun buildUi() {
        val root = FrameLayout(this).apply { setBackgroundColor(MatteTheme.BG) }
        val scroll = ScrollView(this).apply {
            setBackgroundColor(MatteTheme.BG)
            contentDescription = "Multi AI Switcher home"
        }
        listLayout = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setBackgroundColor(MatteTheme.BG)
            setPadding(48, 64, 48, 48)
        }
        scroll.addView(listLayout)
        root.addView(scroll)

        drawer = SwitchDrawer(
            context = this,
            onSwitch = { openProfile(it) },
            onVault = { showContextVault() },
            onSettings = { showSettings() },
            onAddProfile = { addProfileDialog() },
            onPrompts = { showPromptLibrary() },
            onStats = { showStats() }
        )
        root.addView(
            drawer,
            FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT
            )
        )
        setContentView(root)
        render()
        if (!ProfileStore.onboarded(this)) {
            showOnboarding(0)
        } else {
            handleDrawerDestination(intent)
        }
    }

    /**
     * Drawer / app-shortcut / widget destinations. Shortcuts and the
     * widget land here first, so the app PIN (checked in onCreate)
     * still gates every profile open.
     */
    private fun handleDrawerDestination(source: Intent?) {
        when (source?.getStringExtra("openSection")) {
            "vault" -> showContextVault()
            "settings" -> showSettings()
            "prompts" -> showPromptLibrary()
            "stats" -> showStats()
        }
        source?.removeExtra("openSection")
        val slot = source?.getIntExtra("openSlot", -1) ?: -1
        source?.removeExtra("openSlot")
        if (slot >= 0) {
            val profile = ProfileStore.loadProfiles(this)
                .firstOrNull { it.slot == slot }
            if (profile != null) {
                openProfile(profile)
            } else {
                Toast.makeText(
                    this,
                    "That profile no longer exists",
                    Toast.LENGTH_SHORT
                ).show()
            }
        }
    }

    private fun showDrawer() {
        drawer.show(
            ProfileStore.displayProfiles(this),
            ProfileStore.activeSlot(this),
            ProfileStore.recentProfiles(this, limit = 3)
        )
    }

    // ---- onboarding: 3 short steps, skippable, replayable in settings ----
    private fun showOnboarding(step: Int) {
        val pages = listOf(
            "Welcome to Multi AI Switcher" to
                "Keep separate accounts for Muse, ChatGPT, Claude and Gemini " +
                    "in isolated profiles — cookies and logins never mix.\n\n" +
                    "Each profile is its own private session, like a separate browser.",
            "Switch in two taps" to
                "• Tap ☰ (top-left) anytime — even inside a profile — then tap " +
                    "the account. Recent profiles sit on top for quick switch.\n" +
                    "• Give profiles a group (e.g. Work, Study) and tags " +
                    "(e.g. main, backup), then filter with the chips on home.\n" +
                    "• Star ★ favorites, pin 📌 profiles to the top and " +
                    "add a short note per profile (⋯ menu) — favorites, " +
                    "then pinned, sit on top everywhere, including the " +
                    "widget (setup asks favorites/recent/exact profiles).\n" +
                    "• Use ⋯ on a profile to edit, reorder, pin it to the " +
                    "home screen, clear its data (logout) or delete it.\n" +
                    "• Swipe from the left edge to open the switcher. " +
                    "Long-press the app icon for shortcuts, or add the " +
                    "widget. Prompt library keeps reusable snippets; " +
                    "search covers profiles, prompts and vault (every " +
                    "word must match, best first).\n" +
                    "• The Getting started checklist on home tracks " +
                    "your first steps and can be hidden. Inside a " +
                    "profile, file uploads use the system picker and " +
                    "mic/camera are asked for only when the official " +
                    "site requests them.",
            "Safe by design" to
                "• No account passwords in this app, ever. You log in only on " +
                    "the official site inside each profile.\n" +
                    "• Context Vault carries a summary between accounts — local only.\n" +
                    "• Backup (PIN & settings) exports profile names/groups/tags " +
                    "and your saved vault. It never contains passwords, cookies " +
                    "or sessions, so after import you log in again officially."
        )
        val index = step.coerceIn(0, pages.lastIndex)
        val (title, body) = pages[index]
        val builder = AlertDialog.Builder(this)
            .setTitle("$title  (${index + 1}/${pages.size})")
            .setMessage(body)
            .setCancelable(false)
        if (index < pages.lastIndex) {
            builder.setPositiveButton("Next") { _, _ -> showOnboarding(index + 1) }
            builder.setNeutralButton("Skip") { _, _ -> finishOnboarding() }
        } else {
            builder.setPositiveButton("Get started") { _, _ -> finishOnboarding() }
            if (index > 0) {
                builder.setNeutralButton("Back") { _, _ -> showOnboarding(index - 1) }
            }
        }
        if (index > 0 && index < pages.lastIndex) {
            builder.setNegativeButton("Back") { _, _ -> showOnboarding(index - 1) }
        }
        builder.show()
    }

    private fun finishOnboarding() {
        ProfileStore.setOnboarded(this)
        handleDrawerDestination(intent)
    }

    private fun render() {
        // Keep long-press shortcuts + home-screen widget in sync.
        AppShortcuts.refresh(this)
        ProfilesWidgetProvider.updateAll(this)
        listLayout.removeAllViews()

        val header = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
        }
        header.addView(Button(this).apply {
            matteButton()
            text = "☰"
            textSize = 24f
            minWidth = dp(48)
            minHeight = dp(48)
            contentDescription = getString(R.string.open_switcher)
            setOnClickListener { showDrawer() }
        })
        header.addView(TextView(this).apply {
            matteText()
            text = "  Multi AI Switcher"
            textSize = fs(28f)
            maxLines = 2
            ellipsize = android.text.TextUtils.TruncateAt.END
            // Remaining width only: the title wraps as words and can
            // never squeeze the ☰ button into a narrow column.
            layoutParams = LinearLayout.LayoutParams(0, -2, 1f)
            ViewCompat.setAccessibilityHeading(this, true)
        })
        listLayout.addView(header)

        listLayout.addView(TextView(this).apply {
            matteText(muted = true)
            text = getString(R.string.home_subtitle)
            textSize = fs(15f)
            setPadding(0, 12, 0, 24)
        })

        // Session-age / health reminder for stale profiles.
        val attention = ProfileStore.attentionProfiles(
            ProfileStore.loadProfiles(this)
        )
        if (attention.isNotEmpty()) {
            listLayout.addView(Button(this).apply {
                matteButton()
                text = "⚠ ${attention.size} profile(s) need attention — " +
                    "stale session or not opened in 30+ days. Tap to review."
                textSize = fs(15f)
                contentDescription =
                    "${attention.size} profiles need attention. " +
                        "Tap to review profile health."
                setPadding(24, 16, 24, 16)
                layoutParams = LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT
                ).apply { bottomMargin = dp(16) }
                setOnClickListener { showHealth() }
            })
        }

        // Local usage streak + favorites at a glance (metadata only).
        val streak = ProfileStore.currentStreak(this)
        val favoriteCount = ProfileStore.favoriteProfiles(this).size
        if (streak > 0 || favoriteCount > 0) {
            listLayout.addView(Button(this).apply {
                matteButton()
                text = getString(
                    R.string.streak_banner, streak, favoriteCount
                )
                textSize = fs(15f)
                gravity = Gravity.START or Gravity.CENTER_VERTICAL
                contentDescription = getString(
                    R.string.streak_banner_desc, streak, favoriteCount
                )
                layoutParams = LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT
                ).apply { bottomMargin = dp(16) }
                setOnClickListener { showStats() }
            })
        }

        // Wave3 getting-started checklist: resumable, auto-detects
        // progress, hideable (Settings -> Replay welcome guide brings
        // it back). No step ever asks for a password.
        renderChecklistCard()

        // Search filters only the rows below, so typing keeps focus here.
        val searchField = EditText(this).apply {
            hint = getString(R.string.search_hint)
            contentDescription = getString(R.string.search_desc)
            setTextColor(MatteTheme.INK)
            setHintTextColor(MatteTheme.MUTED)
            setBackgroundColor(MatteTheme.CARD)
            setPadding(28, 20, 28, 20)
            textSize = fs(16f)
            minHeight = dp(48)
            isSingleLine = true
            if (searchQuery.isNotEmpty()) {
                setText(searchQuery)
                setSelection(searchQuery.length)
            }
            addTextChangedListener(object : TextWatcher {
                override fun beforeTextChanged(
                    s: CharSequence?, start: Int, count: Int, after: Int
                ) {}
                override fun onTextChanged(
                    s: CharSequence?, start: Int, before: Int, count: Int
                ) {}
                override fun afterTextChanged(s: Editable?) {
                    searchQuery = s?.toString().orEmpty()
                    if (::rowsLayout.isInitialized) renderRows()
                }
            })
            imeOptions = EditorInfo.IME_ACTION_SEARCH
            setOnEditorActionListener { _, actionId, _ ->
                if (actionId == EditorInfo.IME_ACTION_SEARCH &&
                    searchQuery.isNotBlank()
                ) {
                    // A deliberate search counts for the checklist and
                    // recent searches (secret-looking ones never stored).
                    ProfileStore.rememberRecentSearch(
                        this@MainActivity, searchQuery
                    )
                    true
                } else {
                    false
                }
            }
        }
        searchInput = searchField
        listLayout.addView(searchField)

        // Favorite/group/tag filter chips (only when any exist, or
        // the favorites filter is active so it can be cleared).
        val all = ProfileStore.loadProfiles(this)
        val groups = ProfileStore.allGroups(all)
        val tags = ProfileStore.allTags(all)
        if (groups.isNotEmpty() || tags.isNotEmpty() ||
            favoriteCount > 0 || activeFilter == "favorites"
        ) {
            val chips = LinearLayout(this).apply {
                orientation = LinearLayout.HORIZONTAL
                setPadding(0, 16, 0, 0)
            }
            fun chip(label: String, filter: String, description: String) {
                val selected = activeFilter.equals(filter, ignoreCase = true)
                chips.addView(Button(this).apply {
                    matteButton(primary = selected, accent = accent())
                    text = label
                    contentDescription = description +
                        if (selected) ". Currently selected" else ""
                    layoutParams = LinearLayout.LayoutParams(
                        LinearLayout.LayoutParams.WRAP_CONTENT,
                        LinearLayout.LayoutParams.WRAP_CONTENT
                    ).apply { rightMargin = dp(8) }
                    setOnClickListener {
                        activeFilter = filter
                        render()
                    }
                })
            }
            chip(
                getString(R.string.filter_all), "All",
                getString(R.string.filter_all_desc)
            )
            if (favoriteCount > 0 || activeFilter == "favorites") {
                chip(
                    getString(R.string.filter_favorites), "favorites",
                    getString(R.string.filter_favorites_desc)
                )
            }
            groups.forEach { chip(it, "group:$it", "Show group $it") }
            tags.forEach { chip("#$it", "tag:$it", "Show tag $it") }
            listLayout.addView(HorizontalScrollView(this).apply {
                isHorizontalScrollBarEnabled = false
                contentDescription = getString(R.string.filter_desc)
                addView(chips)
            })
        } else if (activeFilter != "favorites") {
            activeFilter = "All"
        }

        val recentFirst = ProfileStore.recentFirst(this)
        listLayout.addView(Button(this).apply {
            matteButton()
            text = getString(
                if (recentFirst) R.string.sort_recent else R.string.sort_mine
            )
            contentDescription = getString(
                if (recentFirst) {
                    R.string.sort_desc_recent
                } else {
                    R.string.sort_desc_mine
                }
            )
            matteFullWidth()
            setOnClickListener {
                ProfileStore.setRecentFirst(this@MainActivity, !recentFirst)
                render()
            }
        })

        rowsLayout = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(0, 16, 0, 0)
            // Screen readers hear search-result changes politely.
            accessibilityLiveRegion = View.ACCESSIBILITY_LIVE_REGION_POLITE
        }
        listLayout.addView(rowsLayout)
        renderRows()

        listLayout.addView(Button(this).apply {
            matteButton()
            text = getString(R.string.add_profile)
            contentDescription = getString(R.string.add_profile_desc)
            matteFullWidth(dp(8))
            setOnClickListener { addProfileDialog() }
        })
        listLayout.addView(Button(this).apply {
            matteButton()
            text = getString(R.string.context_vault)
            textSize = fs(15f)
            contentDescription = getString(R.string.context_vault_desc)
            matteFullWidth(dp(8))
            setOnClickListener { showContextVault() }
        })
        listLayout.addView(Button(this).apply {
            matteButton()
            text = getString(R.string.prompt_library)
            textSize = fs(15f)
            contentDescription = getString(R.string.prompt_library_desc)
            matteFullWidth(dp(8))
            setOnClickListener { showPromptLibrary() }
        })
        listLayout.addView(Button(this).apply {
            matteButton()
            text = getString(R.string.stats_health)
            textSize = fs(15f)
            contentDescription = getString(R.string.stats_health_desc)
            matteFullWidth(dp(8))
            setOnClickListener { showStats() }
        })
        listLayout.addView(Button(this).apply {
            matteButton()
            text = getString(R.string.pin_settings)
            contentDescription = getString(R.string.pin_settings_desc)
            matteFullWidth(dp(8))
            setOnClickListener { showSettings() }
        })
    }

    /** Getting-started checklist card (hidden when done/dismissed). */
    private fun renderChecklistCard() {
        if (ProfileStore.checklistDismissed(this)) return
        val flags = ProfileStore.checklistFlags(this)
        val progress = Wave3.onboardingProgress(flags)
        if (progress.complete) return
        val labels = mapOf(
            "profile" to "Add or rename a profile for an account you own",
            "open" to "Open a profile — log in on the official site only",
            "vault" to "Save a Context Vault brief to carry context " +
                "between accounts",
            "prompt" to "Save or copy a reusable prompt from the library",
            "search" to "Try search across profiles, prompts and vault",
            "backup" to "Export a backup JSON (never contains " +
                "passwords or PIN)"
        )
        val card = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setBackgroundColor(MatteTheme.CARD)
            setPadding(28, 20, 28, 20)
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            ).apply { bottomMargin = dp(16) }
        }
        card.addView(TextView(this).apply {
            matteText()
            text = "Getting started — ${progress.done} of " +
                "${progress.total} done"
            textSize = fs(17f)
            contentDescription = "Getting started checklist, " +
                "${progress.done} of ${progress.total} done, " +
                "${progress.pct} percent. Pick up where you left off, " +
                "on this device only."
            ViewCompat.setAccessibilityHeading(this, true)
        })
        card.addView(ProgressBar(
            this, null, android.R.attr.progressBarStyleHorizontal
        ).apply {
            max = 100
            setProgress(progress.pct)
            contentDescription = "Getting started progress " +
                "${progress.pct} percent"
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, dp(6)
            ).apply { topMargin = dp(10); bottomMargin = dp(6) }
        })
        Wave3.checklistSteps.forEach { step ->
            val done = flags[step] == true
            val row = LinearLayout(this).apply {
                orientation = LinearLayout.HORIZONTAL
                gravity = Gravity.CENTER_VERTICAL
                minimumHeight = dp(48)
            }
            row.addView(TextView(this).apply {
                matteText(muted = done)
                text = (if (done) "✓ " else "○ ") + labels[step] +
                    if (done) " — done" else ""
                textSize = fs(15f)
                contentDescription = labels[step] +
                    if (done) ", done" else ", not done yet"
                layoutParams = LinearLayout.LayoutParams(0, -2, 1f)
            })
            if (!done) {
                row.addView(Button(this).apply {
                    matteButton()
                    text = "Go →"
                    isSingleLine = true
                    contentDescription = labels[step]
                    minHeight = dp(48)
                    setOnClickListener {
                        when (step) {
                            "profile" -> addProfileDialog()
                            "vault" -> showContextVault()
                            "prompt" -> showPromptLibrary()
                            "search" -> {
                                searchInput?.requestFocus()
                                Toast.makeText(
                                    this@MainActivity,
                                    "Type a few words — every word must " +
                                        "match, best matches first",
                                    Toast.LENGTH_LONG
                                ).show()
                            }
                            "backup" -> showSettings()
                            else -> Toast.makeText(
                                this@MainActivity,
                                "Tap Open on a profile below — you log " +
                                    "in only on the official site",
                                Toast.LENGTH_LONG
                            ).show()
                        }
                    }
                })
            }
            card.addView(row)
        }
        card.addView(Button(this).apply {
            matteButton()
            text = "Hide checklist"
            contentDescription = "Hide the getting started checklist. " +
                "Bring it back from Settings, Replay welcome guide."
            matteFullWidth(dp(8))
            setOnClickListener {
                ProfileStore.setChecklistDismissed(this@MainActivity, true)
                Toast.makeText(
                    this@MainActivity,
                    "Checklist hidden — bring it back from Settings " +
                        "→ Replay welcome guide",
                    Toast.LENGTH_LONG
                ).show()
                render()
            }
        })
        listLayout.addView(card)
    }

    private fun renderRows() {
        rowsLayout.removeAllViews()
        val all = ProfileStore.displayProfiles(this)
        val visible = ProfileStore.searchProfiles(
            ProfileStore.filterProfiles(all, activeFilter), searchQuery
        )
        val activeSlot = ProfileStore.activeSlot(this)
        val compact = ProfileStore.compactMode(this)

        // Recent searches (local only) when the search box is empty.
        if (searchQuery.isBlank()) {
            val recent = ProfileStore.recentSearches(this)
            if (recent.isNotEmpty()) {
                rowsLayout.addView(TextView(this).apply {
                    matteText(muted = true)
                    text = "RECENT SEARCHES"
                    textSize = fs(13f)
                    setPadding(8, 8, 8, 8)
                    ViewCompat.setAccessibilityHeading(this, true)
                })
                recent.forEach { query ->
                    rowsLayout.addView(Button(this).apply {
                        matteButton()
                        text = "↺ $query"
                        textSize = fs(15f)
                        gravity = Gravity.START or Gravity.CENTER_VERTICAL
                        contentDescription = "Search again for $query"
                        layoutParams = LinearLayout.LayoutParams(
                            LinearLayout.LayoutParams.MATCH_PARENT,
                            LinearLayout.LayoutParams.WRAP_CONTENT
                        ).apply { bottomMargin = dp(8) }
                        setOnClickListener {
                            searchQuery = query
                            render()
                        }
                    })
                }
                rowsLayout.addView(Button(this).apply {
                    matteButton()
                    text = "Clear history"
                    textSize = fs(14f)
                    contentDescription =
                        "Clear recent search history on this device"
                    layoutParams = LinearLayout.LayoutParams(
                        LinearLayout.LayoutParams.MATCH_PARENT,
                        LinearLayout.LayoutParams.WRAP_CONTENT
                    ).apply { bottomMargin = dp(8) }
                    setOnClickListener {
                        ProfileStore.clearRecentSearches(this@MainActivity)
                        renderRows()
                    }
                })
            }
        }

        // Global search: prompt-library + vault matches above profiles.
        // Ranked multi-word (Wave3): every word must match.
        if (searchQuery.isNotBlank()) {
            val promptMatches = PromptStore.search(
                PromptStore.load(this), searchQuery
            ).take(5)
            val vaultMatches = Wave3.searchMatches(
                ProfileStore.vaultNote(this) + " " +
                    ProfileStore.vaultBrief(this),
                searchQuery
            )
            val briefMatches = ProfileStore.savedBriefs(this)
                .map {
                    it to Wave3.searchScore(
                        it.title, emptyList(), it.brief, searchQuery
                    )
                }
                .filter { it.second >= 0 }
                .sortedByDescending { it.second }
                .map { it.first }
                .take(5)
            if (promptMatches.isNotEmpty() || vaultMatches ||
                briefMatches.isNotEmpty()
            ) {
                rowsLayout.addView(TextView(this).apply {
                    matteText(muted = true)
                    text = "PROMPTS & VAULT"
                    textSize = fs(13f)
                    setPadding(8, 8, 8, 8)
                    ViewCompat.setAccessibilityHeading(this, true)
                })
                promptMatches.forEach { prompt ->
                    rowsLayout.addView(Button(this).apply {
                        matteButton()
                        text = "⧉ " +
                            (if (prompt.favorite) "★ " else "") +
                            "${prompt.title} — tap to copy prompt\n" +
                            Wave3.searchSnippet(
                                prompt.body, searchQuery, 55
                            )
                        textSize = fs(15f)
                        gravity = Gravity.START or Gravity.CENTER_VERTICAL
                        contentDescription =
                            "Copy prompt ${prompt.title}. ${prompt.preview(80)}"
                        layoutParams = LinearLayout.LayoutParams(
                            LinearLayout.LayoutParams.MATCH_PARENT,
                            LinearLayout.LayoutParams.WRAP_CONTENT
                        ).apply { bottomMargin = dp(8) }
                        setOnClickListener {
                            ProfileStore.rememberRecentSearch(
                                this@MainActivity, searchQuery
                            )
                            copyPrompt(prompt)
                        }
                    })
                }
                if (vaultMatches) {
                    rowsLayout.addView(Button(this).apply {
                        matteButton()
                        text = "Context Vault matches “${searchQuery.trim()}” — tap to open"
                        textSize = fs(15f)
                        gravity = Gravity.START or Gravity.CENTER_VERTICAL
                        contentDescription =
                            "Context Vault matches your search. Tap to open it."
                        layoutParams = LinearLayout.LayoutParams(
                            LinearLayout.LayoutParams.MATCH_PARENT,
                            LinearLayout.LayoutParams.WRAP_CONTENT
                        ).apply { bottomMargin = dp(8) }
                        setOnClickListener {
                            ProfileStore.rememberRecentSearch(
                                this@MainActivity, searchQuery
                            )
                            showContextVault()
                        }
                    })
                }
                briefMatches.forEach { brief ->
                    rowsLayout.addView(Button(this).apply {
                        matteButton()
                        text = "🗄 " +
                            (if (brief.pinned) "★ " else "") +
                            "${brief.title} — tap to open brief\n" +
                            Wave3.searchSnippet(
                                brief.brief, searchQuery, 55
                            )
                        textSize = fs(15f)
                        gravity = Gravity.START or Gravity.CENTER_VERTICAL
                        contentDescription =
                            "Open saved vault brief ${brief.title}"
                        layoutParams = LinearLayout.LayoutParams(
                            LinearLayout.LayoutParams.MATCH_PARENT,
                            LinearLayout.LayoutParams.WRAP_CONTENT
                        ).apply { bottomMargin = dp(8) }
                        setOnClickListener {
                            ProfileStore.rememberRecentSearch(
                                this@MainActivity, searchQuery
                            )
                            showContextVault(brief.brief)
                        }
                    })
                }
                rowsLayout.addView(TextView(this).apply {
                    matteText(muted = true)
                    text = "PROFILES"
                    textSize = fs(13f)
                    setPadding(8, 8, 8, 8)
                    ViewCompat.setAccessibilityHeading(this, true)
                })
            }
        }

        if (visible.isEmpty()) {
            rowsLayout.addView(TextView(this).apply {
                matteText(muted = true)
                textSize = fs(16f)
                setPadding(8, 24, 8, 24)
                text = when {
                    all.isEmpty() ->
                        "No profiles yet.\nTap “+ Add profile” below to create your " +
                            "first isolated account."
                    searchQuery.isNotBlank() ->
                        "No profiles match “${searchQuery.trim()}”.\n" +
                            "Try a different name, service, group, tag or note — " +
                            "matching prompts/vault, if any, are above."
                    activeFilter == "favorites" ->
                        "No favorites yet.\nTap ☆ on a profile to star it — " +
                            "favorites sit on top and lead the widget/shortcuts."
                    else ->
                        "No profiles in this filter.\nTap “All” to see everything."
                }
                contentDescription = text.toString()
            })
            return
        }

        visible.forEach { p ->
            val meta = buildString {
                append(p.service)
                if (p.favorite) {
                    append(" · ★ ").append(getString(R.string.favorite_label))
                }
                if (p.pinned) {
                    append(" · 📌 ").append(getString(R.string.pinned_label))
                }
                if (p.group.isNotBlank()) append(" · ${p.group.trim()}")
                p.tagList().forEach { append(" · #$it") }
                if (p.slot == activeSlot) append(" · active")
            }
            val notePreview = p.note.trim()
                .lineSequence().firstOrNull().orEmpty().take(90)
            val liveStreak = ProfileStore.liveStreak(p)
            val health = ProfileStore.healthLabel(p)
            val healthMark = when (ProfileStore.healthLevel(p)) {
                2 -> "⚠ "
                1 -> "◐ "
                else -> ""
            }
            val row = LinearLayout(this).apply {
                orientation = LinearLayout.VERTICAL
                gravity = Gravity.CENTER_VERTICAL
                setBackgroundColor(
                    if (p.slot == activeSlot) MatteTheme.ACTIVE_CARD else MatteTheme.CARD
                )
                setPadding(24, if (compact) 12 else 20, 16, if (compact) 12 else 20)
                minimumHeight = dp(48)
                isClickable = true
                isFocusable = true
                contentDescription = "Open ${p.name}, $meta. " +
                    ProfileStore.lastOpenedLabel(p) + ". " + health +
                    (if (notePreview.isNotEmpty()) {
                        ". " + getString(R.string.note_label) +
                            ": " + notePreview
                    } else {
                        ""
                    }) +
                    if (liveStreak > 1) {
                        ". $liveStreak-day streak for this profile."
                    } else {
                        ""
                    }
                layoutParams = LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT
                ).apply { bottomMargin = if (compact) 8 else 16 }
                setOnClickListener {
                    openProfile(p, fromSearch = searchQuery.isNotBlank())
                }
            }
            val topRow = LinearLayout(this).apply {
                orientation = LinearLayout.HORIZONTAL
                gravity = Gravity.CENTER_VERTICAL
                layoutParams = LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT
                )
            }
            val actionsRow = LinearLayout(this).apply {
                orientation = LinearLayout.HORIZONTAL
                gravity = Gravity.CENTER_VERTICAL
                layoutParams = LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT
                ).apply { topMargin = dp(12) }
            }
            row.addView(topRow)
            row.addView(actionsRow)
            topRow.addView(TextView(this).asAvatar(p, dp(if (compact) 42 else 52)))
            topRow.addView(TextView(this).apply {
                matteText()
                text = (if (p.slot == activeSlot) "● " else "") +
                    (if (p.favorite) "★ " else "") +
                    (if (p.pinned) "📌 " else "") +
                    "${p.name}\n$meta\n" + ProfileStore.lastOpenedLabel(p) +
                    (if (liveStreak > 1) " · 🔥 ${liveStreak}d" else "") +
                    (if (notePreview.isNotEmpty()) {
                        "\n📝 $notePreview"
                    } else {
                        ""
                    }) +
                    "\n" + healthMark + health
                textSize = fs(16f)
                setSingleLine(false)
                ellipsize = android.text.TextUtils.TruncateAt.END
                maxLines = 6
                setPadding(24, 0, 12, 0)
                layoutParams = LinearLayout.LayoutParams(0, -2, 1f)
            })
            actionsRow.addView(Button(this).apply {
                matteButton()
                minimumWidth = 0
                minWidth = 0
                setPadding(dp(8), 0, dp(8), 0)
                layoutParams = LinearLayout.LayoutParams(dp(56), dp(48))
                text = if (p.favorite) "★" else "☆"
                isSingleLine = true
                textSize = fs(20f)
                minHeight = dp(48)
                contentDescription = getString(
                    if (p.favorite) {
                        R.string.remove_favorite_desc
                    } else {
                        R.string.add_favorite_desc
                    },
                    p.name
                )
                setOnClickListener {
                    ProfileStore.setFavorite(this@MainActivity, p.slot, !p.favorite)
                    Toast.makeText(
                        this@MainActivity,
                        if (p.favorite) {
                            "Removed “${p.name}” from favorites"
                        } else {
                            "★ “${p.name}” is a favorite — it now leads " +
                                "the list, drawer, widget and shortcuts"
                        },
                        Toast.LENGTH_SHORT
                    ).show()
                    render()
                }
            })
            actionsRow.addView(Button(this).apply {
                matteButton(primary = true, accent = accent())
                minimumWidth = 0
                minWidth = 0
                setPadding(dp(16), 0, dp(16), 0)
                layoutParams = LinearLayout.LayoutParams(0, dp(48), 1f).apply {
                    leftMargin = dp(8); rightMargin = dp(8)
                }
                text = getString(R.string.open_button)
                isSingleLine = true
                ellipsize = android.text.TextUtils.TruncateAt.END
                minHeight = dp(48)
                contentDescription =
                    getString(R.string.open_profile_desc, p.name)
                setOnClickListener {
                    openProfile(p, fromSearch = searchQuery.isNotBlank())
                }
            })
            actionsRow.addView(Button(this).apply {
                matteButton()
                minimumWidth = 0
                minWidth = 0
                setPadding(dp(8), 0, dp(8), 0)
                layoutParams = LinearLayout.LayoutParams(dp(56), dp(48))
                text = "⋯"
                isSingleLine = true
                minHeight = dp(48)
                contentDescription =
                    getString(R.string.more_actions_desc, p.name)
                setOnClickListener { profileMenu(p) }
            })
            rowsLayout.addView(row)
        }
    }

    private fun dp(value: Int): Int =
        (value * resources.displayMetrics.density).toInt()

    private fun openProfile(
        p: ProfileStore.Profile,
        fromSearch: Boolean = false
    ) {
        if (fromSearch && searchQuery.isNotBlank()) {
            ProfileStore.rememberRecentSearch(this, searchQuery)
        }
        ProfileStore.touchProfile(this, p.slot)
        startActivity(ProfileStore.openIntent(this, p))
    }

    private fun profileMenu(p: ProfileStore.Profile) {
        val items = arrayOf(
            "Edit profile",
            if (p.favorite) "★ Remove from favorites" else "☆ Add to favorites",
            if (p.pinned) "📌 Unpin from top" else "📌 Pin to top",
            if (p.note.isBlank()) "Add profile note" else "Edit profile note",
            "Add to home screen",
            "Profile health",
            "Move up",
            "Move down",
            "Clear profile data (logout)",
            "Delete profile"
        )
        AlertDialog.Builder(this)
            .setTitle(p.name)
            .setItems(items) { _, which ->
                when (which) {
                    0 -> editProfileDialog(p)
                    1 -> {
                        ProfileStore.setFavorite(this, p.slot, !p.favorite)
                        render()
                    }
                    2 -> {
                        ProfileStore.setPinned(this, p.slot, !p.pinned)
                        Toast.makeText(
                            this,
                            if (p.pinned) {
                                "Unpinned “${p.name}”"
                            } else {
                                "📌 “${p.name}” pinned — it sits under " +
                                    "favorites, above the rest"
                            },
                            Toast.LENGTH_SHORT
                        ).show()
                        render()
                    }
                    3 -> profileNoteDialog(p)
                    4 -> pinProfileToHome(p)
                    5 -> showProfileHealth(p)
                    6 -> moveProfile(p, -1)
                    7 -> moveProfile(p, 1)
                    8 -> confirmClearProfile(p)
                    9 -> confirmDeleteProfile(p)
                }
            }.show()
    }

    /**
     * Per-profile note: a short local reminder (what this account is
     * for, renewal date, …). Shown on home/drawer, searchable, and
     * included in backup export — so never a password. It is never
     * shown on the widget or home-screen shortcuts.
     */
    private fun profileNoteDialog(p: ProfileStore.Profile) {
        val (noteLabel, noteInput) = labelledInput(
            "Note for “${p.name}” (local only, included in backup)",
            "e.g. Study account · renews in June · main for coding",
            p.note, "Profile note. Never write a password here.",
            multiLine = true
        )
        val container = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL; setPadding(48, 24, 48, 0)
            addView(noteLabel); addView(noteInput)
            addView(TextView(this@MainActivity).apply {
                text = "Never write a password or login code here. " +
                    "This note stays on this device and in backups you export."
                setPadding(0, 16, 0, 0)
            })
        }
        AlertDialog.Builder(this).setTitle("Profile note")
            .setView(ScrollView(this).apply { addView(container) })
            .setPositiveButton("Save note") { _, _ ->
                ProfileStore.saveNote(this, p.slot, noteInput.text.toString())
                Toast.makeText(this, "Note saved locally", Toast.LENGTH_SHORT)
                    .show()
                render()
            }
            .setNeutralButton("Clear note") { _, _ ->
                ProfileStore.saveNote(this, p.slot, "")
                render()
            }
            .setNegativeButton("Cancel", null).show()
    }

    private fun moveProfile(p: ProfileStore.Profile, delta: Int) {
        if (ProfileStore.recentFirst(this)) {
            Toast.makeText(
                this,
                "Turn off “Recent first” to use your own order",
                Toast.LENGTH_LONG
            ).show()
            return
        }
        if (!ProfileStore.moveProfile(this, p.slot, delta)) {
            Toast.makeText(
                this,
                if (delta < 0) "Already at the top" else "Already at the bottom",
                Toast.LENGTH_SHORT
            ).show()
        }
        renderRows()
    }

    /**
     * Clear-data (verified existing flow): open that profile's own
     * process with the clear flag; ProfileActivity wipes only its own
     * isolated cookies/storage/cache, then finishes.
     */
    private fun clearProfileData(p: ProfileStore.Profile) {
        ProfileStore.resetSession(this, p.slot)
        startActivity(
            Intent(this, ProfileStore.activityClass(p.slot)).apply {
                putExtra("profileId", "profile_${p.slot}")
                putExtra("slot", p.slot)
                putExtra("clearData", true)
                putExtra("title", p.name)
            }
        )
        Toast.makeText(this, "Clearing ${p.name}…", Toast.LENGTH_SHORT).show()
    }

    private fun confirmClearProfile(p: ProfileStore.Profile) {
        if (!ProfileStore.confirmClear(this)) {
            clearProfileData(p)
            return
        }
        AlertDialog.Builder(this)
            .setTitle("Clear profile data?")
            .setMessage(
                "This logs “${p.name}” out and clears only this profile's " +
                    "cookies and site data. Other profiles are untouched."
            )
            .setPositiveButton("Clear data") { _, _ -> clearProfileData(p) }
            .setNegativeButton("Cancel", null)
            .show()
    }

    private fun confirmDeleteProfile(p: ProfileStore.Profile) {
        AlertDialog.Builder(this)
            .setTitle("Delete profile?")
            .setMessage(
                "Remove “${p.name}” from the list? Its isolated session stays " +
                    "on the device until you clear it; use “Clear profile data” " +
                    "first if you also want to log out."
            )
            .setPositiveButton("Delete") { _, _ ->
                ProfileStore.deleteProfile(this, p.slot)
                Toast.makeText(this, "Profile deleted", Toast.LENGTH_SHORT).show()
                render()
            }
            .setNegativeButton("Cancel", null)
            .show()
    }

    private fun serviceSpinner(initial: String, onChosen: (String) -> Unit): Spinner {
        val names = ProfileStore.services.keys.toTypedArray()
        return Spinner(this).apply {
            contentDescription = "Choose service"
            minHeight = dp(48)
            adapter = ArrayAdapter(
                this@MainActivity,
                android.R.layout.simple_spinner_dropdown_item,
                names
            )
            setSelection(names.indexOf(initial).coerceAtLeast(0))
            onItemSelectedListener = object : AdapterView.OnItemSelectedListener {
                override fun onItemSelected(
                    parent: AdapterView<*>?, v: View?, pos: Int, id: Long
                ) { onChosen(names[pos]) }
                override fun onNothingSelected(parent: AdapterView<*>?) {}
            }
        }
    }

    private fun colorSpinner(initial: Int, onChosen: (Int) -> Unit): Spinner {
        val names = MatteTheme.profileColorNames.toTypedArray()
        return Spinner(this).apply {
            contentDescription = "Choose profile colour"
            minHeight = dp(48)
            adapter = ArrayAdapter(
                this@MainActivity,
                android.R.layout.simple_spinner_dropdown_item,
                names
            )
            setSelection(
                ((initial % names.size) + names.size) % names.size
            )
            onItemSelectedListener = object : AdapterView.OnItemSelectedListener {
                override fun onItemSelected(
                    parent: AdapterView<*>?, v: View?, pos: Int, id: Long
                ) { onChosen(pos) }
                override fun onNothingSelected(parent: AdapterView<*>?) {}
            }
        }
    }

    private fun labelledInput(
        label: String,
        hintText: String,
        initial: String,
        description: String,
        multiLine: Boolean = false
    ): Pair<TextView, EditText> {
        val input = EditText(this).apply {
            id = View.generateViewId()
            hint = hintText
            contentDescription = description
            isSingleLine = !multiLine
            if (multiLine) {
                minLines = 3
                gravity = Gravity.TOP
            }
            minHeight = dp(48)
            if (initial.isNotEmpty()) {
                setText(initial)
                setSelection(initial.length)
            }
        }
        val labelView = TextView(this).apply {
            text = label
            setPadding(0, 20, 0, 0)
            // Screen readers announce the label with its field.
            labelFor = input.id
        }
        return labelView to input
    }

    private fun favoriteCheckBox(initial: Boolean): CheckBox =
        CheckBox(this).apply {
            text = "★ Favorite (leads list, drawer, widget, shortcuts)"
            contentDescription = "Favorite profile"
            isChecked = initial
            minHeight = dp(48)
        }

    private fun pinnedCheckBox(initial: Boolean): CheckBox =
        CheckBox(this).apply {
            text = "📌 Pin to top (under favorites)"
            contentDescription = "Pin profile to top, under favorites"
            isChecked = initial
            minHeight = dp(48)
        }

    private fun addProfileDialog() {
        var chosenService = ProfileStore.services.keys.first()
        var chosenColor = ProfileStore.loadProfiles(this).size
        val (nameLabel, input) = labelledInput(
            "Profile name", "e.g. Muse — Personal", "", "Profile name"
        )
        val (groupLabel, groupInput) = labelledInput(
            "Group (optional)", "e.g. Work, Study, Personal", "",
            "Profile group, optional"
        )
        val (tagsLabel, tagsInput) = labelledInput(
            "Tags (optional, comma separated)", "e.g. main, backup", "",
            "Profile tags, comma separated, optional"
        )
        val (noteLabel, noteInput) = labelledInput(
            "Note (optional, local only — never a password)",
            "e.g. Study account · main for coding", "",
            "Profile note, optional. Never write a password here.",
            multiLine = true
        )
        val favoriteBox = favoriteCheckBox(false)
        val pinnedBox = pinnedCheckBox(false)
        val container = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL; setPadding(48, 24, 48, 0)
            addView(serviceSpinner(chosenService) { chosenService = it })
            addView(nameLabel); addView(input)
            addView(groupLabel); addView(groupInput)
            addView(tagsLabel); addView(tagsInput)
            addView(noteLabel); addView(noteInput)
            addView(favoriteBox)
            addView(pinnedBox)
            addView(TextView(this@MainActivity).apply { text = "Avatar colour" })
            addView(colorSpinner(chosenColor) { chosenColor = it })
            addView(TextView(this@MainActivity).apply {
                text = "No password is asked here. You log in on the official site when you open the profile."
            })
        }
        AlertDialog.Builder(this).setTitle("Add profile")
            .setView(ScrollView(this).apply { addView(container) })
            .setPositiveButton("Add") { _, _ ->
                val name = input.text.toString().trim()
                if (name.isEmpty()) {
                    Toast.makeText(this, "Name cannot be empty", Toast.LENGTH_SHORT).show()
                    return@setPositiveButton
                }
                val profiles = ProfileStore.loadProfiles(this).toMutableList()
                val usedSlots = profiles.map { it.slot }.toSet()
                val slot = (0 until ProfileStore.MAX_PROFILES)
                    .firstOrNull { it !in usedSlots }
                if (slot == null) {
                    Toast.makeText(
                        this,
                        "Maximum ${ProfileStore.MAX_PROFILES} profiles in this version",
                        Toast.LENGTH_LONG
                    ).show()
                    return@setPositiveButton
                }
                profiles.add(
                    ProfileStore.Profile(
                        name = name,
                        service = chosenService,
                        slot = slot,
                        colorIndex = chosenColor,
                        sortOrder = profiles.size,
                        group = groupInput.text.toString().trim(),
                        tags = ProfileStore.normalizeTags(tagsInput.text.toString()),
                        note = noteInput.text.toString().trim()
                            .take(ProfileStore.MAX_NOTE),
                        favorite = favoriteBox.isChecked,
                        pinned = pinnedBox.isChecked
                    )
                )
                ProfileStore.saveProfiles(this, profiles)
                ProfileStore.checklistFlag(this, "profile")
                render()
            }
            .setNegativeButton("Cancel", null).show()
    }

    private fun editProfileDialog(p: ProfileStore.Profile) {
        var chosenService = p.service
        var chosenColor = p.colorIndex
        val (nameLabel, input) = labelledInput(
            "Profile name", "Profile name", p.name, "Profile name"
        )
        val (groupLabel, groupInput) = labelledInput(
            "Group (optional)", "e.g. Work, Study, Personal", p.group,
            "Profile group, optional"
        )
        val (tagsLabel, tagsInput) = labelledInput(
            "Tags (optional, comma separated)", "e.g. main, backup", p.tags,
            "Profile tags, comma separated, optional"
        )
        val (noteLabel, noteInput) = labelledInput(
            "Note (optional, local only — never a password)",
            "e.g. Study account · main for coding", p.note,
            "Profile note, optional. Never write a password here.",
            multiLine = true
        )
        val favoriteBox = favoriteCheckBox(p.favorite)
        val pinnedBox = pinnedCheckBox(p.pinned)
        val container = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL; setPadding(48, 24, 48, 0)
            addView(serviceSpinner(p.service) { chosenService = it })
            addView(nameLabel); addView(input)
            addView(groupLabel); addView(groupInput)
            addView(tagsLabel); addView(tagsInput)
            addView(noteLabel); addView(noteInput)
            addView(favoriteBox)
            addView(pinnedBox)
            addView(TextView(this@MainActivity).apply { text = "Avatar colour" })
            addView(colorSpinner(p.colorIndex) { chosenColor = it })
            addView(TextView(this@MainActivity).apply {
                text = "Changing the service keeps this profile's isolated " +
                    "session; clear profile data first if you want a clean login."
            })
        }
        AlertDialog.Builder(this).setTitle("Edit profile")
            .setView(ScrollView(this).apply { addView(container) })
            .setPositiveButton("Save") { _, _ ->
                val name = input.text.toString().trim()
                if (name.isEmpty()) {
                    Toast.makeText(this, "Name cannot be empty", Toast.LENGTH_SHORT).show()
                    return@setPositiveButton
                }
                ProfileStore.updateProfile(
                    this,
                    p.copy(
                        name = name,
                        service = chosenService,
                        colorIndex = chosenColor,
                        group = groupInput.text.toString().trim(),
                        tags = ProfileStore.normalizeTags(tagsInput.text.toString()),
                        note = noteInput.text.toString().trim()
                            .take(ProfileStore.MAX_NOTE),
                        favorite = favoriteBox.isChecked,
                        pinned = pinnedBox.isChecked
                    )
                )
                ProfileStore.checklistFlag(this, "profile")
                render()
            }
            .setNegativeButton("Cancel", null).show()
    }

    /** Local-only, user-pasted context -> brief -> clipboard. No scraping. */
    private fun showContextVault(prefillBrief: String? = null) {
        val input = EditText(this).apply {
            hint = "Paste conversation text or a summary"
            contentDescription = "Paste conversation text or a summary"
            minLines = 6
            gravity = Gravity.TOP
            setText(ProfileStore.vaultNote(this@MainActivity))
        }
        val brief = EditText(this).apply {
            hint = "Transfer brief will appear here"
            contentDescription = "Transfer brief"
            minLines = 6
            gravity = Gravity.TOP
            setText(
                prefillBrief ?: ProfileStore.vaultBrief(this@MainActivity)
            )
        }
        val briefMeta = TextView(this).apply {
            textSize = fs(13f)
            setPadding(0, 8, 0, 8)
        }
        fun refreshBriefMeta() {
            val text = brief.text.toString()
            briefMeta.text = "${Wave3.wordCount(text)} word(s) · " +
                "${text.length} character(s)"
            briefMeta.contentDescription = briefMeta.text
        }
        brief.addTextChangedListener(object : TextWatcher {
            override fun beforeTextChanged(
                s: CharSequence?, start: Int, count: Int, after: Int
            ) {}
            override fun onTextChanged(
                s: CharSequence?, start: Int, before: Int, count: Int
            ) {}
            override fun afterTextChanged(s: Editable?) {
                refreshBriefMeta()
            }
        })
        refreshBriefMeta()
        val container = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(48, 24, 48, 0)
            addView(TextView(this@MainActivity).apply {
                text = "Paste your own context, make a brief, copy it, then switch " +
                    "with ☰ and paste it into the other account. Local only. " +
                    "Nothing is saved until you tap “Save vault locally”; saving " +
                    "keeps the previous version in history (last 20, this device " +
                    "only). A saved vault is included in backup export, so do " +
                    "not paste passwords. " +
                    "Obvious passwords/keys in your paste are redacted " +
                    "automatically — still, never paste a password."
            })
            addView(input)
            addView(Button(this@MainActivity).apply {
                matteButton(primary = true, accent = accent())
                text = "Make transfer brief"
                contentDescription = "Make transfer brief"
                setOnClickListener {
                    val text = input.text.toString().trim()
                    if (text.isEmpty()) {
                        Toast.makeText(
                            this@MainActivity,
                            "Paste some context first",
                            Toast.LENGTH_SHORT
                        ).show()
                    } else {
                        brief.setText(makeBrief(text))
                    }
                }
            })
            addView(brief)
            addView(briefMeta)
            addView(Button(this@MainActivity).apply {
                matteButton()
                text = "Save vault locally"
                contentDescription = "Save vault note and brief on this device only"
                setOnClickListener {
                    ProfileStore.saveVault(
                        this@MainActivity,
                        input.text.toString(),
                        brief.text.toString()
                    )
                    Toast.makeText(
                        this@MainActivity, "Vault saved locally", Toast.LENGTH_SHORT
                    ).show()
                }
            })
            addView(Button(this@MainActivity).apply {
                matteButton()
                text = "Save as titled brief"
                contentDescription =
                    "Save this brief in the saved briefs list on this device"
                setOnClickListener {
                    val text = brief.text.toString().trim()
                    if (text.isEmpty()) {
                        Toast.makeText(
                            this@MainActivity,
                            "Make or paste a brief first",
                            Toast.LENGTH_SHORT
                        ).show()
                    } else {
                        saveBriefTitleDialog(text)
                    }
                }
            })
            addView(Button(this@MainActivity).apply {
                matteButton()
                text = "Saved briefs " +
                    "(${ProfileStore.savedBriefs(this@MainActivity).size})"
                contentDescription =
                    "Show saved vault briefs: pin, sort, duplicate, copy"
                setOnClickListener { showSavedBriefs(brief) }
            })
            addView(Button(this@MainActivity).apply {
                matteButton()
                text = "Version history"
                contentDescription =
                    "Show previous saved vault versions and restore one"
                setOnClickListener { showVaultHistory(input, brief) }
            })
            addView(Button(this@MainActivity).apply {
                matteButton()
                text = "Clear saved vault"
                contentDescription =
                    "Clear saved vault, its version history and saved " +
                        "briefs from this device"
                setOnClickListener {
                    ProfileStore.clearVault(this@MainActivity)
                    input.setText("")
                    brief.setText("")
                    Toast.makeText(
                        this@MainActivity,
                        "Saved vault, history and saved briefs cleared",
                        Toast.LENGTH_SHORT
                    ).show()
                }
            })
            addView(Button(this@MainActivity).apply {
                matteButton()
                text = "Share saved vault as Markdown"
                contentDescription = "Share saved vault as a Markdown file"
                setOnClickListener { confirmShareVaultMarkdown() }
            })
        }
        AlertDialog.Builder(this)
            .setTitle("Context Vault")
            .setView(ScrollView(this).apply { addView(container) })
            .setPositiveButton("Copy brief") { _, _ ->
                val text = brief.text.toString().trim()
                if (text.isNotEmpty()) {
                    val clipboard =
                        getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
                    clipboard.setPrimaryClip(ClipData.newPlainText("Context brief", text))
                    Toast.makeText(
                        this,
                        "Copied. Tap ☰, switch profile, and paste.",
                        Toast.LENGTH_LONG
                    ).show()
                }
            }
            .setNegativeButton("Close", null)
            .show()
    }

    /** Title prompt for saving the current brief into the list. */
    private fun saveBriefTitleDialog(briefText: String) {
        val date = java.text.SimpleDateFormat(
            "yyyy-MM-dd", java.util.Locale.US
        ).format(java.util.Date())
        val (label, titleInput) = labelledInput(
            "Brief title", "e.g. Study handover",
            "Brief — $date", "Saved brief title"
        )
        val box = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(48, 24, 48, 0)
            addView(label)
            addView(titleInput)
            addView(TextView(this@MainActivity).apply {
                text = "${Wave3.wordCount(briefText)} word(s) · " +
                    "stored on this device only, included in backup " +
                    "export — never paste passwords."
                textSize = fs(13f)
                setPadding(0, 16, 0, 0)
            })
        }
        AlertDialog.Builder(this)
            .setTitle("Save as titled brief")
            .setView(box)
            .setPositiveButton("Save brief") { _, _ ->
                val saved = ProfileStore.addSavedBrief(
                    this, titleInput.text.toString(), briefText
                )
                Toast.makeText(
                    this,
                    if (saved != null) {
                        "★ Brief saved — pin it in Saved briefs to keep " +
                            "it on top"
                    } else {
                        "Vault is full (${ProfileStore.MAX_SAVED_BRIEFS} " +
                            "briefs) — delete one first"
                    },
                    Toast.LENGTH_LONG
                ).show()
            }
            .setNegativeButton("Cancel", null)
            .show()
    }

    /**
     * Saved briefs list (Wave3): pinned first in every sort
     * (newest/oldest/title/largest), multi-word search, open into the
     * vault editor, copy, pin, duplicate, delete.
     */
    private fun showSavedBriefs(brief: EditText) {
        var query = ""
        var mode = ProfileStore.vaultSortMode(this)
        val listContainer = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
        }
        lateinit var rebuild: () -> Unit
        rebuild = {
            listContainer.removeAllViews()
            val all = ProfileStore.savedBriefs(this)
            val shown = ProfileStore.sortedSavedBriefs(
                all.filter {
                    Wave3.searchMatches(
                        it.title + " " + it.brief, query
                    )
                },
                mode
            )
            listContainer.addView(TextView(this).apply {
                text = "${shown.size} of ${all.size} saved brief(s) " +
                    "shown. ★ pinned briefs stay on top in every sort."
                textSize = fs(13f)
                setPadding(0, 12, 0, 4)
                contentDescription = text.toString()
            })
            if (shown.isEmpty()) {
                listContainer.addView(TextView(this).apply {
                    textSize = fs(15f)
                    setPadding(0, 16, 0, 16)
                    text = if (all.isEmpty()) {
                        "No saved briefs yet.\nMake a transfer brief, " +
                            "then tap “Save as titled brief” — it stays " +
                            "on this device only."
                    } else {
                        "No briefs match “${query.trim()}”. " +
                            "Every word must match — try fewer words."
                    }
                    contentDescription = text.toString()
                })
            }
            val format = java.text.SimpleDateFormat(
                "yyyy-MM-dd HH:mm", java.util.Locale.US
            )
            shown.forEach { item ->
                val meta = (if (item.pinned) "★ pinned · " else "") +
                    (if (item.at > 0L) {
                        format.format(java.util.Date(item.at))
                    } else {
                        "earlier"
                    }) +
                    " · ${Wave3.wordCount(item.brief)} word(s) · " +
                    "${item.brief.length} chars"
                listContainer.addView(TextView(this).apply {
                    text = "${if (item.pinned) "★ " else ""}" +
                        "${item.title}\n$meta\n" +
                        Wave3.searchSnippet(item.brief, query, 55)
                    textSize = fs(15f)
                    setPadding(0, 20, 0, 8)
                    contentDescription =
                        "Saved brief ${item.title}. $meta"
                    ViewCompat.setAccessibilityHeading(this, true)
                })
                val actions = LinearLayout(this).apply {
                    orientation = LinearLayout.HORIZONTAL
                }
                fun actionButton(
                    label: String, description: String,
                    action: () -> Unit
                ) {
                    actions.addView(Button(this).apply {
                        matteButton(
                            primary = label == "Open", accent = accent()
                        )
                        text = label
                        textSize = fs(13f)
                        isSingleLine = true
                        contentDescription = description
                        layoutParams = LinearLayout.LayoutParams(
                            0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f
                        ).apply { rightMargin = dp(6) }
                        setOnClickListener { action() }
                    })
                }
                actionButton("Open", "Open brief ${item.title} in the vault") {
                    brief.setText(item.brief)
                    Toast.makeText(
                        this,
                        "Brief loaded in the Vault — review, then copy",
                        Toast.LENGTH_SHORT
                    ).show()
                }
                actionButton("Copy", "Copy brief ${item.title}") {
                    val clipboard = getSystemService(
                        Context.CLIPBOARD_SERVICE
                    ) as ClipboardManager
                    clipboard.setPrimaryClip(
                        ClipData.newPlainText(item.title, item.brief)
                    )
                    Toast.makeText(
                        this,
                        "Brief copied. Tap ☰, switch profile, and paste.",
                        Toast.LENGTH_LONG
                    ).show()
                }
                actionButton(
                    if (item.pinned) "★ Pinned" else "☆ Pin",
                    "${if (item.pinned) "Unpin" else "Pin"} brief " +
                        item.title
                ) {
                    ProfileStore.setSavedBriefPinned(
                        this, item.id, !item.pinned
                    )
                    rebuild()
                }
                actionButton(
                    "Duplicate", "Duplicate brief ${item.title}"
                ) {
                    val ok = ProfileStore.duplicateSavedBrief(
                        this, item.id
                    )
                    Toast.makeText(
                        this,
                        if (ok) {
                            "Brief duplicated"
                        } else {
                            "Vault is full — delete a brief first"
                        },
                        Toast.LENGTH_SHORT
                    ).show()
                    rebuild()
                }
                actionButton("Delete", "Delete brief ${item.title}") {
                    AlertDialog.Builder(this)
                        .setTitle("Delete brief?")
                        .setMessage(
                            "Delete “${item.title}” from this device?"
                        )
                        .setPositiveButton("Delete") { _, _ ->
                            ProfileStore.deleteSavedBrief(this, item.id)
                            rebuild()
                        }
                        .setNegativeButton("Cancel", null)
                        .show()
                }
                listContainer.addView(actions)
            }
        }
        val sortNames = arrayOf(
            "Newest first", "Oldest first", "Title A–Z", "Largest first"
        )
        val container = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(48, 24, 48, 0)
            addView(EditText(this@MainActivity).apply {
                hint = "Search saved briefs…"
                contentDescription = "Search saved vault briefs"
                isSingleLine = true
                minHeight = dp(48)
                textSize = fs(16f)
                addTextChangedListener(object : TextWatcher {
                    override fun beforeTextChanged(
                        s: CharSequence?, start: Int, count: Int,
                        after: Int
                    ) {}
                    override fun onTextChanged(
                        s: CharSequence?, start: Int, before: Int,
                        count: Int
                    ) {}
                    override fun afterTextChanged(s: Editable?) {
                        query = s?.toString().orEmpty()
                        rebuild()
                    }
                })
            })
            addView(TextView(this@MainActivity).apply {
                text = "Sort briefs"
                setPadding(0, 16, 0, 0)
            })
            addView(Spinner(this@MainActivity).apply {
                contentDescription = "Sort saved briefs"
                minHeight = dp(48)
                adapter = ArrayAdapter(
                    this@MainActivity,
                    android.R.layout.simple_spinner_dropdown_item,
                    sortNames
                )
                setSelection(
                    ProfileStore.vaultSortModes.indexOf(mode)
                        .coerceAtLeast(0)
                )
                onItemSelectedListener =
                    object : AdapterView.OnItemSelectedListener {
                        override fun onItemSelected(
                            parent: AdapterView<*>?, v: View?,
                            pos: Int, id: Long
                        ) {
                            mode = ProfileStore.vaultSortModes[pos]
                            ProfileStore.setVaultSortMode(
                                this@MainActivity, mode
                            )
                            rebuild()
                        }
                        override fun onNothingSelected(
                            parent: AdapterView<*>?
                        ) {}
                    }
            })
            addView(listContainer)
        }
        rebuild()
        AlertDialog.Builder(this)
            .setTitle("Saved briefs (this device only)")
            .setView(ScrollView(this).apply { addView(container) })
            .setNegativeButton("Close", null)
            .show()
    }

    /**
     * Vault version history: previous saved vaults (last 20, local
     * only). Picking one restores it; the vault it replaces is kept
     * in history, so restore can itself be undone.
     */
    private fun showVaultHistory(input: EditText, brief: EditText) {
        val history = ProfileStore.vaultHistory(this)
        if (history.isEmpty()) {
            Toast.makeText(
                this,
                "No previous versions yet — save a changed vault and the " +
                    "old one is kept here (last 20).",
                Toast.LENGTH_LONG
            ).show()
            return
        }
        val format = java.text.SimpleDateFormat(
            "yyyy-MM-dd HH:mm", java.util.Locale.US
        )
        val labels = history.mapIndexed { index, version ->
            val preview = version.brief.replace(Regex("\\s+"), " ")
                .trim().take(70)
            "v${history.size - index} · " +
                (if (version.at > 0L) {
                    format.format(java.util.Date(version.at))
                } else {
                    "earlier"
                }) +
                " · ${version.brief.length} chars" +
                (if (preview.isNotEmpty()) "\n$preview" else "")
        }.toTypedArray()
        AlertDialog.Builder(this)
            .setTitle("Version history (${history.size} kept, this device only)")
            .setItems(labels) { _, which ->
                if (ProfileStore.restoreVaultVersion(this, which)) {
                    input.setText(ProfileStore.vaultNote(this))
                    brief.setText(ProfileStore.vaultBrief(this))
                    Toast.makeText(
                        this,
                        "Restored that version — the one it replaced " +
                            "is now in history",
                        Toast.LENGTH_LONG
                    ).show()
                }
            }
            .setNegativeButton("Close", null)
            .show()
    }

    /**
     * Smarter Context Vault brief — Kotlin port of the reference
     * implementation in tests/vault-brief.test.js (docs/VAULT_TEMPLATES.md
     * §7.3): same precedence, label map, limits, caps and redaction.
     * Local-only and deterministic; no network, no AI call. Android has
     * no template/from fields, so the header is the plain brief title.
     */
    private fun makeBrief(text: String): String {
        val maxChars = 6000
        val maxItemChars = 240
        val limits = mapOf(
            "decisions" to 8, "files" to 12, "links" to 12,
            "nextSteps" to 8, "blockers" to 6, "questions" to 6
        )

        // Redact obvious secrets so a brief never carries them onward.
        fun redact(value: String): String = value
            .replace(
                Regex(
                    "-----BEGIN (?:[A-Z0-9 ]+ )?PRIVATE KEY-----[\\s\\S]*?" +
                        "(?:-----END (?:[A-Z0-9 ]+ )?PRIVATE KEY-----|$)"
                ), "[REDACTED]"
            )
            .replace(
                Regex(
                    "\\b(?:sk-[A-Za-z0-9_-]{16,}|gh[pousr]_[A-Za-z0-9]{20,}|" +
                        "github_pat_[A-Za-z0-9_]{20,}|AKIA[0-9A-Z]{16}|" +
                        "xox[baprs]-[A-Za-z0-9-]{10,}|AIza[0-9A-Za-z_-]{20,}|" +
                        "eyJ[A-Za-z0-9_-]{10,}\\.[A-Za-z0-9_-]{10,}\\." +
                        "[A-Za-z0-9_-]{5,})\\b"
                ), "[REDACTED]"
            )
            .replace(
                Regex(
                    "\\b(Bearer|Basic)\\s+[A-Za-z0-9._~+/=-]{12,}",
                    RegexOption.IGNORE_CASE
                )
            ) { "${it.groupValues[1]} [REDACTED]" }
            .replace(
                Regex(
                    "(\\b[a-z][a-z0-9+.-]*://[^\\s/:@]+:)[^\\s/@]+(@)",
                    RegexOption.IGNORE_CASE
                )
            ) { "${it.groupValues[1]}[REDACTED]${it.groupValues[2]}" }
            .replace(
                Regex(
                    "\\b([\\w-]*?(?:password|passwd|pwd|api[_ -]?key|" +
                        "access[_ -]?token|auth[_ -]?token|refresh[_ -]?token|" +
                        "id[_ -]?token|client[_ -]?secret|private[_ -]?key|" +
                        "secret|token|cookie|session[_ -]?(?:id|token|cookie))" +
                        "(?:[_-][\\w-]+)*)" +
                        "\\s*[:=]\\s*\\S+",
                    RegexOption.IGNORE_CASE
                )
            ) { "${it.groupValues[1]}: [REDACTED]" }

        val redacted = redact(text)
        val clean = redacted.trim()

        val labelMap = mutableMapOf<String, String>()
        fun addLabels(section: String, labels: List<String>) {
            labels.forEach { labelMap[it] = section }
        }
        addLabels(
            "goal", listOf(
                "goal", "objective", "topic", "project", "problem",
                "goal of this session", "main point", "main point in one line",
                "subject / chapter", "piece", "piece (essay / email / story / post)"
            )
        )
        addLabels(
            "decisions", listOf(
                "decision", "decisions", "decided", "decisions already made",
                "decisions already made (do not redo)", "constraint", "constraints",
                "constraints (language, libraries, style)", "what i already tried",
                "current state", "current state (what works)", "done", "completed"
            )
        )
        addLabels(
            "files", listOf(
                "file", "files", "files changed", "files changed so far",
                "code / files involved", "files involved"
            )
        )
        addLabels("links", listOf("link", "links", "url", "urls", "reference", "references"))
        addLabels(
            "nextSteps", listOf(
                "next", "next step", "next steps", "next task", "todo",
                "to do", "action", "action item", "action items", "pending", "plan"
            )
        )
        addLabels(
            "blockers", listOf(
                "blocker", "blockers", "blocked", "blocked by", "stuck on",
                "topics i am stuck on", "issue", "issues", "error",
                "error message / logs", "what actually happens"
            )
        )
        addLabels(
            "questions", listOf(
                "question", "questions", "open question", "open questions",
                "questions from last session", "unclear"
            )
        )
        // Known template labels that feed FULL CONTEXT only.
        addLabels(
            "context", listOf(
                "what i expected", "steps to reproduce", "exam or deadline",
                "topics i already understand", "audience and tone",
                "draft or outline so far", "points that must be included",
                "length / format limits", "how i learn best",
                "how i learn best (examples, practice questions, step by step)"
            )
        )
        val headings = setOf(
            "bug fix handover", "continue coding", "study session",
            "writing handover", "context transfer brief", "full context"
        )

        fun cleanLine(raw: String): String {
            var s = raw.replace(Regex("^\\s*>\\s?"), "") // blockquote
            repeat(2) { // "Assistant: 1. …" / "1. User: …"
                s = s.replace(Regex("^\\s*(?:[-*•]|\\d+[.)])\\s+"), "")
                    .replace(Regex("^#{1,6}\\s+"), "")
                    .replace(
                        Regex(
                            "^(?:user|assistant|human|me|ai|chatgpt|claude|gemini|muse)\\s*:\\s*",
                            RegexOption.IGNORE_CASE
                        ), ""
                    )
            }
            return s.replace(Regex("\\*\\*([^*]+)\\*\\*")) { it.groupValues[1] }.trim()
        }

        // Unicode letters/marks/numbers, not just [a-z0-9]: pure-Bangla
        // (and any non-Latin) items must not all normalise to "" and
        // collapse in dedupe. \p{M} keeps Bangla vowel signs / virama /
        // nukta with their letters; NFC makes composed and decomposed
        // spellings of a word dedupe together. Same rule as vaultNorm in
        // tests/vault-brief.test.js.
        fun norm(s: String): String =
            java.text.Normalizer.normalize(s, java.text.Normalizer.Form.NFC)
                .lowercase(java.util.Locale.ROOT)
                .replace(Regex("[^\\p{L}\\p{M}\\p{N}]+"), " ").trim()

        fun truncate(s: String, max: Int): String =
            if (s.length <= max) s
            else s.substring(0, maxOf(0, max - 1)).trimEnd() + "…"

        // Push with dedupe: exact-normalized duplicates and contained
        // near-dupes collapse; the longer wording wins.
        fun push(list: MutableList<String>, item: String) {
            val value = truncate(item.trim(), maxItemChars)
            if (value.isEmpty()) return
            val normValue = norm(value)
            val tokens = normValue.split(" ").filter { it.isNotEmpty() }.toSet()
            for (i in list.indices) {
                val existing = norm(list[i])
                if (existing == normValue) return
                val existingTokens =
                    existing.split(" ").filter { it.isNotEmpty() }.toSet()
                val smaller = if (tokens.size <= existingTokens.size) tokens else existingTokens
                val larger = if (smaller === tokens) existingTokens else tokens
                val shared = smaller.count { larger.contains(it) }
                val contained = minOf(existing.length, normValue.length) >= 20 &&
                    (existing.contains(normValue) || normValue.contains(existing))
                val nearDupe = smaller.size >= 5 &&
                    shared.toDouble() / smaller.size >= 0.9
                if (contained || nearDupe) {
                    if (normValue.length > existing.length) list[i] = value
                    return
                }
            }
            list.add(value)
        }

        fun extractLinks(value: String): List<String> {
            val found = mutableListOf<String>()
            val seen = mutableSetOf<String>()
            fun add(url: String) {
                var u = url.replace(Regex("[.,;:!?]+$"), "")
                while (u.endsWith(")") &&
                    u.count { it == ')' } > u.count { it == '(' }
                ) u = u.dropLast(1)
                if (Regex("^www\\.", RegexOption.IGNORE_CASE).containsMatchIn(u)) {
                    u = "https://$u"
                }
                if (u.isNotEmpty() && seen.add(u)) found.add(u)
            }
            Regex("\\[[^\\]]*\\]\\((https?://[^)\\s]+)\\)")
                .findAll(value).forEach { add(it.groupValues[1]) } // markdown links
            Regex("https?://[^\\s<>\"']+").findAll(value).forEach { add(it.value) }
            Regex("\\bwww\\.[^\\s<>\"']+").findAll(value).forEach { add(it.value) }
            return found
        }

        fun extractFiles(value: String): List<String> {
            val found = mutableListOf<String>()
            val seen = mutableSetOf<String>()
            fun add(path: String) {
                val v = path.replace(Regex("^[(\"\'`]+|[)\"\'`,;:]+$"), "")
                    .replace(Regex("\\.$"), "")
                if (v.isNotEmpty() && seen.add(v)) found.add(v)
            }
            Regex("`([^`\\n]+)`").findAll(value).forEach { m ->
                val inner = m.groupValues[1].trim()
                if (Regex("[./\\\\]").containsMatchIn(m.groupValues[1]) &&
                    !Regex("\\s").containsMatchIn(inner)
                ) add(inner)
            }
            val ext = "js|ts|tsx|jsx|mjs|py|kt|kts|java|c|cpp|h|html|css|json|md|" +
                "txt|pdf|png|jpe?g|webp|svg|gif|apk|zip|gradle|xml|ya?ml|toml|" +
                "sh|bat|exe|dmg|appimage|mp4|mp3|wav"
            Regex(
                "(?:[A-Za-z]:\\\\[^\\s\"']+|(?:\\.{1,2}/)?(?:[\\w.-]+/)+[\\w.-]+|" +
                    "[\\w][\\w.-]*\\.(?:$ext))\\b",
                RegexOption.IGNORE_CASE
            ).findAll(value).forEach { m ->
                if (!Regex("^\\d+\\.\\d+$").matches(m.value)) add(m.value)
            }
            return found
        }

        fun trimTo(list: MutableList<String>, limit: Int) {
            while (list.size > limit) list.removeAt(list.lastIndex)
        }

        var goal = ""
        val decisions = mutableListOf<String>()
        val files = mutableListOf<String>()
        val links = extractLinks(redacted)
            .take(limits.getValue("links")).toMutableList()
        val nextSteps = mutableListOf<String>()
        val blockers = mutableListOf<String>()
        val questions = mutableListOf<String>()
        val sectionLists = mapOf(
            "decisions" to decisions, "files" to files, "links" to links,
            "nextSteps" to nextSteps, "blockers" to blockers,
            "questions" to questions
        )

        val noLinks = redacted
            .replace(Regex("https?://[^\\s<>\"']+"), " ")
            .replace(Regex("\\bwww\\.[^\\s<>\"']+"), " ")
        extractFiles(noLinks).forEach { push(files, it) }
        trimTo(files, limits.getValue("files"))

        val checkboxRe = Regex("^\\s*[-*]\\s*\\[([ xX])\\]\\s*(.+)$")
        val labelRe = Regex("^([A-Za-z][A-Za-z /()_-]{1,48}?)\\s*:\\s*(.*)$")
        val undecidedRe = Regex(
            "\\b(not|never|undecided|haven'?t|hasn'?t)\\b[^.]{0,24}" +
                "\\b(decided|decision|approved|confirmed|chosen)\\b",
            RegexOption.IGNORE_CASE
        )
        val noBlockersRe = Regex(
            "^\\s*(no|none|nothing)\\b[^.]{0,16}\\b(blockers?|blocked|issues?)\\b",
            RegexOption.IGNORE_CASE
        )
        val resolvedRe = Regex(
            "\\b(fixed|resolved|unblocked|no longer blocked|now works)\\b",
            RegexOption.IGNORE_CASE
        )
        val strongBlockerRe = Regex(
            "\\b(blocked|blocker|stuck|waiting (?:on|for))\\b",
            RegexOption.IGNORE_CASE
        )
        val weakBlockerRe = Regex(
            "\\b(cannot|can'?t|can not|fails?|failing|failure|error|crashes?|" +
                "broken|doesn'?t work|not working)\\b",
            RegexOption.IGNORE_CASE
        )
        val decisionRe = Regex(
            "\\b(decided|decision|agreed|approved|confirmed|chosen|chose|" +
                "selected|will use|done|completed|finished)\\b",
            RegexOption.IGNORE_CASE
        )
        val nextStepRes = listOf(
            Regex("^(next|todo|to do|action)\\b", RegexOption.IGNORE_CASE),
            Regex(
                "\\b(next steps?|todo|to-do|pending|need to|needs to|must|should)\\b",
                RegexOption.IGNORE_CASE
            ),
            Regex(
                "\\bwill (?:add|fix|build|test|write|send|check|update|create|" +
                    "implement|deploy|review)\\b",
                RegexOption.IGNORE_CASE
            ),
            Regex(
                "^(add|fix|build|test|write|send|check|update|create|implement|" +
                    "review|deploy|install|run|please)\\b",
                RegexOption.IGNORE_CASE
            )
        )

        val seenClassified = mutableSetOf<String>()
        val goalCandidates = mutableListOf<String>()

        for (rawLine in redacted.split(Regex("\\n+"))) {
            val checkbox = checkboxRe.find(rawLine)
            val line = cleanLine(checkbox?.groupValues?.get(2) ?: rawLine)
            if (line.isEmpty() || headings.contains(norm(line))) continue
            if (Regex("^-{3,}$").matches(line)) continue

            // Explicit "Label: value" (only labels we know).
            val labelMatch = labelRe.find(line)
            val label = labelMatch?.groupValues?.get(1)?.trim()
                ?.lowercase(java.util.Locale.ROOT)
            val section = label?.let { labelMap[it] }
            if (section != null) {
                val value = labelMatch?.groupValues?.get(2)?.trim().orEmpty()
                if (value.isEmpty()) continue // unfilled template field
                when (section) {
                    "goal" -> if (goal.isEmpty()) goal = truncate(value, maxItemChars)
                    "files", "links" -> value.split(Regex("[,;]"))
                        .map { it.trim() }.filter { it.isNotEmpty() }
                        .forEach { v ->
                            if (!Regex("^https?:", RegexOption.IGNORE_CASE)
                                    .containsMatchIn(v)
                            ) push(files, v)
                        }
                    "context" -> Unit // full context only, never classified
                    else -> push(sectionLists.getValue(section), value)
                }
                continue
            }
            if (labelMatch != null && labelMatch.groupValues[2].trim().isEmpty()) {
                continue // any empty "Label:" line
            }

            val normLine = norm(line)
            if (seenClassified.contains(normLine)) continue

            var target: String? = null
            when {
                checkbox != null -> target =
                    if (checkbox.groupValues[1]
                            .lowercase(java.util.Locale.ROOT) == "x"
                    ) "decisions" else "nextSteps"
                undecidedRe.containsMatchIn(line) ||
                    Regex("\\bundecided\\b", RegexOption.IGNORE_CASE)
                        .containsMatchIn(line) -> target = "questions"
                noBlockersRe.containsMatchIn(line) -> target = null
                resolvedRe.containsMatchIn(line) -> target = "decisions"
                strongBlockerRe.containsMatchIn(line) -> target = "blockers"
                Regex("\\?\\s*$").containsMatchIn(line) ||
                    Regex("\\bopen questions?\\b", RegexOption.IGNORE_CASE)
                        .containsMatchIn(line) -> target = "questions"
                weakBlockerRe.containsMatchIn(line) -> target = "blockers"
                decisionRe.containsMatchIn(line) -> target = "decisions"
                nextStepRes.any { it.containsMatchIn(line) } -> target = "nextSteps"
            }

            if (target != null) {
                seenClassified.add(normLine)
                push(sectionLists.getValue(target), line)
            } else if (line.length >= 12 &&
                !Regex(
                    "^(hi|hello|hey|thanks|thank you|ok|okay)\\b",
                    RegexOption.IGNORE_CASE
                ).containsMatchIn(line)
            ) {
                goalCandidates.add(line)
            }
        }

        if (goal.isEmpty() && goalCandidates.isNotEmpty()) {
            goal = truncate(goalCandidates[0], maxItemChars)
        }
        sectionLists.forEach { (key, list) -> trimTo(list, limits.getValue(key)) }

        fun render(
            goalValue: String,
            decisionsValue: List<String>,
            filesValue: List<String>,
            linksValue: List<String>,
            nextStepsValue: List<String>,
            blockersValue: List<String>,
            questionsValue: List<String>,
            context: String?
        ): String {
            val lines = mutableListOf<String>()
            fun addSection(title: String, items: List<String>, placeholder: String) {
                lines.add(title)
                if (items.isEmpty()) lines.add(placeholder)
                else items.forEach { lines.add("- $it") }
                lines.add("")
            }
            lines.add("CONTEXT TRANSFER BRIEF")
            lines.add("")
            lines.add("GOAL / TOPIC:")
            lines.add(goalValue.ifEmpty { "(write the goal)" })
            lines.add("")
            addSection("KEY DECISIONS:", decisionsValue, "- (add decisions)")
            addSection("FILES:", filesValue, "- (none found)")
            addSection("LINKS:", linksValue, "- (none found)")
            addSection("NEXT STEPS:", nextStepsValue, "- (add next steps)")
            addSection("BLOCKERS:", blockersValue, "- (none noted)")
            // Last section: no trailing blank line unless context follows.
            lines.add("OPEN QUESTIONS:")
            if (questionsValue.isEmpty()) lines.add("- (none noted)")
            else questionsValue.forEach { lines.add("- $it") }
            if (context != null) {
                lines.add("")
                lines.add("FULL CONTEXT:")
                lines.add(context)
            }
            return lines.joinToString("\n")
        }

        var brief = render(
            goal, decisions, files, links, nextSteps, blockers, questions, clean
        )
        if (brief.length <= maxChars) return brief

        if (clean.isNotEmpty()) { // 1) trim full context first
            val overhead = render(
                goal, decisions, files, links, nextSteps, blockers, questions, ""
            ).length
            val marker = "\n[Full context truncated to fit $maxChars " +
                "characters — original was ${clean.length} characters.]"
            val room = maxChars - overhead - marker.length
            if (room > 0) {
                return render(
                    goal, decisions, files, links, nextSteps, blockers, questions,
                    clean.substring(0, room).trimEnd() + marker
                )
            }
            brief = render(
                goal, decisions, files, links, nextSteps, blockers, questions, null
            ) // 2) drop context entirely
            if (brief.length <= maxChars) return brief
        }

        // 3) drop bullets, longest sections first (ties keep this order)
        var dataGoal = goal
        val dataDecisions = decisions.toMutableList()
        val dataFiles = files.toMutableList()
        val dataLinks = links.toMutableList()
        val dataNextSteps = nextSteps.toMutableList()
        val dataBlockers = blockers.toMutableList()
        val dataQuestions = questions.toMutableList()
        val dataByKey = mapOf(
            "questions" to dataQuestions, "blockers" to dataBlockers,
            "nextSteps" to dataNextSteps, "decisions" to dataDecisions,
            "links" to dataLinks, "files" to dataFiles
        )
        val order = listOf(
            "questions", "blockers", "nextSteps", "decisions", "links", "files"
        )
        while (brief.length > maxChars) {
            val key = order.filter { dataByKey.getValue(it).isNotEmpty() }
                .maxByOrNull { dataByKey.getValue(it).size } ?: break
            val list = dataByKey.getValue(key)
            list.removeAt(list.lastIndex)
            brief = render(
                dataGoal, dataDecisions, dataFiles, dataLinks,
                dataNextSteps, dataBlockers, dataQuestions, null
            )
        }
        if (brief.length > maxChars) { // 4) last resort: shrink goal
            dataGoal = truncate(
                dataGoal,
                maxOf(40, dataGoal.length - (brief.length - maxChars))
            )
            brief = render(
                dataGoal, dataDecisions, dataFiles, dataLinks,
                dataNextSteps, dataBlockers, dataQuestions, null
            )
        }
        return if (brief.length <= maxChars) brief
        else brief.substring(0, maxChars - 1) + "…"
    }


    // ---- prompt library + snippets (local CRUD, copy to clipboard) ----
    /**
     * Copy a prompt, asking for each {{variable}} first (Wave3).
     * Last-used values are remembered on this device only, and
     * secret-looking answers are used for this copy but never stored.
     * Cancelling any variable cancels the whole copy.
     */
    private fun copyPrompt(
        prompt: PromptStore.Prompt,
        onDone: (() -> Unit)? = null
    ) {
        val variables = Wave3.promptVariables(prompt.body)
        if (variables.isEmpty()) {
            finishCopyPrompt(prompt, prompt.body)
            onDone?.invoke()
            return
        }
        val memory = PromptStore.varMemory(this).toMutableMap()
        val values = mutableMapOf<String, String>()
        fun fillNext(index: Int) {
            if (index >= variables.size) {
                PromptStore.saveVarMemory(this, memory)
                finishCopyPrompt(
                    prompt, Wave3.fillVariables(prompt.body, values)
                )
                onDone?.invoke()
                return
            }
            val name = variables[index]
            val input = EditText(this).apply {
                hint = name
                contentDescription = "Fill in $name for ${prompt.title}"
                isSingleLine = true
                minHeight = dp(48)
                textSize = fs(16f)
                memory[name]?.let {
                    setText(it)
                    setSelection(it.length)
                }
            }
            AlertDialog.Builder(this)
                .setTitle("Fill in {{$name}}")
                .setMessage(
                    "For “${prompt.title}” (${index + 1} of " +
                        "${variables.size}). Remembered on this device " +
                        "only — never enter a password or key here."
                )
                .setView(input)
                .setPositiveButton("Next") { _, _ ->
                    val answer = input.text.toString()
                    values[name] = answer
                    if (answer.isNotEmpty() &&
                        !Wave3.looksSecret(answer)
                    ) {
                        memory[name] = answer.take(200)
                    }
                    fillNext(index + 1)
                }
                .setNegativeButton("Cancel copy") { _, _ ->
                    Toast.makeText(
                        this, "Copy cancelled", Toast.LENGTH_SHORT
                    ).show()
                }
                .show()
        }
        fillNext(0)
    }

    private fun finishCopyPrompt(prompt: PromptStore.Prompt, text: String) {
        val clipboard =
            getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
        clipboard.setPrimaryClip(ClipData.newPlainText(prompt.title, text))
        PromptStore.recordUse(this, prompt.id)
        ProfileStore.checklistFlag(this, "prompt")
        Toast.makeText(
            this,
            "Prompt copied. Tap ☰, switch profile, and paste.",
            Toast.LENGTH_LONG
        ).show()
    }

    private fun showPromptLibrary() {
        var query = ""
        var sortMode = PromptStore.sortMode(this)
        var favoritesOnly = false
        val listContainer = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
        }
        lateinit var rebuild: () -> Unit
        rebuild = {
            listContainer.removeAllViews()
            val searched = PromptStore.search(
                PromptStore.load(this), query
            )
            // Searching ranks by relevance; browsing uses the chosen
            // sort (favorites first in every mode).
            val filtered = if (favoritesOnly) {
                searched.filter { it.favorite }
            } else {
                searched
            }
            val prompts = if (query.isBlank()) {
                PromptStore.sorted(filtered, sortMode)
            } else {
                filtered // relevance order from ranked search
            }
            if (prompts.isEmpty()) {
                listContainer.addView(TextView(this).apply {
                    textSize = fs(15f)
                    setPadding(0, 16, 0, 16)
                    text = when {
                        favoritesOnly && query.isBlank() ->
                            "No favorite prompts yet.\nTap ☆ on a " +
                                "prompt to star it — favorites stay on " +
                                "top in every sort."
                        query.isBlank() ->
                            "No prompts yet.\n\nSave reusable prompts " +
                                "and snippets here — e.g. a study prompt, " +
                                "a coding brief, a writing template — " +
                                "then copy one and paste it into any " +
                                "profile. Use {{variable}} placeholders " +
                                "and Copy will ask you to fill each one. " +
                                "Stored locally only. Never save a " +
                                "password as a prompt."
                        else ->
                            "No prompts match “${query.trim()}”. " +
                                "Every word must match — try fewer words."
                    }
                    contentDescription = text.toString()
                })
            }
            prompts.forEach { prompt ->
                val meta = buildString {
                    if (prompt.favorite) append("★ favorite · ")
                    if (prompt.pinned) append("📌 pinned · ")
                    prompt.tagList().forEach { append("#$it · ") }
                    append("used ${prompt.useCount}×")
                    val variables = Wave3.promptVariables(prompt.body)
                    if (variables.isNotEmpty()) {
                        append(" · variables: ")
                        append(variables.joinToString(" ") { "{{$it}}" })
                    }
                }
                listContainer.addView(TextView(this).apply {
                    text = "${if (prompt.favorite) "★ " else ""}" +
                        "${prompt.title}\n$meta\n${prompt.preview()}"
                    textSize = fs(15f)
                    setPadding(0, 20, 0, 8)
                    contentDescription =
                        "Prompt ${prompt.title}. $meta. ${prompt.preview(80)}"
                    ViewCompat.setAccessibilityHeading(this, true)
                })
                val actions = LinearLayout(this).apply {
                    orientation = LinearLayout.HORIZONTAL
                }
                fun actionButton(
                    label: String, description: String, action: () -> Unit
                ) {
                    actions.addView(Button(this).apply {
                        matteButton(primary = label == "Copy", accent = accent())
                        text = label
                        textSize = fs(14f)
                        contentDescription = description
                        layoutParams = LinearLayout.LayoutParams(
                            0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f
                        ).apply { rightMargin = dp(6) }
                        setOnClickListener { action() }
                    })
                }
                actionButton("Copy", "Copy prompt ${prompt.title}") {
                    copyPrompt(prompt) { rebuild() }
                }
                actionButton(
                    if (prompt.favorite) "★" else "☆",
                    "${if (prompt.favorite) {
                        "Remove favorite"
                    } else {
                        "Add favorite"
                    }} prompt ${prompt.title}"
                ) {
                    PromptStore.setFavorite(
                        this, prompt.id, !prompt.favorite
                    )
                    rebuild()
                }
                actionButton(
                    if (prompt.pinned) "Unpin" else "Pin",
                    "${if (prompt.pinned) "Unpin" else "Pin"} prompt ${prompt.title}"
                ) {
                    PromptStore.setPinned(this, prompt.id, !prompt.pinned)
                    rebuild()
                }
                actionButton(
                    "Duplicate", "Duplicate prompt ${prompt.title}"
                ) {
                    val ok = PromptStore.duplicate(this, prompt.id)
                    Toast.makeText(
                        this,
                        if (ok) {
                            "Prompt duplicated"
                        } else {
                            "Prompt library is full — delete one first"
                        },
                        Toast.LENGTH_SHORT
                    ).show()
                    rebuild()
                }
                actionButton("Edit", "Edit prompt ${prompt.title}") {
                    promptEditDialog(prompt) { rebuild() }
                }
                actionButton("Delete", "Delete prompt ${prompt.title}") {
                    AlertDialog.Builder(this)
                        .setTitle("Delete prompt?")
                        .setMessage("Delete “${prompt.title}” from this device?")
                        .setPositiveButton("Delete") { _, _ ->
                            PromptStore.delete(this, prompt.id)
                            rebuild()
                        }
                        .setNegativeButton("Cancel", null)
                        .show()
                }
                listContainer.addView(actions)
            }
        }
        val searchInput = EditText(this).apply {
            hint = "Search prompts or #tag…"
            contentDescription = "Search prompt library"
            isSingleLine = true
            minHeight = dp(48)
            textSize = fs(16f)
            addTextChangedListener(object : TextWatcher {
                override fun beforeTextChanged(
                    s: CharSequence?, start: Int, count: Int, after: Int
                ) {}
                override fun onTextChanged(
                    s: CharSequence?, start: Int, before: Int, count: Int
                ) {}
                override fun afterTextChanged(s: Editable?) {
                    query = s?.toString().orEmpty()
                    rebuild()
                }
            })
        }
        val container = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(48, 24, 48, 0)
            addView(TextView(this@MainActivity).apply {
                text = "Reusable prompts/snippets, local only. Copy one, " +
                    "switch with ☰, paste into any account. " +
                    "{{variable}} values are remembered on this device " +
                    "only (never secret-looking ones). Included in " +
                    "backup export — never save passwords here."
                textSize = fs(14f)
            })
            addView(searchInput)
            addView(TextView(this@MainActivity).apply {
                text = "Sort library (★ favorites stay on top)"
                setPadding(0, 16, 0, 0)
            })
            addView(Spinner(this@MainActivity).apply {
                contentDescription = "Sort prompt library"
                minHeight = dp(48)
                adapter = ArrayAdapter(
                    this@MainActivity,
                    android.R.layout.simple_spinner_dropdown_item,
                    arrayOf(
                        "Recently used", "Most copied",
                        "Newest first", "Title A–Z"
                    )
                )
                setSelection(
                    PromptStore.sortModes.indexOf(sortMode)
                        .coerceAtLeast(0)
                )
                onItemSelectedListener =
                    object : AdapterView.OnItemSelectedListener {
                        override fun onItemSelected(
                            parent: AdapterView<*>?, v: View?,
                            pos: Int, id: Long
                        ) {
                            sortMode = PromptStore.sortModes[pos]
                            PromptStore.setSortMode(
                                this@MainActivity, sortMode
                            )
                            rebuild()
                        }
                        override fun onNothingSelected(
                            parent: AdapterView<*>?
                        ) {}
                    }
            })
            addView(Button(this@MainActivity).apply {
                matteButton()
                text = "☆ Favorites only"
                textSize = fs(15f)
                contentDescription =
                    "Show favorite prompts only. Tap again to show all."
                setOnClickListener {
                    favoritesOnly = !favoritesOnly
                    text = if (favoritesOnly) {
                        "★ Favorites only (on)"
                    } else {
                        "☆ Favorites only"
                    }
                    contentDescription = if (favoritesOnly) {
                        "Showing favorite prompts only. " +
                            "Tap to show all prompts."
                    } else {
                        "Show favorite prompts only. " +
                            "Tap again to show all."
                    }
                    rebuild()
                }
            })
            addView(Button(this@MainActivity).apply {
                matteButton(primary = true, accent = accent())
                text = "+ Add prompt"
                textSize = fs(15f)
                contentDescription = "Add a new prompt"
                setOnClickListener { promptEditDialog(null) { rebuild() } }
            })
            addView(Button(this@MainActivity).apply {
                matteButton()
                text = "Export prompt pack JSON"
                textSize = fs(15f)
                contentDescription =
                    "Export the prompt library as a shareable prompt pack file"
                setOnClickListener { confirmExportPromptPack() }
            })
            addView(Button(this@MainActivity).apply {
                matteButton()
                text = "Import prompt pack…"
                textSize = fs(15f)
                contentDescription =
                    "Import a prompt pack file; existing prompts are kept"
                setOnClickListener {
                    pendingPromptRebuild = { rebuild() }
                    importPromptPackFromFile()
                }
            })
            addView(listContainer)
        }
        rebuild()
        AlertDialog.Builder(this)
            .setTitle("Prompt library")
            .setView(ScrollView(this).apply { addView(container) })
            .setNegativeButton("Close", null)
            .show()
    }

    private fun promptEditDialog(
        existing: PromptStore.Prompt?,
        onSaved: () -> Unit
    ) {
        val (titleLabel, titleInput) = labelledInput(
            "Title", "e.g. Study: explain simply",
            existing?.title.orEmpty(), "Prompt title"
        )
        val (tagsLabel, tagsInput) = labelledInput(
            "Tags (optional, comma separated)", "e.g. study, coding",
            existing?.tags.orEmpty(), "Prompt tags, comma separated, optional"
        )
        val bodyInput = EditText(this).apply {
            hint = "Prompt text…"
            contentDescription = "Prompt text"
            minLines = 6
            gravity = Gravity.TOP
            textSize = fs(16f)
            if (existing != null) {
                setText(existing.body)
                setSelection(existing.body.length)
            }
        }
        val pinnedBox = CheckBox(this).apply {
            text = "Pin to top"
            contentDescription = "Pin prompt to top"
            isChecked = existing?.pinned ?: false
            minHeight = dp(48)
        }
        val favoriteBox = CheckBox(this).apply {
            text = "★ Favorite (stays on top in every sort)"
            contentDescription = "Favorite prompt"
            isChecked = existing?.favorite ?: false
            minHeight = dp(48)
        }
        val container = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(48, 24, 48, 0)
            addView(titleLabel); addView(titleInput)
            addView(TextView(this@MainActivity).apply {
                text = "Prompt text"
                setPadding(0, 20, 0, 0)
            })
            addView(bodyInput)
            addView(tagsLabel); addView(tagsInput)
            addView(favoriteBox)
            addView(pinnedBox)
        }
        AlertDialog.Builder(this)
            .setTitle(if (existing == null) "Add prompt" else "Edit prompt")
            .setView(ScrollView(this).apply { addView(container) })
            .setPositiveButton("Save") { _, _ ->
                val body = bodyInput.text.toString()
                if (body.isBlank()) {
                    Toast.makeText(
                        this, "Prompt text cannot be empty", Toast.LENGTH_SHORT
                    ).show()
                    return@setPositiveButton
                }
                val saved = PromptStore.upsert(
                    this,
                    existing?.id,
                    titleInput.text.toString(),
                    body,
                    tagsInput.text.toString(),
                    pinnedBox.isChecked,
                    favoriteBox.isChecked
                )
                if (saved == null) {
                    Toast.makeText(
                        this,
                        "Prompt library is full (${PromptStore.MAX_PROMPTS})",
                        Toast.LENGTH_LONG
                    ).show()
                } else {
                    ProfileStore.checklistFlag(this, "prompt")
                    Toast.makeText(this, "Prompt saved locally", Toast.LENGTH_SHORT)
                        .show()
                    onSaved()
                }
            }
            .setNegativeButton("Cancel", null)
            .show()
    }

    // ---- home-screen pin, health, local stats ----
    private fun pinProfileToHome(p: ProfileStore.Profile) {
        if (AppShortcuts.requestPin(this, p)) {
            Toast.makeText(
                this,
                "Follow the launcher prompt to add “${p.name}” to your home screen",
                Toast.LENGTH_LONG
            ).show()
        } else {
            Toast.makeText(
                this,
                "This launcher does not support pinned shortcuts. " +
                    "Long-press the app icon for top-profile shortcuts, " +
                    "or add the Multi AI Switcher widget.",
                Toast.LENGTH_LONG
            ).show()
        }
    }

    private fun showProfileHealth(p: ProfileStore.Profile) {
        val created = if (p.createdAt > 0L) {
            java.text.SimpleDateFormat("yyyy-MM-dd", java.util.Locale.US)
                .format(java.util.Date(p.createdAt))
        } else {
            "before health tracking"
        }
        AlertDialog.Builder(this)
            .setTitle("${p.name} — health")
            .setMessage(
                "Service: ${p.service}" +
                    (if (p.favorite) " · ★ favorite" else "") + "\n" +
                    "Health: ${ProfileStore.healthLabel(p)}\n" +
                    "${ProfileStore.lastOpenedLabel(p)}\n" +
                    "${ProfileStore.sessionAgeLabel(p)}\n" +
                    "Opened ${p.openCount} time(s) · profile since $created\n" +
                    "Streak: ${ProfileStore.liveStreak(p)} day(s) current · " +
                    "${p.bestStreak} day(s) best\n" +
                    (if (p.note.isNotBlank()) {
                        "Note: ${p.note.trim()}\n"
                    } else {
                        ""
                    }) + "\n" +
                    "Health is only a local reminder from open/session " +
                    "times. This app cannot see whether you are logged " +
                    "in — open the profile to check on the official site."
            )
            .setPositiveButton("Open profile") { _, _ -> openProfile(p) }
            .setNegativeButton("Close", null)
            .show()
    }

    private fun showHealth() {
        val profiles = ProfileStore.loadProfiles(this)
            .sortedByDescending { ProfileStore.healthLevel(it) }
        if (profiles.isEmpty()) {
            Toast.makeText(this, "No profiles yet", Toast.LENGTH_SHORT).show()
            return
        }
        val labels = profiles.map { p ->
            val mark = when (ProfileStore.healthLevel(p)) {
                2 -> "⚠ "
                1 -> "◐ "
                else -> "● "
            }
            "$mark${p.name} — ${ProfileStore.healthLabel(p)}"
        }.toTypedArray()
        AlertDialog.Builder(this)
            .setTitle("Profile health (tap to open)")
            .setItems(labels) { _, which -> openProfile(profiles[which]) }
            .setNegativeButton("Close", null)
            .show()
    }

    private fun showStats() {
        val profiles = ProfileStore.loadProfiles(this)
        val prompts = PromptStore.load(this)
        val byService = profiles.groupingBy { it.service }.eachCount()
        val mostOpened = profiles.maxByOrNull { it.openCount }
        val vaultChars = ProfileStore.vaultNote(this).length +
            ProfileStore.vaultBrief(this).length
        val statsText = buildString {
            appendLine("All stats are local metadata only — no account,")
            appendLine("password, cookie or session data is ever read.")
            appendLine()
            appendLine("Profiles: ${profiles.size} / ${ProfileStore.MAX_PROFILES}")
            ProfileStore.services.keys.forEach { service ->
                appendLine("  $service: ${byService[service] ?: 0}")
            }
            appendLine("Groups: ${ProfileStore.allGroups(profiles).size} · " +
                "Tags: ${ProfileStore.allTags(profiles).size} · " +
                "★ Favorites: ${profiles.count { it.favorite }} · " +
                "Notes: ${profiles.count { it.note.isNotBlank() }}")
            appendLine("Total opens: ${profiles.sumOf { it.openCount }}")
            // Wave3 insights from per-day counts (recorded from this
            // version on; older days are absent, never guessed).
            val perDay = ProfileStore.perDayStats(this@MainActivity)
            val insights = Wave3.statsInsights(
                perDay, ProfileStore.last14DayKeys()
            )
            appendLine(
                "Opens today: " +
                    "${perDay[ProfileStore.todayKey()]?.opens ?: 0} · " +
                    "last 7 days: ${insights.last7} " +
                    "(previous 7: ${insights.prev7}, " +
                    "${if (insights.deltaPct >= 0) "+" else ""}" +
                    "${insights.deltaPct}%)"
            )
            appendLine(
                "Best day: " +
                    (insights.bestDayKey?.let {
                        "$it (${insights.bestDayOpens} opens)"
                    } ?: "no daily counts yet — open a profile first") +
                    " · avg ${insights.avgPerActiveDay}/active day · " +
                    "switch rate ${insights.switchRate}% " +
                    "(${insights.totalSwitches} switches)"
            )
            appendLine(
                "🔥 Usage streak: ${ProfileStore.currentStreak(this@MainActivity)} " +
                    "day(s) current · " +
                    "${ProfileStore.bestStreak(this@MainActivity)} day(s) best"
            )
            appendLine(
                "Active days: ${ProfileStore.activeDays(this@MainActivity, 7)} " +
                    "of last 7 · " +
                    "${ProfileStore.activeDays(this@MainActivity, 30)} of last 30"
            )
            profiles.filter { it.openCount > 0 || it.favorite }
                .sortedByDescending { it.openCount }
                .forEach { profile ->
                    appendLine(
                        "  ${if (profile.favorite) "★ " else ""}" +
                            "${profile.name}: ${profile.openCount} open(s), " +
                            "streak ${ProfileStore.liveStreak(profile)}d " +
                            "(best ${profile.bestStreak}d)"
                    )
                }
            if (mostOpened != null && mostOpened.openCount > 0) {
                appendLine("Most opened: ${mostOpened.name} " +
                    "(${mostOpened.openCount}×)")
            }
            appendLine("Never opened: " +
                "${profiles.count { it.lastOpenedAt <= 0L }}")
            appendLine("Needing attention: " +
                "${ProfileStore.attentionProfiles(profiles).size} " +
                "(stale session / 30+ days unopened)")
            appendLine()
            appendLine("Prompt library: ${prompts.size} prompt(s), " +
                "${prompts.count { it.favorite }} favorite, " +
                "${prompts.count { it.pinned }} pinned, " +
                "copied ${prompts.sumOf { it.useCount }} time(s)")
            val briefs = ProfileStore.savedBriefs(this@MainActivity)
            appendLine("Context Vault: $vaultChars character(s) saved · " +
                "${briefs.size} saved brief(s), " +
                "${briefs.count { it.pinned }} pinned")
            appendLine()
            appendLine("Display: font " +
                ProfileStore.fontScaleNames[ProfileStore.fontScaleIndex(this@MainActivity)] +
                ", compact rows " +
                if (ProfileStore.compactMode(this@MainActivity)) "on" else "off")
            appendLine(CrashSafeStore.statusLabel(this@MainActivity))
            appendLine()
            appendLine("Home screen: long-press the app icon for vault, " +
                "prompt and favorite/top-profile shortcuts; add the widget " +
                "(setup: favorites, recent, or exact profiles) for one-tap " +
                "switching; pin any profile from its ⋯ menu.")
            appendLine("Gesture: swipe from the left edge to open the " +
                "switcher; swipe left on the drawer to close it.")
        }
        val body = TextView(this).apply {
            text = statsText
            textSize = fs(15f)
            setPadding(48, 24, 48, 24)
            setTextIsSelectable(true)
            contentDescription = "Local stats. $statsText"
        }
        AlertDialog.Builder(this)
            .setTitle("Stats & health")
            .setView(ScrollView(this).apply { addView(body) })
            .setPositiveButton("Profile health") { _, _ -> showHealth() }
            .setNeutralButton("Export stats CSV") { _, _ ->
                exportStatsCsvToFile()
            }
            .setNegativeButton("Close", null)
            .show()
    }

    /** Counts-only stats CSV (date,opens,switches) via system picker. */
    @Suppress("DEPRECATION")
    private fun exportStatsCsvToFile() {
        if (ProfileStore.perDayStats(this).isEmpty()) {
            Toast.makeText(
                this,
                "No daily counts yet — open a profile first",
                Toast.LENGTH_LONG
            ).show()
            return
        }
        val intent = Intent(Intent.ACTION_CREATE_DOCUMENT).apply {
            addCategory(Intent.CATEGORY_OPENABLE)
            type = "text/csv"
            putExtra(Intent.EXTRA_TITLE, "multi-ai-switcher-stats.csv")
        }
        try {
            startActivityForResult(intent, REQUEST_STATS_CSV)
        } catch (e: Exception) {
            Toast.makeText(
                this, "No file app available for export",
                Toast.LENGTH_LONG
            ).show()
        }
    }

    private fun writeStatsCsv(uri: Uri) {
        try {
            val stream = contentResolver.openOutputStream(uri, "wt")
                ?: throw IllegalStateException("Cannot open file")
            stream.use {
                it.write(
                    Wave3.statsCsv(ProfileStore.perDayStats(this))
                        .toByteArray(Charsets.UTF_8)
                )
            }
            Toast.makeText(
                this,
                "Stats CSV exported (dates and counts only)",
                Toast.LENGTH_LONG
            ).show()
        } catch (e: Exception) {
            Toast.makeText(
                this, "Export failed: ${e.message}", Toast.LENGTH_LONG
            ).show()
        }
    }

    /** Share the saved vault as Markdown (warn first: raw note included). */
    private fun confirmShareVaultMarkdown() {
        val hasVault = ProfileStore.vaultNote(this).isNotBlank() ||
            ProfileStore.vaultBrief(this).isNotBlank() ||
            ProfileStore.savedBriefs(this).isNotEmpty()
        if (!hasVault) {
            Toast.makeText(
                this,
                "Save the vault locally first, then share it as Markdown",
                Toast.LENGTH_LONG
            ).show()
            return
        }
        AlertDialog.Builder(this)
            .setTitle("Share vault as Markdown?")
            .setMessage(
                "The Markdown file contains your saved transfer brief, " +
                    "saved note and saved briefs exactly as written. " +
                    "Anyone you share it with can read them. It " +
                    "contains no passwords, PIN, cookies or logins " +
                    "from this app."
            )
            .setPositiveButton("Share Markdown") { _, _ ->
                val intent = Intent(Intent.ACTION_SEND).apply {
                    type = "text/markdown"
                    putExtra(Intent.EXTRA_SUBJECT, "Context Vault (Markdown)")
                    putExtra(
                        Intent.EXTRA_TEXT,
                        ProfileStore.vaultMarkdown(this@MainActivity)
                    )
                }
                try {
                    startActivity(
                        Intent.createChooser(intent, "Share vault Markdown")
                    )
                } catch (e: Exception) {
                    Toast.makeText(
                        this, "No app available to share with", Toast.LENGTH_LONG
                    ).show()
                }
            }
            .setNegativeButton("Cancel", null)
            .show()
    }

    // ---- prompt pack export / import via system file picker ----

    private fun confirmExportPromptPack() {
        val count = PromptStore.load(this).size
        if (count == 0) {
            Toast.makeText(
                this, "Library is empty — nothing to pack yet", Toast.LENGTH_LONG
            ).show()
            return
        }
        AlertDialog.Builder(this)
            .setTitle("Export prompt pack?")
            .setMessage(
                "The pack contains your $count saved prompt(s) as readable " +
                    "JSON — anyone with the file can read them. It never " +
                    "contains passwords, profiles or logins."
            )
            .setPositiveButton("Export") { _, _ -> exportPromptPackToFile() }
            .setNegativeButton("Cancel", null)
            .show()
    }

    @Suppress("DEPRECATION")
    private fun exportPromptPackToFile() {
        val intent = Intent(Intent.ACTION_CREATE_DOCUMENT).apply {
            addCategory(Intent.CATEGORY_OPENABLE)
            type = "application/json"
            putExtra(Intent.EXTRA_TITLE, "prompt-pack.json")
        }
        try {
            startActivityForResult(intent, REQUEST_PACK_EXPORT)
        } catch (e: Exception) {
            Toast.makeText(this, "No file app available for export", Toast.LENGTH_LONG)
                .show()
        }
    }

    @Suppress("DEPRECATION")
    private fun importPromptPackFromFile() {
        val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
            addCategory(Intent.CATEGORY_OPENABLE)
            type = "*/*"
            putExtra(
                Intent.EXTRA_MIME_TYPES,
                arrayOf("application/json", "text/plain")
            )
        }
        try {
            startActivityForResult(intent, REQUEST_PACK_IMPORT)
        } catch (e: Exception) {
            pendingPromptRebuild = null
            Toast.makeText(this, "No file app available for import", Toast.LENGTH_LONG)
                .show()
        }
    }

    private fun writePromptPack(uri: Uri) {
        try {
            val stream = contentResolver.openOutputStream(uri, "wt")
                ?: throw IllegalStateException("Cannot open file")
            stream.use {
                it.write(
                    PromptStore.exportPackJson(this)
                        .toByteArray(Charsets.UTF_8)
                )
            }
            Toast.makeText(
                this, "Prompt pack exported", Toast.LENGTH_LONG
            ).show()
        } catch (e: Exception) {
            Toast.makeText(this, "Export failed: ${e.message}", Toast.LENGTH_LONG)
                .show()
        }
    }

    private fun readPromptPack(uri: Uri) {
        try {
            val stream = contentResolver.openInputStream(uri)
                ?: throw IllegalStateException("Cannot open file")
            val raw = stream.use {
                val bytes = it.readBytes()
                if (bytes.size > MAX_PACK_BYTES) {
                    throw IllegalArgumentException("Prompt pack is too large.")
                }
                String(bytes, Charsets.UTF_8)
            }
            val result = PromptStore.importPackJson(this, raw)
            Toast.makeText(
                this,
                "Imported ${result.added} new prompt(s); " +
                    "${result.duplicates} duplicate(s) skipped" +
                    (if (result.skipped > 0) {
                        "; ${result.skipped} invalid/secret-shaped skipped"
                    } else {
                        ""
                    }),
                Toast.LENGTH_LONG
            ).show()
            pendingPromptRebuild?.invoke()
        } catch (e: Exception) {
            Toast.makeText(
                this,
                "Not a valid prompt pack: ${e.message}",
                Toast.LENGTH_LONG
            ).show()
        } finally {
            pendingPromptRebuild = null
        }
    }

    // ---- backup export / import via system file picker + share sheet ----
    private fun confirmExport(share: Boolean) {
        val hasVault = ProfileStore.vaultNote(this).isNotBlank() ||
            ProfileStore.vaultBrief(this).isNotBlank() ||
            ProfileStore.savedBriefs(this).isNotEmpty()
        val promptCount = PromptStore.load(this).size
        AlertDialog.Builder(this)
            .setTitle(if (share) "Share backup?" else "Export backup?")
            .setMessage(
                "The backup contains profile names, services, groups, tags, " +
                    "notes, favorites, pinned, streaks, colours, settings" +
                    (if (hasVault) ", your saved Context Vault" else "") +
                    (if (promptCount > 0) " and $promptCount saved prompt(s)" else "") +
                    ".\n\nIt never contains passwords, the app PIN, cookies or " +
                    "logins. Anyone with the file can read it" +
                    (if (hasVault || promptCount > 0) {
                        ", including the saved vault/prompts"
                    } else {
                        ""
                    }) +
                    " — keep it somewhere private."
            )
            .setPositiveButton(if (share) "Share" else "Export") { _, _ ->
                if (share) shareBackup() else exportBackupToFile()
            }
            .setNegativeButton("Cancel", null)
            .show()
    }

    @Suppress("DEPRECATION")
    private fun exportBackupToFile() {
        val intent = Intent(Intent.ACTION_CREATE_DOCUMENT).apply {
            addCategory(Intent.CATEGORY_OPENABLE)
            type = "application/json"
            putExtra(Intent.EXTRA_TITLE, "multi-ai-switcher-backup.json")
        }
        try {
            startActivityForResult(intent, REQUEST_EXPORT)
        } catch (e: Exception) {
            Toast.makeText(this, "No file app available for export", Toast.LENGTH_LONG).show()
        }
    }

    private fun shareBackup() {
        val intent = Intent(Intent.ACTION_SEND).apply {
            type = "application/json"
            putExtra(Intent.EXTRA_SUBJECT, "Multi AI Switcher backup")
            putExtra(Intent.EXTRA_TEXT, ProfileStore.exportJson(this@MainActivity))
        }
        try {
            startActivity(Intent.createChooser(intent, "Share backup (no passwords inside)"))
            ProfileStore.checklistFlag(this, "backup")
        } catch (e: Exception) {
            Toast.makeText(this, "No app available to share with", Toast.LENGTH_LONG).show()
        }
    }

    @Suppress("DEPRECATION")
    private fun importBackupFromFile() {
        val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
            addCategory(Intent.CATEGORY_OPENABLE)
            type = "*/*"
            putExtra(
                Intent.EXTRA_MIME_TYPES,
                arrayOf("application/json", "text/plain")
            )
        }
        try {
            startActivityForResult(intent, REQUEST_IMPORT)
        } catch (e: Exception) {
            Toast.makeText(this, "No file app available for import", Toast.LENGTH_LONG).show()
        }
    }

    @Deprecated("Deprecated in Java")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        super.onActivityResult(requestCode, resultCode, data)
        if (resultCode != Activity.RESULT_OK) return
        val uri: Uri = data?.data ?: return
        when (requestCode) {
            REQUEST_EXPORT -> writeBackup(uri)
            REQUEST_IMPORT -> readBackup(uri)
            REQUEST_PACK_EXPORT -> writePromptPack(uri)
            REQUEST_PACK_IMPORT -> readPromptPack(uri)
            REQUEST_STATS_CSV -> writeStatsCsv(uri)
        }
    }

    private fun writeBackup(uri: Uri) {
        try {
            val stream = contentResolver.openOutputStream(uri, "wt")
                ?: throw IllegalStateException("Cannot open file")
            stream.use {
                it.write(ProfileStore.exportJson(this).toByteArray(Charsets.UTF_8))
            }
            ProfileStore.checklistFlag(this, "backup")
            Toast.makeText(this, "Backup exported (no passwords inside)", Toast.LENGTH_LONG)
                .show()
        } catch (e: Exception) {
            Toast.makeText(this, "Export failed: ${e.message}", Toast.LENGTH_LONG).show()
        }
    }

    private fun readBackup(uri: Uri) {
        val raw = try {
            val stream = contentResolver.openInputStream(uri)
                ?: throw IllegalStateException("Cannot open file")
            stream.use {
                // Cap size: a real backup is a few KB; refuse huge files.
                val bytes = it.readBytes()
                if (bytes.size > MAX_BACKUP_BYTES) {
                    throw IllegalArgumentException("Backup file is too large.")
                }
                String(bytes, Charsets.UTF_8)
            }
        } catch (e: Exception) {
            Toast.makeText(this, "Import failed: ${e.message}", Toast.LENGTH_LONG).show()
            return
        }
        val preview = try {
            ProfileStore.importJson(this, raw, apply = false)
        } catch (e: Exception) {
            Toast.makeText(
                this,
                "Not a valid Multi AI Switcher backup: ${e.message}",
                Toast.LENGTH_LONG
            ).show()
            return
        }
        pendingImportJson = raw
        AlertDialog.Builder(this)
            .setTitle("Import backup?")
            .setMessage(
                "Replace the current profile list with ${preview.profiles} " +
                    "profile(s) from this file" +
                    (if (preview.skipped > 0) " (${preview.skipped} invalid skipped)" else "") +
                    (if (preview.hasVault) ", including its saved Context Vault" else "") +
                    (if (preview.prompts > 0) {
                        " and ${preview.prompts} prompt(s) (replacing the " +
                            "current prompt library)"
                    } else {
                        ""
                    }) +
                    (if (preview.briefs > 0) {
                        " and ${preview.briefs} saved brief(s) " +
                            "(replacing the current saved briefs)"
                    } else {
                        ""
                    }) +
                    "?\n\nLogins are not in the backup: each profile keeps the " +
                    "session already on this device for its slot, otherwise you " +
                    "log in again on the official site. Your app PIN is unchanged."
            )
            .setPositiveButton("Import") { _, _ ->
                val json = pendingImportJson
                pendingImportJson = null
                if (json != null) {
                    try {
                        val languageBefore = ProfileStore.language(this)
                        val result = ProfileStore.importJson(this, json, apply = true)
                        activeFilter = "All"
                        searchQuery = ""
                        if (ProfileStore.language(this) != languageBefore) {
                            ProfilesWidgetProvider.updateAll(this)
                            recreate()
                        } else {
                            render()
                        }
                        Toast.makeText(
                            this,
                            "Imported ${result.profiles} profile(s)",
                            Toast.LENGTH_LONG
                        ).show()
                    } catch (e: Exception) {
                        Toast.makeText(
                            this, "Import failed: ${e.message}", Toast.LENGTH_LONG
                        ).show()
                    }
                }
            }
            .setNegativeButton("Cancel") { _, _ -> pendingImportJson = null }
            .show()
    }

    private fun showSettings() {
        val hasPin = pinHash() != null
        var chosenAccent = ProfileStore.accentIndex(this)
        val accentNames = MatteTheme.accentNames.toTypedArray()
        val accentPreview = TextView(this).apply {
            textSize = 16f
            setPadding(0, 8, 0, 8)
        }
        fun refreshAccentPreview() {
            accentPreview.text = "●  ${MatteTheme.accentName(chosenAccent)}"
            accentPreview.setTextColor(MatteTheme.accentColor(chosenAccent))
            accentPreview.contentDescription =
                "Selected accent: ${MatteTheme.accentName(chosenAccent)}"
        }
        refreshAccentPreview()
        val confirmClearBox = CheckBox(this).apply {
            text = "Ask before clearing profile data"
            contentDescription = "Ask before clearing profile data"
            isChecked = ProfileStore.confirmClear(this@MainActivity)
            minHeight = dp(48)
        }
        val recentFirstBox = CheckBox(this).apply {
            text = "Show recent profiles first"
            contentDescription = "Show recent profiles first"
            isChecked = ProfileStore.recentFirst(this@MainActivity)
            minHeight = dp(48)
        }
        val dataSaverBox = CheckBox(this).apply {
            text = "Data saver (don't load images in profiles)"
            contentDescription = "Data saver. Do not load images in profiles."
            isChecked = ProfileStore.dataSaver(this@MainActivity)
            minHeight = dp(48)
        }
        var chosenLanguage = ProfileStore.language(this)
        val languageNames = arrayOf("English", "বাংলা (Bangla)")
        val languageCodes = arrayOf("en", "bn")
        var chosenFont = ProfileStore.fontScaleIndex(this)
        val fontNames = ProfileStore.fontScaleNames.toTypedArray()
        val compactBox = CheckBox(this).apply {
            text = "Compact rows (denser profile list and drawer)"
            contentDescription = "Compact rows"
            isChecked = ProfileStore.compactMode(this@MainActivity)
            minHeight = dp(48)
        }
        fun persistSettings() {
            ProfileStore.setAccentIndex(this, chosenAccent)
            ProfileStore.setConfirmClear(this, confirmClearBox.isChecked)
            ProfileStore.setRecentFirst(this, recentFirstBox.isChecked)
            ProfileStore.setDataSaver(this, dataSaverBox.isChecked)
            ProfileStore.setFontScaleIndex(this, chosenFont)
            ProfileStore.setCompactMode(this, compactBox.isChecked)
            ProfileStore.setLanguage(this, chosenLanguage)
        }
        var dialog: AlertDialog? = null
        fun settingsButton(
            label: String, description: String, action: () -> Unit
        ): Button = Button(this).apply {
            matteButton()
            text = label
            contentDescription = description
            setOnClickListener {
                // Persist pending settings before leaving the dialog.
                val languageChanged =
                    chosenLanguage != ProfileStore.language(this@MainActivity)
                persistSettings()
                dialog?.dismiss()
                if (languageChanged) {
                    // Strings reload on recreate; reopen the section after.
                    ProfilesWidgetProvider.updateAll(this@MainActivity)
                    Toast.makeText(
                        this@MainActivity,
                        "Language applied",
                        Toast.LENGTH_SHORT
                    ).show()
                    recreate()
                } else {
                    render()
                    action()
                }
            }
        }
        val container = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(48, 24, 48, 0)
            addView(TextView(this@MainActivity).apply {
                text = "No account passwords are stored in this app. Login happens " +
                    "only on official sites inside isolated profiles."
            })
            addView(TextView(this@MainActivity).apply {
                // Read from the installed package so it can never drift
                // from versionName in build.gradle (1.4.0).
                val versionName = try {
                    packageManager.getPackageInfo(packageName, 0)
                        .versionName ?: "unknown"
                } catch (e: Exception) {
                    "unknown"
                }
                text = getString(R.string.app_version, versionName)
                contentDescription =
                    getString(R.string.app_version_desc, versionName)
                setPadding(0, 12, 0, 0)
            })
            addView(TextView(this@MainActivity).apply {
                text = "Accent colour"
                setPadding(0, 24, 0, 0)
                ViewCompat.setAccessibilityHeading(this, true)
            })
            addView(accentPreview)
            addView(Spinner(this@MainActivity).apply {
                contentDescription = "Choose accent colour"
                minHeight = dp(48)
                adapter = ArrayAdapter(
                    this@MainActivity,
                    android.R.layout.simple_spinner_dropdown_item,
                    accentNames
                )
                setSelection(
                    ((chosenAccent % accentNames.size) + accentNames.size) %
                        accentNames.size
                )
                onItemSelectedListener = object : AdapterView.OnItemSelectedListener {
                    override fun onItemSelected(
                        parent: AdapterView<*>?, v: View?,
                        pos: Int, id: Long
                    ) {
                        chosenAccent = pos
                        refreshAccentPreview()
                    }
                    override fun onNothingSelected(parent: AdapterView<*>?) {}
                }
            })
            addView(TextView(this@MainActivity).apply {
                text = "Font size (in-app text, on top of system font)"
                setPadding(0, 24, 0, 0)
                ViewCompat.setAccessibilityHeading(this, true)
            })
            addView(Spinner(this@MainActivity).apply {
                contentDescription = "Choose in-app font size"
                minHeight = dp(48)
                adapter = ArrayAdapter(
                    this@MainActivity,
                    android.R.layout.simple_spinner_dropdown_item,
                    fontNames
                )
                setSelection(chosenFont)
                onItemSelectedListener = object : AdapterView.OnItemSelectedListener {
                    override fun onItemSelected(
                        parent: AdapterView<*>?, v: View?,
                        pos: Int, id: Long
                    ) {
                        chosenFont = pos
                    }
                    override fun onNothingSelected(parent: AdapterView<*>?) {}
                }
            })
            addView(compactBox)
            addView(TextView(this@MainActivity).apply {
                text = getString(R.string.language_label)
                setPadding(0, 24, 0, 0)
                ViewCompat.setAccessibilityHeading(this, true)
            })
            addView(Spinner(this@MainActivity).apply {
                contentDescription = getString(R.string.language_desc)
                minHeight = dp(48)
                adapter = ArrayAdapter(
                    this@MainActivity,
                    android.R.layout.simple_spinner_dropdown_item,
                    languageNames
                )
                setSelection(languageCodes.indexOf(chosenLanguage).coerceAtLeast(0))
                onItemSelectedListener = object : AdapterView.OnItemSelectedListener {
                    override fun onItemSelected(
                        parent: AdapterView<*>?, v: View?,
                        pos: Int, id: Long
                    ) {
                        chosenLanguage = languageCodes[pos]
                    }
                    override fun onNothingSelected(parent: AdapterView<*>?) {}
                }
            })
            addView(confirmClearBox)
            addView(recentFirstBox)
            addView(dataSaverBox)
            addView(TextView(this@MainActivity).apply {
                text = "Backup (profiles incl. notes/favorites/pinned/" +
                    "streaks, groups/tags, settings, saved vault + history " +
                    "+ saved briefs, prompts, daily open counts — never " +
                    "passwords, PIN, cookies or logins; recent searches " +
                    "and remembered prompt variables stay on this device)"
                setPadding(0, 24, 0, 8)
                ViewCompat.setAccessibilityHeading(this, true)
            })
            addView(settingsButton(
                "Export backup to file", "Export backup to a file you choose"
            ) { confirmExport(share = false) })
            addView(settingsButton(
                "Share backup", "Share backup through another app"
            ) { confirmExport(share = true) })
            addView(settingsButton(
                "Import backup from file", "Import backup from a file you choose"
            ) { importBackupFromFile() })
            addView(settingsButton(
                "Share vault as Markdown",
                "Share saved Context Vault as Markdown"
            ) { confirmShareVaultMarkdown() })
            addView(settingsButton(
                "Prompt library", "Open prompt library"
            ) { showPromptLibrary() })
            addView(settingsButton(
                "Stats & health", "Open local stats and profile health"
            ) { showStats() })
            addView(settingsButton(
                "Replay welcome guide",
                "Replay the welcome guide and show the getting " +
                    "started checklist again"
            ) {
                ProfileStore.setChecklistDismissed(this@MainActivity, false)
                showOnboarding(0)
            })
        }
        dialog = AlertDialog.Builder(this)
            .setTitle("PIN & settings")
            .setView(ScrollView(this).apply { addView(container) })
            .setPositiveButton("Save") { _, _ ->
                val languageChanged =
                    chosenLanguage != ProfileStore.language(this)
                persistSettings()
                if (languageChanged) {
                    // Reload every screen in the chosen language.
                    ProfilesWidgetProvider.updateAll(this)
                    recreate()
                } else {
                    render()
                }
            }
            .setNeutralButton(if (hasPin) "Remove app PIN" else "Set app PIN") { _, _ ->
                if (hasPin) {
                    removePinDialog()
                } else {
                    setPinDialog()
                }
            }
            .setNegativeButton("Close", null)
            .show()
    }

    @Deprecated("Deprecated in Java")
    override fun onBackPressed() {
        if (::drawer.isInitialized && drawer.isOpen()) drawer.hide()
        else super.onBackPressed()
    }

    // ---- optional PIN lock: salted PBKDF2 hash only, never the PIN ----
    // Stored format: pbkdf2$<iterations>$<salt b64>$<hash b64>. A legacy
    // unsalted SHA-256 hex value still verifies once, then upgrades.
    private fun pinHash() = ProfileStore.prefs(this).getString("pinHash", null)

    private fun setPinHash(h: String?) {
        val edit = ProfileStore.prefs(this).edit().putString("pinHash", h)
        if (h == null) {
            edit.remove("pinFails").remove("pinLockedUntil")
        }
        edit.commit()
    }

    private fun pbkdf2(pin: String, salt: ByteArray, iterations: Int): ByteArray {
        val spec = javax.crypto.spec.PBEKeySpec(
            pin.toCharArray(), salt, iterations, 256
        )
        return javax.crypto.SecretKeyFactory
            .getInstance("PBKDF2WithHmacSHA256").generateSecret(spec).encoded
    }

    private fun newPinHash(pin: String): String {
        val salt = ByteArray(16)
        java.security.SecureRandom().nextBytes(salt)
        val enc = android.util.Base64.NO_WRAP
        return "pbkdf2$120000$" +
            android.util.Base64.encodeToString(salt, enc) + "$" +
            android.util.Base64.encodeToString(pbkdf2(pin, salt, 120000), enc)
    }

    private fun pinMatches(pin: String): Boolean {
        val stored = pinHash() ?: return false
        if (!stored.startsWith("pbkdf2$")) {
            // Legacy unsalted SHA-256: verify once, upgrade in place.
            val legacy = MessageDigest.getInstance("SHA-256")
                .digest(pin.toByteArray())
                .joinToString("") { "%02x".format(it) }
            if (!MessageDigest.isEqual(
                    legacy.toByteArray(), stored.toByteArray()
                )
            ) return false
            setPinHash(newPinHash(pin))
            return true
        }
        return try {
            val parts = stored.split("$")
            val iterations = parts[1].toInt().coerceIn(1, 2_000_000)
            val salt = android.util.Base64.decode(parts[2], android.util.Base64.NO_WRAP)
            val expected = android.util.Base64.decode(parts[3], android.util.Base64.NO_WRAP)
            MessageDigest.isEqual(pbkdf2(pin, salt, iterations), expected)
        } catch (e: Exception) {
            false
        }
    }

    private fun pinInput(hintText: String, desc: String) = EditText(this).apply {
        inputType = InputType.TYPE_CLASS_NUMBER or
            InputType.TYPE_NUMBER_VARIATION_PASSWORD
        hint = hintText
        contentDescription = desc
        minHeight = dp(48)
    }

    private fun askPin(onOk: () -> Unit) {
        val input = pinInput("App PIN", "App PIN")
        AlertDialog.Builder(this).setTitle("Enter app PIN").setView(input)
            .setCancelable(false)
            .setPositiveButton("Unlock") { _, _ ->
                val prefs = ProfileStore.prefs(this)
                val lockedUntil = prefs.getLong("pinLockedUntil", 0L)
                when {
                    System.currentTimeMillis() < lockedUntil -> {
                        val waitSec =
                            (lockedUntil - System.currentTimeMillis() + 999) / 1000
                        Toast.makeText(
                            this,
                            "Too many wrong PINs — wait ${waitSec}s",
                            Toast.LENGTH_LONG
                        ).show()
                        askPin(onOk)
                    }
                    pinMatches(input.text.toString()) -> {
                        prefs.edit().remove("pinFails")
                            .remove("pinLockedUntil").commit()
                        unlocked = true; onOk()
                    }
                    else -> {
                        val fails = prefs.getInt("pinFails", 0) + 1
                        val edit = prefs.edit().putInt("pinFails", fails)
                        if (fails >= 3) {
                            val delayMs = minOf(
                                60_000L, 5_000L shl minOf(fails - 3, 4)
                            )
                            edit.putLong(
                                "pinLockedUntil",
                                System.currentTimeMillis() + delayMs
                            )
                        }
                        edit.commit()
                        Toast.makeText(this, "Wrong PIN", Toast.LENGTH_SHORT).show()
                        askPin(onOk)
                    }
                }
            }.show()
    }

    private fun setPinDialog() {
        val input = pinInput("New PIN (4-8 digits)", "New PIN, 4 to 8 digits")
        val confirm = pinInput("Repeat PIN", "Repeat new PIN")
        val box = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            addView(input)
            addView(confirm)
        }
        AlertDialog.Builder(this).setTitle("Set app PIN").setView(box)
            .setPositiveButton("Save") { _, _ ->
                val pin = input.text.toString()
                when {
                    !pin.matches(Regex("[0-9]{4,8}")) -> Toast.makeText(
                        this, "PIN must be 4-8 digits", Toast.LENGTH_SHORT
                    ).show()
                    pin != confirm.text.toString() -> Toast.makeText(
                        this, "PINs do not match", Toast.LENGTH_SHORT
                    ).show()
                    else -> {
                        setPinHash(newPinHash(pin)); unlocked = true; render()
                    }
                }
            }
            .setNegativeButton("Cancel", null).show()
    }

    private fun removePinDialog() {
        val input = pinInput("Current PIN", "Current app PIN")
        AlertDialog.Builder(this).setTitle("Remove app PIN").setView(input)
            .setPositiveButton("Remove") { _, _ ->
                if (pinMatches(input.text.toString())) {
                    setPinHash(null)
                    Toast.makeText(
                        this, "App PIN removed", Toast.LENGTH_SHORT
                    ).show()
                } else {
                    Toast.makeText(
                        this, "Wrong PIN — PIN kept", Toast.LENGTH_SHORT
                    ).show()
                }
            }
            .setNegativeButton("Cancel", null).show()
    }

    companion object {
        private var unlocked = false
        private const val REQUEST_EXPORT = 4101
        private const val REQUEST_IMPORT = 4102
        private const val REQUEST_PACK_EXPORT = 4103
        private const val REQUEST_PACK_IMPORT = 4104
        private const val REQUEST_STATS_CSV = 4105
        private const val MAX_BACKUP_BYTES = 512 * 1024
        private const val MAX_PACK_BYTES = 2 * 1024 * 1024
    }
}
