package com.shahriarrifat.multiaiswitcher

import android.content.Context
import android.content.res.Configuration
import java.util.Locale

/**
 * Optional Bangla UI. English is the default regardless of the
 * system language; the user can switch to Bangla (বাংলা) in
 * PIN & settings. Core screens read res/values(-bn)/strings.xml;
 * long help/dialog bodies that are not in strings.xml stay English.
 *
 * Applied in attachBaseContext of every activity (and manually for
 * the widget, which has no activity context), so profile processes
 * honour the same choice. Only the language code ("en"/"bn") is
 * stored — no account data.
 */
object UiLanguage {

    /** Wrap [base] with the user's chosen locale. Never throws. */
    fun wrap(base: Context): Context = try {
        val code = ProfileStore.language(base)
        val locale = Locale(code)
        Locale.setDefault(locale)
        val config = Configuration(base.resources.configuration)
        config.setLocale(locale)
        base.createConfigurationContext(config)
    } catch (e: Exception) {
        base
    }
}
