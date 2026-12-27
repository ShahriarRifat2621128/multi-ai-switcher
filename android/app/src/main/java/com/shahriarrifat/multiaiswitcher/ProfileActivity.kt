package com.shahriarrifat.multiaiswitcher

import android.annotation.SuppressLint
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.os.Bundle
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.webkit.CookieManager
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebStorage
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.ProgressBar
import android.widget.TextView
import android.widget.Toast
import androidx.appcompat.app.AppCompatActivity

/**
 * One isolated profile. Each subclass runs in its own process (see manifest),
 * so WebView.setDataDirectorySuffix gives this profile its own cookies,
 * local storage and session — fully separated from every other profile.
 *
 * A top-left ☰ hamburger opens the left account-switcher drawer (with a
 * Recent quick-switch section) from inside any profile.
 *
 * The user logs in ONLY on the official website shown here.
 * This app never reads, stores or transmits passwords.
 */
open class ProfileActivity : AppCompatActivity() {

    private lateinit var webView: WebView
    private lateinit var drawer: SwitchDrawer
    private lateinit var progress: ProgressBar
    private var currentSlot: Int = 0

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

    @SuppressLint("SetJavaScriptEnabled")
    @Suppress("DEPRECATION") // savePassword below: explicitly disabled
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        // Slot/profileId are validated, never trusted raw: the id becomes
        // the WebView data-directory suffix for this process.
        currentSlot = intent.getIntExtra("slot", 0)
            .takeIf { it in 0 until ProfileStore.MAX_PROFILES } ?: 0
        val profileId = "profile_$currentSlot"
        // MUST be called before any WebView is created in this process.
        WebView.setDataDirectorySuffix(profileId)

        val profileTitle = intent.getStringExtra("title") ?: "Profile"
        val service = intent.getStringExtra("service").orEmpty()
        title = profileTitle

        webView = WebView(this).apply {
            setBackgroundColor(MatteTheme.BG)
            contentDescription = "$profileTitle web page. " +
                "Log in only on the official site shown here."
            // Hardware layer: smoother scrolling/animation on most devices.
            setLayerType(View.LAYER_TYPE_HARDWARE, null)
        }
        webView.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            databaseEnabled = true
            // Do not let the WebView save passwords/forms for us.
            savePassword = false
            saveFormData = false
            // --- performance / compatibility ---
            // Default cache: fast repeat loads, still revalidates.
            cacheMode = WebSettings.LOAD_DEFAULT
            useWideViewPort = true
            loadWithOverviewMode = true
            setSupportZoom(true)
            builtInZoomControls = true
            displayZoomControls = false // pinch zoom, no on-screen clutter
            mediaPlaybackRequiresUserGesture = true
            javaScriptCanOpenWindowsAutomatically = false
            setSupportMultipleWindows(false)
            // Data saver (settings): skip images on slow/expensive data.
            blockNetworkImage = ProfileStore.dataSaver(this@ProfileActivity)
            loadsImagesAutomatically = !ProfileStore.dataSaver(this@ProfileActivity)
            // --- hardening (official HTTPS sites only need these) ---
            allowFileAccess = false
            allowContentAccess = false
            allowFileAccessFromFileURLs = false
            allowUniversalAccessFromFileURLs = false
            mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            safeBrowsingEnabled = true // minSdk 28, always available
        }
        // Sessions stay inside this profile's isolated data directory.
        // Third-party cookies stay enabled because official OAuth/login
        // redirects (e.g. Google sign-in) commonly require them; they
        // are still confined to this profile's process/storage.
        CookieManager.getInstance().setAcceptCookie(true)
        CookieManager.getInstance().setAcceptThirdPartyCookies(webView, true)

        progress = ProgressBar(
            this, null, android.R.attr.progressBarStyleHorizontal
        ).apply {
            max = 100
            visibility = View.GONE
            contentDescription = "Page loading progress"
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, dp(3)
            )
        }

        webView.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(
                view: WebView, request: WebResourceRequest
            ): Boolean {
                val uri = request.url
                return when (uri.scheme?.lowercase()) {
                    "https", "http" -> {
                        // Subframes (captcha/embeds) are not navigation.
                        if (!request.isForMainFrame) {
                            false
                        } else if (ProfileStore.isAllowedProfileUrl(
                                service, uri.toString()
                            )
                        ) {
                            false // official host: stay in the profile
                        } else {
                            // Off-allowlist (incl. plain http): never load
                            // inside the profile, where a look-alike login
                            // page could harvest a typed password. Hand it
                            // to the system browser, which shows its URL.
                            try {
                                startActivity(Intent(Intent.ACTION_VIEW, uri))
                            } catch (e: Exception) {
                                Toast.makeText(
                                    this@ProfileActivity,
                                    "That link opens outside the official site",
                                    Toast.LENGTH_SHORT
                                ).show()
                            }
                            true
                        }
                    }
                    "mailto", "tel", "sms" -> {
                        try {
                            startActivity(Intent(Intent.ACTION_VIEW, uri))
                        } catch (e: Exception) {
                            Toast.makeText(
                                this@ProfileActivity,
                                "No app can open that link",
                                Toast.LENGTH_SHORT
                            ).show()
                        }
                        true
                    }
                    // Block intent://, file://, javascript: etc. from pages.
                    else -> true
                }
            }

            override fun onPageStarted(view: WebView, url: String?, favicon: Bitmap?) {
                progress.visibility = View.VISIBLE
                progress.progress = 10
                // Server redirects bypass shouldOverrideUrlLoading, so
                // re-check the main frame here: an off-allowlist redirect
                // target must not render inside the profile either.
                val scheme = url?.substringBefore(':')?.lowercase()
                if ((scheme == "https" || scheme == "http") &&
                    !ProfileStore.isAllowedProfileUrl(service, url)
                ) {
                    view.stopLoading()
                    if (view.canGoBack()) view.goBack()
                    Toast.makeText(
                        this@ProfileActivity,
                        "Blocked a redirect away from the official site",
                        Toast.LENGTH_LONG
                    ).show()
                }
            }

            override fun onPageFinished(view: WebView, url: String?) {
                progress.visibility = View.GONE
                CookieManager.getInstance().flush()
            }

            override fun onReceivedError(
                view: WebView, request: WebResourceRequest, error: WebResourceError
            ) {
                if (request.isForMainFrame) {
                    progress.visibility = View.GONE
                    Toast.makeText(
                        this@ProfileActivity,
                        "Page failed to load. Check connection, then tap ↻ to retry.",
                        Toast.LENGTH_LONG
                    ).show()
                }
            }
        }
        webView.webChromeClient = object : WebChromeClient() {
            override fun onProgressChanged(view: WebView, newProgress: Int) {
                progress.progress = newProgress
                progress.visibility =
                    if (newProgress in 1..99) View.VISIBLE else View.GONE
            }
        }

        val topBar = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setBackgroundColor(MatteTheme.CARD)
            setPadding(16, 10, 16, 10)
        }
        topBar.addView(Button(this).apply {
            matteButton()
            text = "☰"
            textSize = 24f
            contentDescription = getString(R.string.open_switcher)
            minWidth = dp(48)
            minHeight = dp(48)
            setOnClickListener { showDrawer() }
        })
        val currentProfile = ProfileStore.loadProfiles(this)
            .firstOrNull { it.slot == currentSlot }
        if (currentProfile != null) {
            topBar.addView(TextView(this).asAvatar(currentProfile, dp(40)))
        }
        topBar.addView(TextView(this).apply {
            val group = currentProfile?.group?.trim().orEmpty()
            text = "  " + (if (currentProfile?.favorite == true) "★ " else "") +
                (if (currentProfile?.pinned == true) "📌 " else "") +
                profileTitle +
                (if (service.isNotEmpty()) "\n  $service" else "") +
                (if (group.isNotEmpty()) " · $group" else "")
            textSize = 16f * ProfileStore.fontScale(this@ProfileActivity)
            setTextColor(MatteTheme.INK)
            maxLines = 2
            ellipsize = android.text.TextUtils.TruncateAt.END
            contentDescription = "Current profile: $profileTitle" +
                (if (service.isNotEmpty()) ", $service" else "") +
                (if (group.isNotEmpty()) ", group $group" else "") +
                (if (currentProfile?.favorite == true) {
                    ", " + getString(R.string.favorite_label)
                } else {
                    ""
                }) +
                if (currentProfile?.pinned == true) {
                    ", " + getString(R.string.pinned_label)
                } else {
                    ""
                }
            layoutParams = LinearLayout.LayoutParams(0, -2, 1f)
        })
        topBar.addView(TextView(this).apply {
            text = getString(R.string.active_label)
            textSize = 13f * ProfileStore.fontScale(this@ProfileActivity)
            contentDescription = getString(R.string.active_desc)
            setTextColor(
                MatteTheme.accentColor(ProfileStore.accentIndex(this@ProfileActivity))
            )
        })
        topBar.addView(Button(this).apply {
            matteButton()
            text = "↻"
            textSize = 20f
            contentDescription = getString(R.string.reload_page)
            minWidth = dp(48)
            minHeight = dp(48)
            setOnClickListener { webView.reload() }
        })

        val content = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setBackgroundColor(MatteTheme.BG)
            addView(
                topBar,
                LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT
                )
            )
            addView(progress)
            addView(
                webView,
                LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT,
                    0,
                    1f
                )
            )
        }

        val root = FrameLayout(this).apply { setBackgroundColor(MatteTheme.BG) }
        root.addView(
            content,
            FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT
            )
        )
        drawer = SwitchDrawer(
            context = this,
            onSwitch = { switchTo(it) },
            onVault = { openMainSection("vault") },
            onSettings = { openMainSection("settings") },
            onPrompts = { openMainSection("prompts") },
            onStats = { openMainSection("stats") }
        )
        root.addView(
            drawer,
            FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT
            )
        )
        setContentView(root)

        if (intent.getBooleanExtra("clearData", false)) {
            clearProfileData()
            finish()
            return
        }
        ProfileStore.setActiveSlot(this, currentSlot)
        // Derive the start URL from the service itself — never trust a
        // URL extra, and never load one service inside another's profile.
        val safeUrl = ProfileStore.services[service]
            ?: ProfileStore.services.values.first()
        webView.loadUrl(safeUrl)
    }

    override fun onResume() {
        super.onResume()
        if (::webView.isInitialized) webView.onResume()
    }

    override fun onPause() {
        // Pause page timers/JS work while backgrounded; flush cookies so
        // the official-site login survives process death.
        if (::webView.isInitialized) webView.onPause()
        CookieManager.getInstance().flush()
        super.onPause()
    }

    override fun onDestroy() {
        if (::webView.isInitialized) {
            webView.stopLoading()
            webView.webChromeClient = null
            webView.destroy()
        }
        super.onDestroy()
    }

    private fun showDrawer() {
        drawer.show(
            ProfileStore.displayProfiles(this),
            currentSlot,
            ProfileStore.recentProfiles(this, limit = 3)
        )
    }

    private fun switchTo(profile: ProfileStore.Profile) {
        if (profile.slot == currentSlot) return
        ProfileStore.touchProfile(this, profile.slot)
        startActivity(ProfileStore.openIntent(this, profile))
        finish()
    }

    private fun openMainSection(section: String) {
        startActivity(
            Intent(this, MainActivity::class.java).apply {
                putExtra("openSection", section)
                flags = Intent.FLAG_ACTIVITY_CLEAR_TOP or
                    Intent.FLAG_ACTIVITY_SINGLE_TOP
            }
        )
        finish()
    }

    private fun dp(value: Int): Int =
        (value * resources.displayMetrics.density).toInt()

    private fun clearProfileData() {
        CookieManager.getInstance().removeAllCookies(null)
        CookieManager.getInstance().flush()
        WebStorage.getInstance().deleteAllData()
        webView.clearCache(true)
        webView.clearHistory()
        webView.clearFormData()
    }

    @Deprecated("Deprecated in Java")
    override fun onBackPressed() {
        when {
            ::drawer.isInitialized && drawer.isOpen() -> drawer.hide()
            ::webView.isInitialized && webView.canGoBack() -> webView.goBack()
            else -> super.onBackPressed()
        }
    }
}

// Process-slot subclasses (each declared with its own android:process).
class ProfileActivity1 : ProfileActivity()
class ProfileActivity2 : ProfileActivity()
class ProfileActivity3 : ProfileActivity()
class ProfileActivity4 : ProfileActivity()
class ProfileActivity5 : ProfileActivity()
class ProfileActivity6 : ProfileActivity()
class ProfileActivity7 : ProfileActivity()
