package com.shahriarrifat.multiaiswitcher

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.view.View
import android.widget.RemoteViews

/**
 * Home-screen widget: quick-switch rows for favorite / recent /
 * chosen profiles (see WidgetConfigActivity for the per-widget
 * setup shown when the widget is placed, and on long-press
 * reconfigure where the launcher supports it).
 *
 * Tapping a row opens MainActivity (PIN gate intact), which opens
 * that profile's isolated process. The widget shows only profile
 * names/services the user chose — never profile notes, account
 * data, passwords or sessions.
 *
 * Launcher limits, honestly: some launchers cap widget size, ignore
 * reconfigure, or delay updates. Rows are 48dp touch targets; if a
 * small widget size cuts rows off, resizing the widget is the fix —
 * the app cannot force a launcher to show more.
 */
class ProfilesWidgetProvider : AppWidgetProvider() {

    override fun onUpdate(
        context: Context,
        appWidgetManager: AppWidgetManager,
        appWidgetIds: IntArray
    ) {
        appWidgetIds.forEach { id -> updateWidget(context, appWidgetManager, id) }
    }

    override fun onDeleted(context: Context, appWidgetIds: IntArray) {
        // Drop this widget's saved setup so ids cannot leak config
        // into a future widget that reuses the id.
        val editor = configPrefs(context).edit()
        appWidgetIds.forEach { id ->
            editor.remove(key(id, "mode"))
                .remove(key(id, "count"))
                .remove(key(id, "slots"))
        }
        editor.commit()
    }

    companion object {
        const val MODE_FAVORITES = "favorites"
        const val MODE_RECENT = "recent"
        const val MODE_ORDER = "order"
        const val MAX_ROWS = 4

        private val ROW_IDS = intArrayOf(
            R.id.widget_row_0, R.id.widget_row_1,
            R.id.widget_row_2, R.id.widget_row_3
        )

        private fun configPrefs(context: Context) =
            context.getSharedPreferences("widget_config", Context.MODE_PRIVATE)

        private fun key(widgetId: Int, name: String) = "widget_${widgetId}_$name"

        fun mode(context: Context, widgetId: Int): String =
            when (configPrefs(context).getString(key(widgetId, "mode"), null)) {
                MODE_RECENT -> MODE_RECENT
                MODE_ORDER -> MODE_ORDER
                else -> MODE_FAVORITES
            }

        fun rowCount(context: Context, widgetId: Int): Int =
            configPrefs(context).getInt(key(widgetId, "count"), MAX_ROWS)
                .coerceIn(1, MAX_ROWS)

        /** Exact profile slots picked in setup, or empty for mode order. */
        fun pickedSlots(context: Context, widgetId: Int): List<Int> =
            configPrefs(context).getString(key(widgetId, "slots"), "")
                .orEmpty()
                .split(',')
                .mapNotNull { it.trim().toIntOrNull() }
                .filter { it in 0 until ProfileStore.MAX_PROFILES }
                .distinct()
                .take(MAX_ROWS)

        fun saveConfig(
            context: Context,
            widgetId: Int,
            mode: String,
            count: Int,
            slots: List<Int>
        ) {
            configPrefs(context).edit()
                .putString(key(widgetId, "mode"), mode)
                .putInt(key(widgetId, "count"), count.coerceIn(1, MAX_ROWS))
                .putString(key(widgetId, "slots"), slots.joinToString(","))
                .commit()
        }

        /** Refresh every placed widget (called after profile changes). */
        fun updateAll(context: Context) {
            try {
                val manager = AppWidgetManager.getInstance(context)
                val ids = manager.getAppWidgetIds(
                    ComponentName(context, ProfilesWidgetProvider::class.java)
                )
                ids.forEach { id -> updateWidget(context, manager, id) }
            } catch (e: Exception) {
                // No widget placed / launcher quirk: nothing to do.
            }
        }

        /** Refresh one widget (config activity must do this itself). */
        fun updateOne(context: Context, widgetId: Int) {
            try {
                updateWidget(
                    context, AppWidgetManager.getInstance(context), widgetId
                )
            } catch (e: Exception) {
                // Launcher quirk: the periodic update will retry.
            }
        }

        private fun openIntent(context: Context, slot: Int): PendingIntent {
            val intent = Intent(context, MainActivity::class.java).apply {
                action = Intent.ACTION_VIEW
                putExtra("openSlot", slot)
                addFlags(
                    Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
                )
            }
            return PendingIntent.getActivity(
                context,
                9000 + slot,
                intent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )
        }

        /** Profiles this widget shows, honouring its saved setup. */
        fun widgetProfiles(
            context: Context,
            widgetId: Int
        ): List<ProfileStore.Profile> {
            val picked = pickedSlots(context, widgetId)
            if (picked.isNotEmpty()) {
                val bySlot = ProfileStore.loadProfiles(context)
                    .associateBy { it.slot }
                return picked.mapNotNull { bySlot[it] }
                    .take(rowCount(context, widgetId))
            }
            val ordered = when (mode(context, widgetId)) {
                MODE_RECENT ->
                    ProfileStore.recentProfiles(
                        context, ProfileStore.MAX_PROFILES
                    ) + ProfileStore.displayProfiles(context)
                MODE_ORDER -> ProfileStore.loadProfiles(context)
                else ->
                    ProfileStore.favoriteProfiles(context) +
                        ProfileStore.pinnedProfiles(context) +
                        ProfileStore.recentProfiles(
                            context, ProfileStore.MAX_PROFILES
                        ) + ProfileStore.displayProfiles(context)
            }
            return ordered.distinctBy { it.slot }
                .take(rowCount(context, widgetId))
        }

        private fun updateWidget(
            context: Context,
            manager: AppWidgetManager,
            widgetId: Int
        ) {
            // Widget has no activity context: apply the UI language.
            val local = UiLanguage.wrap(context)
            val views = RemoteViews(context.packageName, R.layout.widget_profiles)
            val top = widgetProfiles(context, widgetId)
            views.setTextViewText(
                R.id.widget_title, local.getString(R.string.app_name)
            )
            views.setContentDescription(
                R.id.widget_title, local.getString(R.string.app_name)
            )
            views.setOnClickPendingIntent(
                R.id.widget_title, openIntent(context, -1)
            )
            ROW_IDS.forEachIndexed { index, rowId ->
                val profile = top.getOrNull(index)
                when {
                    profile != null -> {
                        views.setViewVisibility(rowId, View.VISIBLE)
                        views.setTextViewText(
                            rowId,
                            (if (profile.favorite) "★ " else "") +
                                (if (profile.pinned) "📌 " else "") +
                                "${profile.initial()}  ${profile.name}" +
                                " · ${profile.service}"
                        )
                        views.setContentDescription(
                            rowId,
                            local.getString(
                                R.string.widget_open_desc,
                                profile.name, profile.service
                            ) + (if (profile.favorite) {
                                ", " + local.getString(R.string.favorite_label)
                            } else {
                                ""
                            }) + (if (profile.pinned) {
                                ", " + local.getString(R.string.pinned_label)
                            } else {
                                ""
                            })
                        )
                        views.setOnClickPendingIntent(
                            rowId, openIntent(context, profile.slot)
                        )
                    }
                    index == 0 -> {
                        // Empty state stays tappable into the app.
                        views.setViewVisibility(rowId, View.VISIBLE)
                        views.setTextViewText(
                            rowId, local.getString(R.string.widget_empty)
                        )
                        views.setContentDescription(
                            rowId, local.getString(R.string.widget_empty)
                        )
                        views.setOnClickPendingIntent(
                            rowId, openIntent(context, -1)
                        )
                    }
                    else -> views.setViewVisibility(rowId, View.GONE)
                }
            }
            manager.updateAppWidget(widgetId, views)
        }
    }
}
