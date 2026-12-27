package com.shahriarrifat.multiaiswitcher

import android.app.Activity
import android.appwidget.AppWidgetManager
import android.content.Context
import android.content.Intent
import android.os.Bundle
import android.view.Gravity
import android.widget.Button
import android.widget.CheckBox
import android.widget.LinearLayout
import android.widget.RadioButton
import android.widget.RadioGroup
import android.widget.ScrollView
import android.widget.TextView
import androidx.appcompat.app.AppCompatActivity
import androidx.core.view.ViewCompat

/**
 * Widget setup, shown by the launcher when the widget is placed
 * (and on reconfigure where the launcher supports it).
 *
 * The user picks favorites-first / recent-first / my-order, how many
 * rows to show, or exact profiles to pin on this widget. Setup is
 * stored per widget id in ProfilesWidgetProvider; profile notes are
 * never shown on the widget, and row taps still go through
 * MainActivity so the optional app PIN applies.
 *
 * Contract: result starts as RESULT_CANCELED, so backing out does
 * not place a half-configured widget. On save we must update the
 * widget ourselves — Android does not call onUpdate after configure.
 */
class WidgetConfigActivity : AppCompatActivity() {

    private var widgetId: Int = AppWidgetManager.INVALID_APPWIDGET_ID

    override fun attachBaseContext(newBase: Context) {
        super.attachBaseContext(UiLanguage.wrap(newBase))
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setResult(Activity.RESULT_CANCELED)
        widgetId = intent?.extras?.getInt(
            AppWidgetManager.EXTRA_APPWIDGET_ID,
            AppWidgetManager.INVALID_APPWIDGET_ID
        ) ?: AppWidgetManager.INVALID_APPWIDGET_ID
        if (widgetId == AppWidgetManager.INVALID_APPWIDGET_ID) {
            finish()
            return
        }
        buildUi()
    }

    private fun dp(value: Int): Int =
        (value * resources.displayMetrics.density).toInt()

    private fun heading(text: String): TextView = TextView(this).apply {
        this.text = text
        textSize = 16f * ProfileStore.fontScale(this@WidgetConfigActivity)
        setTextColor(MatteTheme.INK)
        setPadding(0, dp(20), 0, dp(4))
        ViewCompat.setAccessibilityHeading(this, true)
    }

    private fun buildUi() {
        val profiles = ProfileStore.displayProfiles(this)
        val currentMode = ProfilesWidgetProvider.mode(this, widgetId)
        val currentCount = ProfilesWidgetProvider.rowCount(this, widgetId)
        val picked = ProfilesWidgetProvider.pickedSlots(this, widgetId)

        val container = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setBackgroundColor(MatteTheme.BG)
            setPadding(dp(24), dp(32), dp(24), dp(24))
        }
        container.addView(TextView(this).apply {
            text = getString(R.string.widget_config_title)
            textSize = 26f * ProfileStore.fontScale(this@WidgetConfigActivity)
            setTextColor(MatteTheme.INK)
            ViewCompat.setAccessibilityHeading(this, true)
        })
        container.addView(TextView(this).apply {
            text = getString(R.string.widget_config_subtitle)
            textSize = 15f * ProfileStore.fontScale(this@WidgetConfigActivity)
            setTextColor(MatteTheme.MUTED)
            setPadding(0, dp(8), 0, 0)
        })

        if (profiles.isEmpty()) {
            container.addView(TextView(this).apply {
                text = getString(R.string.widget_no_profiles)
                textSize = 16f
                setTextColor(MatteTheme.INK)
                setPadding(0, dp(24), 0, dp(24))
                contentDescription = text.toString()
            })
        }

        // Mode: favorites / recent / my order.
        container.addView(heading(getString(R.string.widget_mode_label)))
        val modeGroup = RadioGroup(this).apply {
            orientation = RadioGroup.VERTICAL
            contentDescription = getString(R.string.widget_mode_label)
        }
        val modes = listOf(
            ProfilesWidgetProvider.MODE_FAVORITES to
                getString(R.string.widget_mode_favorites),
            ProfilesWidgetProvider.MODE_RECENT to
                getString(R.string.widget_mode_recent),
            ProfilesWidgetProvider.MODE_ORDER to
                getString(R.string.widget_mode_order)
        )
        modes.forEachIndexed { index, (mode, label) ->
            modeGroup.addView(RadioButton(this).apply {
                id = 1000 + index
                text = label
                contentDescription = label
                textSize = 16f
                setTextColor(MatteTheme.INK)
                minHeight = dp(48)
                isChecked = mode == currentMode
                tag = mode
            })
        }
        container.addView(modeGroup)

        // Row count 1..4 (layout has 4 rows; launcher size may cut).
        container.addView(heading(getString(R.string.widget_count_label)))
        val countGroup = RadioGroup(this).apply {
            orientation = RadioGroup.HORIZONTAL
            contentDescription = getString(R.string.widget_count_label)
        }
        (1..ProfilesWidgetProvider.MAX_ROWS).forEach { count ->
            countGroup.addView(RadioButton(this).apply {
                id = 2000 + count
                text = count.toString()
                contentDescription =
                    "${getString(R.string.widget_count_label)}: $count"
                textSize = 16f
                setTextColor(MatteTheme.INK)
                minWidth = dp(56)
                minHeight = dp(48)
                gravity = Gravity.CENTER_VERTICAL
                isChecked = count == currentCount
                tag = count
            })
        }
        container.addView(countGroup)

        // Optional exact picks; any tick overrides the mode order.
        container.addView(heading(getString(R.string.widget_pick_label)))
        container.addView(TextView(this).apply {
            text = getString(R.string.widget_pick_hint)
            textSize = 14f
            setTextColor(MatteTheme.MUTED)
        })
        val pickBoxes = profiles.map { profile ->
            CheckBox(this).apply {
                text = (if (profile.favorite) "★ " else "") +
                    (if (profile.pinned) "📌 " else "") +
                    "${profile.name} · ${profile.service}"
                contentDescription = text.toString()
                textSize = 16f
                setTextColor(MatteTheme.INK)
                minHeight = dp(48)
                isChecked = profile.slot in picked
                tag = profile.slot
            }.also { container.addView(it) }
        }

        val accent = MatteTheme.accentColor(ProfileStore.accentIndex(this))
        container.addView(Button(this).apply {
            matteButton(primary = true, accent = accent)
            text = getString(R.string.widget_save)
            contentDescription = getString(R.string.widget_save)
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            ).apply { topMargin = dp(24) }
            setOnClickListener {
                val mode = modeGroup.findViewById<RadioButton>(
                    modeGroup.checkedRadioButtonId
                )?.tag as? String
                    ?: ProfilesWidgetProvider.MODE_FAVORITES
                val count = countGroup.findViewById<RadioButton>(
                    countGroup.checkedRadioButtonId
                )?.tag as? Int ?: ProfilesWidgetProvider.MAX_ROWS
                val slots = pickBoxes.filter { it.isChecked }
                    .mapNotNull { it.tag as? Int }
                    .take(ProfilesWidgetProvider.MAX_ROWS)
                ProfilesWidgetProvider.saveConfig(
                    this@WidgetConfigActivity, widgetId, mode, count, slots
                )
                ProfilesWidgetProvider.updateOne(this@WidgetConfigActivity, widgetId)
                setResult(
                    Activity.RESULT_OK,
                    Intent().putExtra(
                        AppWidgetManager.EXTRA_APPWIDGET_ID, widgetId
                    )
                )
                finish()
            }
        })
        container.addView(Button(this).apply {
            matteButton()
            text = getString(R.string.widget_cancel)
            contentDescription = getString(R.string.widget_cancel)
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            ).apply { topMargin = dp(8) }
            setOnClickListener { finish() } // RESULT_CANCELED stands
        })

        setContentView(ScrollView(this).apply {
            setBackgroundColor(MatteTheme.BG)
            contentDescription = getString(R.string.widget_config_title)
            addView(container)
        })
    }
}
