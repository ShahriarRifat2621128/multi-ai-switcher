package com.shahriarrifat.multiaiswitcher

import android.view.MotionEvent
import kotlin.math.abs

/**
 * Left-edge swipe gesture: a horizontal swipe starting within
 * [EDGE_DP] of the left edge opens the account-switcher drawer.
 * This is a convenience on top of the ☰ button (which stays the
 * accessible path); touches are only consumed once the swipe has
 * clearly passed the threshold, so normal taps/scrolls and WebView
 * interaction are untouched.
 */
class EdgeSwipeDetector(
    private val density: Float,
    private val onSwipeRight: () -> Unit
) {
    private var tracking = false
    private var fired = false
    private var downX = 0f
    private var downY = 0f

    /** Returns true when the event was consumed by the gesture. */
    fun onTouch(event: MotionEvent): Boolean {
        when (event.actionMasked) {
            MotionEvent.ACTION_DOWN -> {
                tracking = event.x <= EDGE_DP * density
                fired = false
                downX = event.x
                downY = event.y
                return false
            }
            MotionEvent.ACTION_MOVE -> {
                if (tracking && !fired) {
                    val dx = event.x - downX
                    val dy = abs(event.y - downY)
                    if (dx > THRESHOLD_DP * density && dy < dx * 0.7f) {
                        fired = true
                        tracking = false
                        onSwipeRight()
                        return true
                    }
                }
                return fired
            }
            MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> {
                tracking = false
                val wasFired = fired
                fired = false
                return wasFired
            }
        }
        return false
    }

    companion object {
        private const val EDGE_DP = 28f
        private const val THRESHOLD_DP = 64f
    }
}
