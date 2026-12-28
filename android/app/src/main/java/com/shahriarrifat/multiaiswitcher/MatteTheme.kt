package com.shahriarrifat.multiaiswitcher

import android.graphics.Color
import android.graphics.drawable.GradientDrawable
import android.graphics.drawable.StateListDrawable
import android.view.Gravity
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextView

/**
 * Matte black design tokens — ONE set, mirrored exactly in the web
 * index.html :root, Electron styles.css and the widget XML (enforced by
 * tests/theme-contrast.test.js). Warm charcoal, not blue-grey "AI dark":
 * no gloss, no purple/blue gradient.
 *
 * Contrast (WCAG, on CARD): INK 16.4:1, MUTED 10.5:1, ACCENT 9.1:1,
 * DANGER 9.0:1, LINE_STRONG 3.8:1 (control boundaries, >= 3:1).
 * LINE is a decorative hairline only — never a control boundary.
 * Every accent/profile colour is >= 7:1 as text on CARD and with
 * ON_ACCENT text on top of it.
 */
object MatteTheme {
    val BG: Int = Color.rgb(10, 10, 9)           // #0A0A09 warm matte black
    val CARD: Int = Color.rgb(23, 23, 22)        // #171716 charcoal card
    val CARD2: Int = Color.rgb(32, 32, 30)       // #20201E raised charcoal
    val INPUT: Int = Color.rgb(16, 16, 15)       // #10100F inset field
    val ACTIVE_CARD: Int = Color.rgb(26, 40, 34) // #1A2822 charcoal, green tint
    val INK: Int = Color.rgb(246, 245, 240)      // #F6F5F0 warm white text
    val MUTED: Int = Color.rgb(200, 198, 188)    // #C8C6BC secondary text
    val PLACEHOLDER: Int = Color.rgb(184, 182, 171) // #B8B6AB hint text
    val LINE: Int = Color.rgb(46, 46, 43)        // #2E2E2B decorative hairline
    val LINE_STRONG: Int = Color.rgb(116, 115, 106) // #74736A control boundary
    val ACCENT: Int = Color.rgb(127, 199, 165)   // #7FC7A5 soft green, default
    val ON_ACCENT: Int = Color.rgb(10, 10, 9)    // #0A0A09 text on accent
    val DANGER: Int = Color.rgb(242, 163, 163)   // #F2A3A3
    val WARN: Int = Color.rgb(240, 212, 154)     // #F0D49A

    /** Corner radii (dp), matching the web cards/buttons. */
    const val RADIUS_CARD_DP = 20f
    const val RADIUS_BUTTON_DP = 12f

    /** Selectable accents (settings dialog). Index 0 is the default.
     *  Identical set/order/names to the web ACCENTS list. */
    val accentNames = listOf(
        "Soft green", "Warm amber", "Sky blue", "Soft rose",
        "Teal", "Sand", "Mint", "Clay"
    )
    private val accents = listOf(
        Color.rgb(127, 199, 165),
        Color.rgb(222, 184, 120),
        Color.rgb(140, 190, 230),
        Color.rgb(226, 160, 170),
        Color.rgb(110, 190, 185),
        Color.rgb(210, 195, 150),
        Color.rgb(165, 220, 180),
        Color.rgb(215, 150, 125)
    )

    fun accentColor(index: Int): Int =
        accents[((index % accents.size) + accents.size) % accents.size]

    fun accentName(index: Int): String =
        accentNames[((index % accentNames.size) + accentNames.size) % accentNames.size]

    /** Per-profile avatar colours (matte pastels, dark initials).
     *  Identical set/order/names to the web PALETTE list. */
    val profileColorNames = listOf(
        "Green", "Amber", "Blue", "Rose", "Teal", "Sand", "Mint", "Clay"
    )
    private val profileColors = listOf(
        Color.rgb(127, 199, 165),
        Color.rgb(222, 184, 120),
        Color.rgb(140, 190, 230),
        Color.rgb(226, 160, 170),
        Color.rgb(110, 190, 185),
        Color.rgb(210, 195, 150),
        Color.rgb(165, 220, 180),
        Color.rgb(215, 150, 125)
    )

    fun profileColor(index: Int): Int =
        profileColors[((index % profileColors.size) + profileColors.size) % profileColors.size]

    /** Flat rounded rectangle (no gloss, no gradient). Optional 1px stroke:
     *  pass LINE_STRONG for control boundaries, LINE for decoration. */
    fun roundedBg(color: Int, radiusPx: Float, strokeColor: Int? = null): GradientDrawable =
        GradientDrawable().apply {
            shape = GradientDrawable.RECTANGLE
            cornerRadius = radiusPx
            setColor(color)
            if (strokeColor != null) setStroke(1, strokeColor)
        }

    /** Darken a colour toward BG for the pressed state (matte, no ripple gloss). */
    fun pressed(color: Int): Int = Color.rgb(
        (Color.red(color) * 0.82f).toInt(),
        (Color.green(color) * 0.82f).toInt(),
        (Color.blue(color) * 0.82f).toInt()
    )
}

fun TextView.matteText(muted: Boolean = false): TextView = apply {
    setTextColor(if (muted) MatteTheme.MUTED else MatteTheme.INK)
}

/**
 * Matte button: rounded charcoal (or accent when primary), a visible
 * >=3:1 boundary, a darker pressed state, and a 48dp touch target —
 * the same finish as the web buttons, not a flat square.
 */
fun Button.matteButton(
    primary: Boolean = false,
    accent: Int = MatteTheme.ACCENT
): Button = apply {
    isAllCaps = false
    // Comfortable, accessible touch target.
    minHeight = (48 * resources.displayMetrics.density).toInt()
    minimumWidth = 0
    minWidth = 0
    val radiusPx = MatteTheme.RADIUS_BUTTON_DP * resources.displayMetrics.density
    val fill = if (primary) accent else MatteTheme.CARD2
    val stroke = if (primary) accent else MatteTheme.LINE_STRONG
    background = StateListDrawable().apply {
        addState(
            intArrayOf(android.R.attr.state_pressed),
            MatteTheme.roundedBg(MatteTheme.pressed(fill), radiusPx, stroke)
        )
        addState(
            intArrayOf(-android.R.attr.state_enabled),
            MatteTheme.roundedBg(MatteTheme.CARD, radiusPx, MatteTheme.LINE)
        )
        addState(intArrayOf(), MatteTheme.roundedBg(fill, radiusPx, stroke))
    }
    setTextColor(if (primary) MatteTheme.ON_ACCENT else MatteTheme.INK)
    val padH = (16 * resources.displayMetrics.density).toInt()
    val padV = (10 * resources.displayMetrics.density).toInt()
    setPadding(padH, padV, padH, padV)
}

/**
 * Full-width row button inside a vertical LinearLayout. Without explicit
 * layout params a Button shrink-wraps, and at large font scales / narrow
 * widths its label can be squeezed into near-vertical wrapping; pinning
 * MATCH_PARENT keeps home-screen actions as proper full-width rows.
 * [bottomMarginPx] is raw pixels (callers pass a dp-converted value).
 */
fun Button.matteFullWidth(bottomMarginPx: Int = 0): Button = apply {
    layoutParams = LinearLayout.LayoutParams(
        LinearLayout.LayoutParams.MATCH_PARENT,
        LinearLayout.LayoutParams.WRAP_CONTENT
    ).apply { bottomMargin = bottomMarginPx }
}

/**
 * Round avatar showing a profile's initial on its colour.
 * Size is in raw pixels; callers pass a dp-converted value.
 * Decorative next to the profile name, so it is hidden from
 * accessibility services to avoid duplicate announcements.
 */
fun TextView.asAvatar(profile: ProfileStore.Profile, sizePx: Int): TextView = apply {
    text = profile.initial()
    textSize = 18f
    gravity = Gravity.CENTER
    setTextColor(MatteTheme.ON_ACCENT)
    background = GradientDrawable().apply {
        shape = GradientDrawable.OVAL
        setColor(MatteTheme.profileColor(profile.colorIndex))
        // Hairline ring so pale pastels keep a defined edge on charcoal.
        setStroke(maxOf(1, sizePx / 24), MatteTheme.LINE_STRONG)
    }
    importantForAccessibility = android.view.View.IMPORTANT_FOR_ACCESSIBILITY_NO
    layoutParams = android.widget.LinearLayout.LayoutParams(sizePx, sizePx)
}
