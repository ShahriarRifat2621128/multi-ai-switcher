package com.shahriarrifat.multiaiswitcher

import android.graphics.Color
import android.graphics.drawable.GradientDrawable
import android.view.Gravity
import android.widget.Button
import android.widget.TextView

/**
 * Matte black theme: flat black background, dark charcoal cards,
 * white text, one soft accent (user-selectable in settings, soft
 * green by default). High contrast, no gloss, no purple.
 */
object MatteTheme {
    val BG: Int = Color.rgb(11, 11, 11)          // #0B0B0B matte black
    val CARD: Int = Color.rgb(26, 26, 26)        // #1A1A1A dark charcoal
    val CARD2: Int = Color.rgb(34, 34, 34)       // #222222 raised charcoal
    val ACTIVE_CARD: Int = Color.rgb(30, 43, 37) // charcoal with green tint
    val INK: Int = Color.rgb(245, 245, 242)      // white text
    val MUTED: Int = Color.rgb(184, 184, 176)
    val LINE: Int = Color.rgb(46, 46, 46)
    val ACCENT: Int = Color.rgb(127, 199, 165)   // soft green, default accent
    val ON_ACCENT: Int = Color.rgb(11, 11, 11)

    /** Selectable accents (settings dialog). Index 0 is the default. */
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

    /** Per-profile avatar colours (matte, readable with dark initials). */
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

    /** Flat rounded rectangle for chips/cards (no gloss, no gradient). */
    fun roundedBg(color: Int, radiusPx: Float): GradientDrawable =
        GradientDrawable().apply {
            shape = GradientDrawable.RECTANGLE
            cornerRadius = radiusPx
            setColor(color)
        }
}

fun TextView.matteText(muted: Boolean = false): TextView = apply {
    setTextColor(if (muted) MatteTheme.MUTED else MatteTheme.INK)
}

fun Button.matteButton(
    primary: Boolean = false,
    accent: Int = MatteTheme.ACCENT
): Button = apply {
    isAllCaps = false
    // Comfortable, accessible touch target.
    minHeight = (48 * resources.displayMetrics.density).toInt()
    if (primary) {
        setBackgroundColor(accent)
        setTextColor(MatteTheme.ON_ACCENT)
    } else {
        setBackgroundColor(MatteTheme.CARD2)
        setTextColor(MatteTheme.INK)
    }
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
    }
    importantForAccessibility = android.view.View.IMPORTANT_FOR_ACCESSIBILITY_NO
    layoutParams = android.widget.LinearLayout.LayoutParams(sizePx, sizePx)
}
