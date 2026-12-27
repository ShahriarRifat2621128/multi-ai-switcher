package com.shahriarrifat.multiaiswitcher

import android.content.Context
import android.graphics.Color
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.widget.Button
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import androidx.core.view.ViewCompat

/**
 * Left-side hamburger drawer used on the home screen and inside every
 * profile, so switching accounts is always one tap on ☰ then one tap
 * on the profile. Compact "Favorites"/"Pinned"/"Recent" quick-switch
 * sections sit on top,
 * then every profile with its group/tags. It only lists profile
 * metadata; it never asks for or touches passwords or sessions.
 */
class SwitchDrawer(
    context: Context,
    private val onSwitch: (ProfileStore.Profile) -> Unit,
    private val onVault: () -> Unit,
    private val onSettings: () -> Unit,
    private val onAddProfile: (() -> Unit)? = null,
    private val onPrompts: (() -> Unit)? = null,
    private val onStats: (() -> Unit)? = null
) : FrameLayout(context) {

    // Display settings, refreshed every time the drawer opens.
    private var fontScale: Float = 1f
    private var compact: Boolean = false
    private fun fs(base: Float): Float = base * fontScale

    // Swipe-left on the open drawer closes it (☰/✕ remain the
    // accessible paths; the gesture only consumes after threshold).
    private var swipeDownX = 0f
    private var swipeDownY = 0f
    private var swipeTracking = false

    override fun dispatchTouchEvent(event: MotionEvent): Boolean {
        when (event.actionMasked) {
            MotionEvent.ACTION_DOWN -> {
                swipeTracking = isOpen()
                swipeDownX = event.x
                swipeDownY = event.y
            }
            MotionEvent.ACTION_MOVE -> {
                if (swipeTracking) {
                    val dx = event.x - swipeDownX
                    val dy = kotlin.math.abs(event.y - swipeDownY)
                    if (dx < -64 * resources.displayMetrics.density &&
                        dy < -dx * 0.7f
                    ) {
                        swipeTracking = false
                        hide()
                        return true
                    }
                }
            }
            MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL ->
                swipeTracking = false
        }
        return super.dispatchTouchEvent(event)
    }

    private fun panelWidthPx(): Int {
        val screenDp = resources.displayMetrics.widthPixels /
            resources.displayMetrics.density
        return dp(minOf(300f, (screenDp - 56f).coerceAtLeast(240f)).toInt())
    }

    private val panel = LinearLayout(context).apply {
        orientation = LinearLayout.VERTICAL
        setBackgroundColor(MatteTheme.CARD)
        setPadding(40, 56, 40, 40)
        layoutParams = LayoutParams(panelWidthPx(), LayoutParams.MATCH_PARENT, Gravity.START)
        isClickable = true
    }

    init {
        visibility = View.GONE
        setBackgroundColor(Color.argb(184, 0, 0, 0))
        isClickable = true
        contentDescription = context.getString(R.string.switch_account)
        setOnClickListener { hide() }
        val scroll = ScrollView(context).apply {
            layoutParams = LayoutParams(panelWidthPx(), LayoutParams.MATCH_PARENT, Gravity.START)
            contentDescription = context.getString(R.string.switch_account)
            addView(panel)
        }
        addView(scroll)
    }

    fun show(
        profiles: List<ProfileStore.Profile>,
        activeSlot: Int,
        recent: List<ProfileStore.Profile> = emptyList()
    ) {
        fontScale = ProfileStore.fontScale(context)
        compact = ProfileStore.compactMode(context)
        panel.removeAllViews()

        val titleRow = LinearLayout(context).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
        }
        titleRow.addView(TextView(context).apply {
            text = context.getString(R.string.switch_account)
            textSize = fs(22f)
            setTextColor(MatteTheme.INK)
            ViewCompat.setAccessibilityHeading(this, true)
            layoutParams = LinearLayout.LayoutParams(0, LayoutParams.WRAP_CONTENT, 1f)
        })
        titleRow.addView(Button(context).apply {
            matteButton()
            text = "✕"
            textSize = 18f
            contentDescription = context.getString(R.string.close_switcher)
            minWidth = dp(48)
            minHeight = dp(48)
            setOnClickListener { hide() }
        })
        panel.addView(titleRow)
        panel.addView(TextView(context).apply {
            text = context.getString(R.string.drawer_subtitle)
            textSize = fs(13f)
            setTextColor(MatteTheme.MUTED)
            setPadding(0, 8, 0, 24)
        })

        if (profiles.isEmpty()) {
            panel.addView(TextView(context).apply {
                text = context.getString(R.string.no_profiles_drawer)
                textSize = fs(15f)
                setTextColor(MatteTheme.MUTED)
                setPadding(0, 8, 0, 16)
                contentDescription = context.getString(R.string.no_profiles_drawer)
            })
        }

        // Quick switch: favorites first, then pinned, then most
        // recently opened (excluding favorites/pinned so no profile
        // appears twice up top).
        val favorites = profiles.filter { it.favorite }.take(4)
        val pinned = profiles.filter { it.pinned && !it.favorite }.take(4)
        val quick = recent.filter {
            it.lastOpenedAt > 0L && !it.favorite && !it.pinned
        }.take(3)
        if (favorites.isNotEmpty()) {
            panel.addView(
                sectionLabel(context.getString(R.string.favorites_section))
            )
            favorites.forEach {
                panel.addView(profileRow(it, activeSlot, compact = true))
            }
        }
        if (pinned.isNotEmpty()) {
            panel.addView(
                sectionLabel(context.getString(R.string.pinned_section))
            )
            pinned.forEach {
                panel.addView(profileRow(it, activeSlot, compact = true))
            }
        }
        if (quick.isNotEmpty()) {
            panel.addView(
                sectionLabel(context.getString(R.string.recent_quick))
            )
            quick.forEach { panel.addView(profileRow(it, activeSlot, compact = true)) }
        }
        if (favorites.isNotEmpty() || pinned.isNotEmpty() ||
            quick.isNotEmpty()
        ) {
            panel.addView(
                sectionLabel(context.getString(R.string.all_profiles))
            )
        }

        profiles.forEach { profile ->
            panel.addView(profileRow(profile, activeSlot, compact = false))
        }

        if (onAddProfile != null) {
            panel.addView(menuButton(
                context.getString(R.string.add_profile),
                context.getString(R.string.add_profile_desc)
            ) {
                hide(); onAddProfile.invoke()
            })
        }
        panel.addView(divider())
        panel.addView(menuButton(
            context.getString(R.string.context_vault),
            context.getString(R.string.context_vault_desc)
        ) {
            hide(); onVault()
        })
        if (onPrompts != null) {
            panel.addView(menuButton(
                context.getString(R.string.prompt_library),
                context.getString(R.string.prompt_library_desc)
            ) {
                hide(); onPrompts.invoke()
            })
        }
        if (onStats != null) {
            panel.addView(menuButton(
                context.getString(R.string.stats_health),
                context.getString(R.string.stats_health_desc)
            ) {
                hide(); onStats.invoke()
            })
        }
        panel.addView(menuButton(
            context.getString(R.string.pin_settings),
            context.getString(R.string.pin_settings_desc)
        ) {
            hide(); onSettings()
        })
        panel.addView(TextView(context).apply {
            text = context.getString(R.string.no_passwords_ever)
            textSize = fs(13f)
            setTextColor(MatteTheme.MUTED)
            setPadding(0, 28, 0, 0)
        })
        visibility = View.VISIBLE
        bringToFront()
        ViewCompat.setAccessibilityPaneTitle(
            this, context.getString(R.string.switch_account)
        )
        announceForAccessibility(
            context.getString(R.string.drawer_opened, profiles.size)
        )
    }

    private fun sectionLabel(label: String): TextView = TextView(context).apply {
        text = label
        textSize = fs(13f)
        setTextColor(MatteTheme.MUTED)
        setPadding(0, 12, 0, 8)
        ViewCompat.setAccessibilityHeading(this, true)
    }

    private fun profileRow(
        profile: ProfileStore.Profile,
        activeSlot: Int,
        compact: Boolean
    ): LinearLayout {
        val active = profile.slot == activeSlot
        val meta = buildString {
            append(profile.service)
            if (profile.favorite) {
                append(" · ★ ")
                    .append(context.getString(R.string.favorite_label))
            }
            if (profile.pinned) {
                append(" · 📌 ")
                    .append(context.getString(R.string.pinned_label))
            }
            if (profile.group.isNotBlank()) append(" · ${profile.group.trim()}")
            profile.tagList().forEach { append(" · #$it") }
            if (active) append(" · active")
            append(" · ").append(ProfileStore.lastOpenedLabel(profile))
        }
        val notePreview = profile.note.trim()
            .lineSequence().firstOrNull().orEmpty().take(80)
        val row = LinearLayout(context).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setBackgroundColor(
                if (active) MatteTheme.ACTIVE_CARD else MatteTheme.CARD2
            )
            val vPad = when { compact && this@SwitchDrawer.compact -> 8; compact -> 12; this@SwitchDrawer.compact -> 10; else -> 16 }
            setPadding(20, vPad, 20, vPad)
            minimumHeight = dp(48)
            isClickable = true
            isFocusable = true
            contentDescription = buildString {
                if (compact) append("Quick switch. ")
                append("Switch to ${profile.name}, $meta")
                if (notePreview.isNotEmpty()) {
                    append(". ")
                        .append(context.getString(R.string.note_label))
                        .append(": ").append(notePreview)
                }
                if (active) append(". Currently active")
            }
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            ).apply { bottomMargin = 8 }
            setOnClickListener {
                hide()
                if (!active) onSwitch(profile)
            }
        }
        row.addView(TextView(context).asAvatar(profile, dp(if (compact) 38 else 44)))
        row.addView(LinearLayout(context).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(20, 0, 0, 0)
            layoutParams = LinearLayout.LayoutParams(
                0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f
            )
            addView(TextView(context).apply {
                text = (if (active) "● " else "") +
                    (if (profile.favorite) "★ " else "") +
                    (if (profile.pinned) "📌 " else "") + profile.name
                textSize = fs(if (compact) 15f else 16f)
                setTextColor(
                    if (active) MatteTheme.accentColor(
                        ProfileStore.accentIndex(context)
                    ) else MatteTheme.INK
                )
            })
            addView(TextView(context).apply {
                text = meta
                textSize = fs(13f)
                setTextColor(MatteTheme.MUTED)
            })
            if (notePreview.isNotEmpty()) {
                addView(TextView(context).apply {
                    text = "📝 $notePreview"
                    textSize = fs(13f)
                    maxLines = 1
                    ellipsize = android.text.TextUtils.TruncateAt.END
                    setTextColor(MatteTheme.MUTED)
                    // Row contentDescription already carries the note.
                    importantForAccessibility =
                        View.IMPORTANT_FOR_ACCESSIBILITY_NO
                })
            }
        })
        return row
    }

    fun hide() {
        if (visibility == View.VISIBLE) {
            visibility = View.GONE
            announceForAccessibility(
                context.getString(R.string.drawer_closed)
            )
        }
    }

    fun isOpen(): Boolean = visibility == View.VISIBLE

    private fun menuButton(
        label: String,
        description: String,
        action: () -> Unit
    ): Button = Button(context).apply {
        text = label
        contentDescription = description
        gravity = Gravity.START or Gravity.CENTER_VERTICAL
        isAllCaps = false
        textSize = fs(16f)
        setTextColor(MatteTheme.INK)
        setBackgroundColor(MatteTheme.CARD2)
        setPadding(24, 18, 24, 18)
        minHeight = dp(48)
        layoutParams = LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT,
            LinearLayout.LayoutParams.WRAP_CONTENT
        ).apply { topMargin = 8 }
        setOnClickListener { action() }
    }

    private fun divider(): View = View(context).apply {
        setBackgroundColor(MatteTheme.LINE)
        importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO
        layoutParams = LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT, dp(1)
        ).apply { topMargin = 16; bottomMargin = 16 }
    }

    private fun dp(value: Int): Int =
        (value * resources.displayMetrics.density).toInt()
}
