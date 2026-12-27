package com.shahriarrifat.multiaiswitcher

import android.content.Context
import android.content.Intent
import android.content.pm.ShortcutInfo
import android.content.pm.ShortcutManager
import android.graphics.drawable.Icon
import android.os.Build

/**
 * Home-screen shortcuts.
 *
 * Static shortcuts (Context Vault, Prompt library) are declared in
 * res/xml/shortcuts.xml. Dynamic shortcuts for the top profiles
 * (favorites first, then pinned, then recently opened) are refreshed
 * here, and any profile can be
 * pinned to the home screen from its ⋯ menu.
 *
 * Every shortcut opens MainActivity first — so the optional app PIN
 * still gates access — which then opens the chosen profile's isolated
 * process. Shortcuts carry only the profile slot number; no names of
 * accounts, passwords or session data ever leave the app.
 */
object AppShortcuts {

    /** Static shortcuts declared in shortcuts.xml (vault + prompts). */
    private const val STATIC_COUNT = 2

    private fun manager(context: Context): ShortcutManager? =
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N_MR1) {
            context.getSystemService(ShortcutManager::class.java)
        } else {
            null
        }

    private fun profileIntent(context: Context, slot: Int): Intent =
        Intent(context, MainActivity::class.java).apply {
            action = Intent.ACTION_VIEW
            putExtra("openSlot", slot)
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP)
        }

    private fun profileShortcut(
        context: Context,
        profile: ProfileStore.Profile
    ): ShortcutInfo =
        ShortcutInfo.Builder(context, "profile_${profile.slot}")
            .setShortLabel(profile.name.take(25))
            .setLongLabel("Open ${profile.name} (${profile.service})")
            .setIcon(Icon.createWithResource(context, R.mipmap.ic_launcher))
            .setIntent(profileIntent(context, profile.slot))
            .build()

    /** Top profiles: favorites, then pinned, then recent, then order. */
    fun topProfiles(context: Context, limit: Int): List<ProfileStore.Profile> {
        val ordered = ProfileStore.favoriteProfiles(context) +
            ProfileStore.pinnedProfiles(context) +
            ProfileStore.recentProfiles(context, ProfileStore.MAX_PROFILES) +
            ProfileStore.displayProfiles(context)
        return ordered.distinctBy { it.slot }.take(limit.coerceAtLeast(0))
    }

    /** Refresh dynamic (long-press app icon) shortcuts. Best-effort. */
    fun refresh(context: Context) {
        try {
            val sm = manager(context) ?: return
            val room = (sm.maxShortcutCountPerActivity - STATIC_COUNT)
                .coerceIn(0, 4)
            sm.dynamicShortcuts =
                topProfiles(context, room).map { profileShortcut(context, it) }
        } catch (e: Exception) {
            // Launchers vary; shortcuts are a convenience, never fatal.
        }
    }

    /**
     * Ask the launcher to pin this profile to the home screen.
     * Returns false when the launcher does not support pinning.
     */
    fun requestPin(context: Context, profile: ProfileStore.Profile): Boolean {
        return try {
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return false
            val sm = manager(context) ?: return false
            if (!sm.isRequestPinShortcutSupported) return false
            sm.requestPinShortcut(profileShortcut(context, profile), null)
        } catch (e: Exception) {
            false
        }
    }
}
