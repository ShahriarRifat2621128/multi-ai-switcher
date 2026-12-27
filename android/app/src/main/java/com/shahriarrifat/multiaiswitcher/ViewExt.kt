package com.shahriarrifat.multiaiswitcher

import android.view.View

/** Spinner and other non-TextView views have no setMinHeight; map to View.minimumHeight. */
var View.minHeight: Int
    get() = minimumHeight
    set(value) {
        minimumHeight = value
    }
