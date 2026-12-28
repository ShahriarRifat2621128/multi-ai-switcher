package com.shahriarrifat.multiaiswitcher

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.content.ClipData
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.net.Uri
import android.net.http.SslError
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.Message
import android.provider.MediaStore
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.webkit.CookieManager
import android.webkit.PermissionRequest
import android.webkit.ValueCallback
import android.webkit.RenderProcessGoneDetail
import android.webkit.SslErrorHandler
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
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
import androidx.core.content.ContextCompat
import androidx.core.content.FileProvider
import java.io.File

/**
 * One isolated profile. Each subclass runs in its own process (see manifest),
 * so WebView.setDataDirectorySuffix gives this profile its own cookies,
 * local storage and session — fully separated from every other profile.
 *
 * A top-left ☰ hamburger opens the left account-switcher drawer (with a
 * Recent quick-switch section) from inside any profile.
 *
 * Login flow:
 * - Only official hosts for this profile's service load in-app
 *   (ProfileStore.isAllowedProfileUrl); other https links go to the
 *   system browser, plain http is blocked, and server redirects are
 *   re-checked because they bypass shouldOverrideUrlLoading.
 * - OAuth popups (window.open / target=_blank, e.g. Google, Apple or
 *   Microsoft sign-in) open in a child WebView inside THIS profile's
 *   process/data directory, under the same allowlist — never in a
 *   shared/global session.
 * - Google may still refuse sign-in inside an embedded WebView
 *   ("This browser or app may not be secure"). That is Google policy;
 *   this app does not spoof a browser identity to bypass it. A hint
 *   banner explains the honest options, and "Open in browser" opens
 *   the official site externally — with the caveat that a browser
 *   login does NOT sign in this isolated profile.
 * - Load/SSL/renderer failures show a persistent error panel with
 *   Retry / Open in browser / Dismiss instead of a blank page.
 * - File uploads (onShowFileChooser) open the system picker — plus a
 *   camera option when the page asks for capture — and only the file
 *   the user explicitly picks is handed to the page. Cancelling
 *   always answers the page with null so it never hangs.
 * - Mic/camera (onPermissionRequest) are granted only to an
 *   allowlisted official origin and only for audio/video capture,
 *   after the Android runtime permission; every other origin and
 *   resource (geolocation, notifications, MIDI, …) is denied. This
 *   matches the desktop build's media-only permission handler.
 *
 * The user logs in ONLY on the official website shown here.
 * This app never reads, stores or transmits passwords.
 */
open class ProfileActivity : AppCompatActivity() {

    private lateinit var webView: WebView
    private lateinit var drawer: SwitchDrawer
    private lateinit var progress: ProgressBar
    private lateinit var rootLayout: FrameLayout
    private lateinit var errorPanel: LinearLayout
    private lateinit var errorTitle: TextView
    private lateinit var errorBody: TextView
    private lateinit var googleHint: LinearLayout
    private var currentSlot: Int = 0
    private var serviceName: String = ""
    private var popupContainer: View? = null
    private var popupWebView: WebView? = null
    private var retryUrl: String? = null
    private var rendererGone: Boolean = false
    private var googleHintShown: Boolean = false
    private var clearFinished: Boolean = false
    // Pending WebView callbacks: exactly one each, always answered
    // (grant/deny, URIs/null) so pages never hang waiting.
    private var filePathCallback: ValueCallback<Array<Uri>>? = null
    private var captureFile: File? = null
    private var captureUri: Uri? = null
    private var pendingPermissionRequest: PermissionRequest? = null
    private var pendingAllowedResources: List<String> = emptyList()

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

    private fun startUrl(): String =
        ProfileStore.services[serviceName] ?: ProfileStore.services.values.first()

    @SuppressLint("SetJavaScriptEnabled")
    @Suppress("DEPRECATION") // savePassword below: explicitly disabled
    private fun configureWebView(view: WebView) {
        view.setBackgroundColor(MatteTheme.BG)
        // Hardware layer: smoother scrolling/animation on most devices.
        view.setLayerType(View.LAYER_TYPE_HARDWARE, null)
        view.settings.apply {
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
            // OAuth sign-in (Google/Apple/Microsoft/Meta) commonly opens
            // a popup window; without multiple-window support that tap
            // dead-ends. Popups are handled in onCreateWindow below and
            // stay inside this profile under the same allowlist.
            javaScriptCanOpenWindowsAutomatically = true
            setSupportMultipleWindows(true)
            // Data saver (settings): skip images on slow/expensive data.
            // Note: this can also hide captcha images during login.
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
        CookieManager.getInstance().setAcceptThirdPartyCookies(view, true)
    }

    private fun makeWebViewClient(isPopup: Boolean): WebViewClient =
        object : WebViewClient() {
            override fun shouldOverrideUrlLoading(
                view: WebView, request: WebResourceRequest
            ): Boolean {
                val uri = request.url
                return when (uri.scheme?.lowercase()) {
                    "https" -> {
                        // Subframes (captcha/embeds) are not navigation.
                        if (!request.isForMainFrame) {
                            false
                        } else if (ProfileStore.isAllowedProfileUrl(
                                serviceName, uri.toString()
                            )
                        ) {
                            false // official host: stay in the profile
                        } else {
                            // Off-allowlist: never load inside the profile,
                            // where a look-alike login page could harvest a
                            // typed password. Hand it to the system browser,
                            // which shows its URL.
                            openExternal(uri)
                            if (isPopup) closePopup()
                            true
                        }
                    }
                    "http" -> {
                        // Plain http never loads in-profile and is not
                        // handed out either (https-only external handoff,
                        // matching the desktop build).
                        if (request.isForMainFrame) {
                            Toast.makeText(
                                this@ProfileActivity,
                                "Blocked an insecure (http) link",
                                Toast.LENGTH_SHORT
                            ).show()
                            if (isPopup) closePopup()
                        }
                        true
                    }
                    "mailto", "tel", "sms" -> {
                        openExternal(uri)
                        true
                    }
                    // Block intent://, file://, javascript: etc. from pages.
                    else -> true
                }
            }

            override fun onPageStarted(view: WebView, url: String?, favicon: Bitmap?) {
                progress.visibility = View.VISIBLE
                progress.progress = 10
                // Redirects bypass shouldOverrideUrlLoading: re-check
                // here. Blocked redirects are never opened externally
                // (no user gesture behind a redirect).
                val scheme = url?.substringBefore(':')?.lowercase()
                if ((scheme == "https" || scheme == "http") &&
                    !ProfileStore.isAllowedProfileUrl(serviceName, url)
                ) {
                    view.stopLoading()
                    progress.visibility = View.GONE
                    if (isPopup) {
                        closePopup()
                        Toast.makeText(
                            this@ProfileActivity,
                            "Blocked a sign-in redirect away from the official site",
                            Toast.LENGTH_LONG
                        ).show()
                    } else if (view.canGoBack()) {
                        view.goBack()
                        Toast.makeText(
                            this@ProfileActivity,
                            "Blocked a redirect away from the official site",
                            Toast.LENGTH_LONG
                        ).show()
                    } else {
                        showError(
                            "Redirect blocked",
                            "The official site tried to redirect this profile " +
                                "to a host that is not on its official list, so " +
                                "it was not loaded here. Tap Retry to load the " +
                                "official site again.",
                            startUrl()
                        )
                    }
                }
            }

            override fun onPageFinished(view: WebView, url: String?) {
                progress.visibility = View.GONE
                CookieManager.getInstance().flush()
                // One honest hint when Google sign-in is on screen: it
                // may refuse embedded browsers, and the user should know
                // their options before typing anything.
                val host = try {
                    Uri.parse(url).host?.lowercase()
                } catch (e: Exception) {
                    null
                }
                if (!googleHintShown && host == "accounts.google.com" &&
                    ::googleHint.isInitialized
                ) {
                    googleHintShown = true
                    googleHint.visibility = View.VISIBLE
                }
            }

            override fun onReceivedError(
                view: WebView, request: WebResourceRequest, error: WebResourceError
            ) {
                if (request.isForMainFrame) {
                    progress.visibility = View.GONE
                    if (isPopup) closePopup()
                    // Retry only an allowlisted URL; never echo a failing
                    // OAuth URL (it can carry codes/tokens) anywhere.
                    val failed = request.url.toString()
                    showError(
                        "Page failed to load",
                        "Check your connection, then tap Retry. If the " +
                            "official site keeps failing here, you can open " +
                            "it in your system browser instead — note that " +
                            "logging in there does not sign in this " +
                            "isolated profile.",
                        if (ProfileStore.isAllowedProfileUrl(serviceName, failed)) {
                            failed
                        } else {
                            startUrl()
                        }
                    )
                }
            }

            override fun onReceivedHttpError(
                view: WebView,
                request: WebResourceRequest,
                errorResponse: WebResourceResponse
            ) {
                // The page body may still be usable (e.g. a challenge
                // page), so warn without covering it.
                if (request.isForMainFrame && errorResponse.statusCode >= 400) {
                    Toast.makeText(
                        this@ProfileActivity,
                        "The site returned HTTP ${errorResponse.statusCode}. " +
                            "If the page looks broken, tap ↻ to retry.",
                        Toast.LENGTH_LONG
                    ).show()
                }
            }

            override fun onReceivedSslError(
                view: WebView, handler: SslErrorHandler, error: SslError
            ) {
                // Never proceed past a certificate error on a login page.
                handler.cancel()
                progress.visibility = View.GONE
                if (isPopup) closePopup()
                showError(
                    "Secure connection failed",
                    "The site's certificate could not be verified, so the " +
                        "page was not loaded. Check the device date/time " +
                        "and your connection, then tap Retry. Never enter " +
                        "your password on a page with a certificate warning.",
                    startUrl()
                )
            }

            override fun onRenderProcessGone(
                view: WebView, detail: RenderProcessGoneDetail
            ): Boolean {
                progress.visibility = View.GONE
                if (isPopup || view !== webView) {
                    closePopup()
                    Toast.makeText(
                        this@ProfileActivity,
                        "The sign-in window closed unexpectedly. Tap the " +
                            "sign-in button again to retry.",
                        Toast.LENGTH_LONG
                    ).show()
                } else {
                    rendererGone = true
                    showError(
                        "Page stopped unexpectedly",
                        "The web page process ended (often low memory). " +
                            "Tap Retry to reopen this profile — your login " +
                            "session is stored in this profile and is not " +
                            "cleared by this.",
                        null // Retry recreates the activity
                    )
                }
                return true // handled; do not crash the app process
            }
        }

    private fun makeChromeClient(isPopup: Boolean): WebChromeClient =
        object : WebChromeClient() {
            override fun onProgressChanged(view: WebView, newProgress: Int) {
                progress.progress = newProgress
                progress.visibility =
                    if (newProgress in 1..99) View.VISIBLE else View.GONE
            }

            override fun onCreateWindow(
                view: WebView,
                isDialog: Boolean,
                isUserGesture: Boolean,
                resultMsg: Message
            ): Boolean {
                // One popup level only (OAuth); nested popups are refused
                // rather than stacking untracked windows.
                if (isPopup) return false
                return openPopup(resultMsg)
            }

            override fun onCloseWindow(window: WebView) {
                if (window === popupWebView) closePopup()
            }

            override fun onShowFileChooser(
                webView: WebView?,
                filePathCallback: ValueCallback<Array<Uri>>?,
                fileChooserParams: FileChooserParams?
            ): Boolean {
                if (filePathCallback == null) return false
                return this@ProfileActivity.showFileChooser(
                    filePathCallback, fileChooserParams
                )
            }

            override fun onPermissionRequest(request: PermissionRequest) {
                handlePermissionRequest(request)
            }

            override fun onPermissionRequestCanceled(
                request: PermissionRequest?
            ) {
                if (pendingPermissionRequest === request) {
                    pendingPermissionRequest = null
                    pendingAllowedResources = emptyList()
                }
            }
        }

    // ---- file chooser: system picker (+ camera capture on request) ----
    /**
     * The page only hints at accept types; the user picks the file in
     * the system picker and only that URI goes back to the page.
     * Capture (camera) is offered when the page asks for it, writing
     * to a cache file exposed through FileProvider grants only.
     */
    @Suppress("DEPRECATION") // startActivityForResult, as in MainActivity
    private fun showFileChooser(
        callback: ValueCallback<Array<Uri>>,
        params: WebChromeClient.FileChooserParams?
    ): Boolean {
        // A new request supersedes a stale one: answer the old page
        // with null instead of leaving it hanging.
        cancelFileChooser()
        filePathCallback = callback
        val mimeTypes = Wave3.chooserMimeTypes(params?.acceptTypes)
        val pick = Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
            addCategory(Intent.CATEGORY_OPENABLE)
            type = if (mimeTypes.size == 1) mimeTypes[0] else "*/*"
            if (mimeTypes.size > 1) {
                putExtra(
                    Intent.EXTRA_MIME_TYPES, mimeTypes.toTypedArray()
                )
            }
            if (params?.mode ==
                WebChromeClient.FileChooserParams.MODE_OPEN_MULTIPLE
            ) {
                putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true)
            }
        }
        val chooser = Intent.createChooser(
            pick, params?.title?.toString()?.takeIf { it.isNotBlank() }
                ?: "Choose a file to upload"
        )
        if (params?.isCaptureEnabled == true) {
            makeCaptureIntent(mimeTypes)?.let { capture ->
                chooser.putExtra(
                    Intent.EXTRA_INITIAL_INTENTS, arrayOf(capture)
                )
            }
        }
        return try {
            startActivityForResult(chooser, REQUEST_FILE_CHOOSER)
            true
        } catch (e: Exception) {
            cancelFileChooser()
            Toast.makeText(
                this, "No file app available for upload",
                Toast.LENGTH_LONG
            ).show()
            true // handled: the page was answered with null
        }
    }

    /** Camera intent for image/video capture, or null if unavailable. */
    private fun makeCaptureIntent(mimeTypes: List<String>): Intent? {
        val video = mimeTypes.any { it.startsWith("video/") }
        val image = mimeTypes.any {
            it.startsWith("image/") || it == "*/*"
        }
        if (!video && !image) return null
        return try {
            val dir = File(cacheDir, "capture").apply { mkdirs() }
            val file = File(
                dir,
                "capture_${System.currentTimeMillis()}" +
                    if (video) ".mp4" else ".jpg"
            )
            val uri = FileProvider.getUriForFile(
                this, "$packageName.fileprovider", file
            )
            captureFile = file
            captureUri = uri
            Intent(
                if (video) {
                    MediaStore.ACTION_VIDEO_CAPTURE
                } else {
                    MediaStore.ACTION_IMAGE_CAPTURE
                }
            ).apply {
                putExtra(MediaStore.EXTRA_OUTPUT, uri)
                clipData = ClipData.newUri(contentResolver, "capture", uri)
                addFlags(
                    Intent.FLAG_GRANT_WRITE_URI_PERMISSION or
                        Intent.FLAG_GRANT_READ_URI_PERMISSION
                )
            }
        } catch (e: Exception) {
            captureFile = null
            captureUri = null
            null
        }
    }

    private fun cancelFileChooser() {
        filePathCallback?.onReceiveValue(null)
        filePathCallback = null
        captureFile?.takeIf { it.length() == 0L }?.delete()
        captureFile = null
        captureUri = null
    }

    private fun deliverFileChooser(uris: Array<Uri>?) {
        val callback = filePathCallback
        filePathCallback = null
        if (uris.isNullOrEmpty()) {
            captureFile?.takeIf { it.length() == 0L }?.delete()
        }
        captureFile = null
        captureUri = null
        callback?.onReceiveValue(uris)
    }

    @Deprecated("Deprecated in Java")
    override fun onActivityResult(
        requestCode: Int, resultCode: Int, data: Intent?
    ) {
        super.onActivityResult(requestCode, resultCode, data)
        if (requestCode != REQUEST_FILE_CHOOSER) return
        if (resultCode != Activity.RESULT_OK) {
            cancelFileChooser()
            return
        }
        val uris = mutableListOf<Uri>()
        val clip = data?.clipData
        if (clip != null) {
            for (i in 0 until clip.itemCount) {
                clip.getItemAt(i)?.uri?.let { uris.add(it) }
            }
        }
        if (uris.isEmpty()) data?.data?.let { uris.add(it) }
        if (uris.isEmpty()) {
            // Camera capture writes to our file and returns no data URI.
            val file = captureFile
            val uri = captureUri
            if (file != null && uri != null && file.length() > 0L) {
                uris.add(uri)
            }
        }
        deliverFileChooser(
            if (uris.isEmpty()) null else uris.toTypedArray()
        )
    }

    // ---- mic/camera: official origin + runtime permission only ----
    private fun handlePermissionRequest(request: PermissionRequest) {
        val originAllowed = ProfileStore.isAllowedProfileUrl(
            serviceName, request.origin?.toString()
        )
        val allowed = Wave3.allowedWebResources(
            request.resources.toList(), originAllowed
        )
        if (allowed.isEmpty()) {
            request.deny()
            val wantedMedia = request.resources.any {
                it == Wave3.RESOURCE_AUDIO_CAPTURE ||
                    it == Wave3.RESOURCE_VIDEO_CAPTURE
            }
            if (wantedMedia && !originAllowed) {
                Toast.makeText(
                    this,
                    "Blocked a microphone/camera request from a site " +
                        "that is not on this profile's official list",
                    Toast.LENGTH_LONG
                ).show()
            }
            return
        }
        val runtimePermissions = allowed.map {
            if (it == Wave3.RESOURCE_AUDIO_CAPTURE) {
                Manifest.permission.RECORD_AUDIO
            } else {
                Manifest.permission.CAMERA
            }
        }.distinct()
        val missing = runtimePermissions.filter {
            ContextCompat.checkSelfPermission(this, it) !=
                android.content.pm.PackageManager.PERMISSION_GRANTED
        }
        if (missing.isEmpty()) {
            request.grant(allowed.toTypedArray())
            return
        }
        // One pending request at a time; deny the superseded one.
        pendingPermissionRequest?.deny()
        pendingPermissionRequest = request
        pendingAllowedResources = allowed
        requestPermissions(missing.toTypedArray(), REQUEST_MEDIA_PERMISSION)
    }

    override fun onRequestPermissionsResult(
        requestCode: Int,
        permissions: Array<out String>,
        grantResults: IntArray
    ) {
        super.onRequestPermissionsResult(
            requestCode, permissions, grantResults
        )
        if (requestCode != REQUEST_MEDIA_PERMISSION) return
        val request = pendingPermissionRequest ?: return
        val allowed = pendingAllowedResources
        pendingPermissionRequest = null
        pendingAllowedResources = emptyList()
        // Grant only the resources whose runtime permission is now held
        // (mic can be granted while camera is refused, and vice versa).
        val granted = allowed.filter { resource ->
            val permission = if (
                resource == Wave3.RESOURCE_AUDIO_CAPTURE
            ) {
                Manifest.permission.RECORD_AUDIO
            } else {
                Manifest.permission.CAMERA
            }
            ContextCompat.checkSelfPermission(this, permission) ==
                android.content.pm.PackageManager.PERMISSION_GRANTED
        }
        if (granted.isEmpty()) {
            request.deny()
            Toast.makeText(
                this,
                "Microphone/camera permission was not granted, so the " +
                    "site cannot use it in this profile",
                Toast.LENGTH_LONG
            ).show()
        } else {
            request.grant(granted.toTypedArray())
        }
    }

    /** OAuth popup: child WebView in this same isolated profile. */
    private fun openPopup(resultMsg: Message): Boolean {
        closePopup()
        val child = WebView(this).apply {
            contentDescription = "Official sign-in window. " +
                "Log in only on the official site shown here."
        }
        configureWebView(child)
        child.webViewClient = makeWebViewClient(isPopup = true)
        child.webChromeClient = makeChromeClient(isPopup = true)

        val bar = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setBackgroundColor(MatteTheme.CARD)
            setPadding(24, 8, 8, 8)
            addView(TextView(this@ProfileActivity).apply {
                text = "Official sign-in window"
                setTextColor(MatteTheme.INK)
                textSize = 15f
                maxLines = 1
                ellipsize = android.text.TextUtils.TruncateAt.END
                layoutParams = LinearLayout.LayoutParams(0, -2, 1f)
            })
            addView(Button(this@ProfileActivity).apply {
                matteButton()
                text = "✕"
                isSingleLine = true
                contentDescription = "Close sign-in window"
                setPadding(dp(8), 0, dp(8), 0)
                layoutParams = LinearLayout.LayoutParams(dp(48), dp(48))
                setOnClickListener { closePopup() }
            })
        }
        val container = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setBackgroundColor(MatteTheme.BG)
            addView(
                bar,
                LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT
                )
            )
            addView(
                child,
                LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT, 0, 1f
                )
            )
        }
        val transport = resultMsg.obj as? WebView.WebViewTransport
        if (transport == null) {
            child.destroy()
            return false
        }
        popupWebView = child
        popupContainer = container
        rootLayout.addView(
            container,
            FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT
            )
        )
        if (::drawer.isInitialized) drawer.bringToFront()
        transport.webView = child
        resultMsg.sendToTarget()
        return true
    }

    private fun closePopup() {
        val container = popupContainer
        val child = popupWebView
        popupContainer = null
        popupWebView = null
        if (container != null) rootLayout.removeView(container)
        if (child != null) {
            child.stopLoading()
            child.webChromeClient = null
            child.destroy()
        }
    }

    private fun openExternal(uri: Uri) {
        try {
            startActivity(Intent(Intent.ACTION_VIEW, uri))
        } catch (e: Exception) {
            Toast.makeText(
                this,
                "No app can open that link",
                Toast.LENGTH_SHORT
            ).show()
        }
    }

    /**
     * Open the clean official start URL in the system browser. Never the
     * current/failing URL: it can carry OAuth codes or tokens. A login
     * there uses the browser's session, not this profile's.
     */
    private fun openOfficialInBrowser() {
        openExternal(Uri.parse(startUrl()))
    }

    private fun showError(title: String, body: String, retry: String?) {
        if (!::errorPanel.isInitialized) {
            Toast.makeText(this, title, Toast.LENGTH_LONG).show()
            return
        }
        errorTitle.text = title
        errorBody.text = body
        retryUrl = retry
        errorPanel.visibility = View.VISIBLE
        errorPanel.bringToFront()
        if (::drawer.isInitialized) drawer.bringToFront()
        errorPanel.announceForAccessibility("$title. $body")
    }

    private fun hideError() {
        if (::errorPanel.isInitialized) errorPanel.visibility = View.GONE
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        // Slot/profileId are validated, never trusted raw: the id becomes
        // the WebView data-directory suffix for this process.
        currentSlot = intent.getIntExtra("slot", 0)
            .takeIf { it in 0 until ProfileStore.MAX_PROFILES } ?: 0
        val profileId = "profile_$currentSlot"
        // MUST be called before any WebView is created in this process.
        WebView.setDataDirectorySuffix(profileId)

        val clearData = intent.getBooleanExtra("clearData", false)
        // The stored profile for this slot is the source of truth for
        // service/title; intent extras can be stale (profile edited or
        // deleted since the intent was built). An unknown service must
        // never silently load a different service in this slot's session.
        val stored = ProfileStore.loadProfiles(this)
            .firstOrNull { it.slot == currentSlot }
        serviceName = stored?.service
            ?: intent.getStringExtra("service").orEmpty()
                .takeIf { it in ProfileStore.services }.orEmpty()
        val profileTitle = stored?.name
            ?: intent.getStringExtra("title") ?: "Profile"
        title = profileTitle
        if (!clearData && serviceName !in ProfileStore.services) {
            Toast.makeText(
                this,
                "That profile no longer exists",
                Toast.LENGTH_LONG
            ).show()
            finish()
            return
        }

        webView = WebView(this).apply {
            contentDescription = "$profileTitle web page. " +
                "Log in only on the official site shown here."
        }
        configureWebView(webView)
        webView.webViewClient = makeWebViewClient(isPopup = false)
        webView.webChromeClient = makeChromeClient(isPopup = false)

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

        val topBar = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setBackgroundColor(MatteTheme.CARD)
            setPadding(16, 10, 16, 10)
        }
        topBar.addView(Button(this).apply {
            matteButton()
            text = "☰"
            isSingleLine = true
            textSize = 24f
            contentDescription = getString(R.string.open_switcher)
            setPadding(dp(8), 0, dp(8), 0)
            layoutParams = LinearLayout.LayoutParams(dp(48), dp(48))
            setOnClickListener { showDrawer() }
        })
        if (stored != null) {
            topBar.addView(TextView(this).asAvatar(stored, dp(40)))
        }
        topBar.addView(TextView(this).apply {
            val group = stored?.group?.trim().orEmpty()
            text = "  " + (if (stored?.favorite == true) "★ " else "") +
                (if (stored?.pinned == true) "📌 " else "") +
                profileTitle +
                (if (serviceName.isNotEmpty()) "\n  $serviceName" else "") +
                (if (group.isNotEmpty()) " · $group" else "")
            textSize = 16f * ProfileStore.fontScale(this@ProfileActivity)
            setTextColor(MatteTheme.INK)
            maxLines = 2
            ellipsize = android.text.TextUtils.TruncateAt.END
            contentDescription = "Current profile: $profileTitle" +
                (if (serviceName.isNotEmpty()) ", $serviceName" else "") +
                (if (group.isNotEmpty()) ", group $group" else "") +
                (if (stored?.favorite == true) {
                    ", " + getString(R.string.favorite_label)
                } else {
                    ""
                }) +
                if (stored?.pinned == true) {
                    ", " + getString(R.string.pinned_label)
                } else {
                    ""
                }
            layoutParams = LinearLayout.LayoutParams(0, -2, 1f)
        })
        topBar.addView(Button(this).apply {
            matteButton()
            text = "🌐"
            isSingleLine = true
            textSize = 18f
            contentDescription = "Open the official site in your system " +
                "browser. Logging in there does not sign in this profile."
            setPadding(dp(8), 0, dp(8), 0)
            layoutParams = LinearLayout.LayoutParams(dp(48), dp(48))
            setOnClickListener { openOfficialInBrowser() }
        })
        topBar.addView(Button(this).apply {
            matteButton()
            text = "↻"
            isSingleLine = true
            textSize = 20f
            contentDescription = getString(R.string.reload_page)
            setPadding(dp(8), 0, dp(8), 0)
            layoutParams = LinearLayout.LayoutParams(dp(48), dp(48))
            setOnClickListener {
                when {
                    popupWebView != null -> popupWebView?.reload()
                    rendererGone -> recreate()
                    else -> {
                        hideError()
                        webView.reload()
                    }
                }
            }
        })

        // Dismissible Google embedded-browser hint (shown once, when
        // accounts.google.com first loads in this profile).
        googleHint = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            visibility = View.GONE
            setBackgroundColor(MatteTheme.CARD2)
            setPadding(28, 20, 28, 20)
            addView(TextView(this@ProfileActivity).apply {
                text = "Google sign-in note: Google sometimes blocks " +
                    "sign-in inside embedded browsers (\"This browser or " +
                    "app may not be secure\"). If that happens, go back " +
                    "and use the service's email/code login if it offers " +
                    "one. Opening the official site in your browser is " +
                    "also an option, but that login stays in the browser " +
                    "— it does not sign in this isolated profile."
                setTextColor(MatteTheme.INK)
                textSize = 14f
            })
            addView(LinearLayout(this@ProfileActivity).apply {
                orientation = LinearLayout.HORIZONTAL
                setPadding(0, 16, 0, 0)
                addView(Button(this@ProfileActivity).apply {
                    matteButton()
                    text = "Open in browser"
                    isSingleLine = true
                    ellipsize = android.text.TextUtils.TruncateAt.END
                    contentDescription = "Open the official site in your " +
                        "system browser. That login does not sign in " +
                        "this profile."
                    layoutParams = LinearLayout.LayoutParams(0, dp(48), 1f)
                        .apply { rightMargin = dp(8) }
                    setOnClickListener { openOfficialInBrowser() }
                })
                addView(Button(this@ProfileActivity).apply {
                    matteButton()
                    text = "Dismiss"
                    isSingleLine = true
                    contentDescription = "Dismiss Google sign-in note"
                    layoutParams = LinearLayout.LayoutParams(0, dp(48), 1f)
                    setOnClickListener { googleHint.visibility = View.GONE }
                })
            })
        }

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
                googleHint,
                LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT
                )
            )
            addView(
                webView,
                LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT,
                    0,
                    1f
                )
            )
        }

        // Persistent error panel (network / SSL / renderer / blocked
        // redirect): Retry, official site in browser, or dismiss to
        // see whatever page is underneath.
        errorTitle = TextView(this).apply {
            setTextColor(MatteTheme.INK)
            textSize = 20f
        }
        errorBody = TextView(this).apply {
            setTextColor(MatteTheme.MUTED)
            textSize = 15f
            setPadding(0, 16, 0, 24)
        }
        errorPanel = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER_VERTICAL
            visibility = View.GONE
            setBackgroundColor(MatteTheme.BG)
            setPadding(56, 48, 56, 48)
            isClickable = true
            addView(errorTitle)
            addView(errorBody)
            addView(Button(this@ProfileActivity).apply {
                matteButton(
                    primary = true,
                    accent = MatteTheme.accentColor(
                        ProfileStore.accentIndex(this@ProfileActivity)
                    )
                )
                text = "Retry"
                contentDescription = "Retry loading the official site"
                matteFullWidth(dp(8))
                setOnClickListener {
                    hideError()
                    when {
                        rendererGone -> recreate()
                        retryUrl != null -> webView.loadUrl(retryUrl!!)
                        else -> webView.reload()
                    }
                }
            })
            addView(Button(this@ProfileActivity).apply {
                matteButton()
                text = "Open official site in browser"
                contentDescription = "Open the official site in your " +
                    "system browser. That login does not sign in this profile."
                matteFullWidth(dp(8))
                setOnClickListener { openOfficialInBrowser() }
            })
            addView(Button(this@ProfileActivity).apply {
                matteButton()
                text = "Dismiss"
                contentDescription = "Dismiss this message and show the page"
                matteFullWidth()
                setOnClickListener { hideError() }
            })
        }

        rootLayout = FrameLayout(this).apply {
            setBackgroundColor(MatteTheme.BG)
        }
        rootLayout.addView(
            content,
            FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT
            )
        )
        rootLayout.addView(
            errorPanel,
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
        rootLayout.addView(
            drawer,
            FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT
            )
        )
        setContentView(rootLayout)

        if (clearData) {
            clearProfileData()
            return
        }
        ProfileStore.setActiveSlot(this, currentSlot)
        // Derive the start URL from the service itself — never trust a
        // URL extra, and never load one service inside another's profile.
        val safeUrl = ProfileStore.services[serviceName]
            ?: ProfileStore.services.values.first()
        webView.loadUrl(safeUrl)
    }

    override fun onResume() {
        super.onResume()
        if (::webView.isInitialized && !rendererGone) webView.onResume()
        popupWebView?.onResume()
    }

    override fun onPause() {
        // Pause page timers/JS work while backgrounded; flush cookies so
        // the official-site login survives process death.
        if (::webView.isInitialized && !rendererGone) webView.onPause()
        popupWebView?.onPause()
        CookieManager.getInstance().flush()
        super.onPause()
    }

    override fun onDestroy() {
        // Never leave a page waiting on a dead activity.
        cancelFileChooser()
        pendingPermissionRequest?.deny()
        pendingPermissionRequest = null
        pendingAllowedResources = emptyList()
        closePopup()
        if (::webView.isInitialized) {
            (webView.parent as? android.view.ViewGroup)?.removeView(webView)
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

    /**
     * Wipe only this profile's isolated cookies/storage/cache, then
     * finish. Cookie removal is asynchronous: finish from its callback
     * (with a timed fallback) so the logout actually persists instead
     * of racing process teardown / the next open of this slot.
     */
    private fun clearProfileData() {
        WebStorage.getInstance().deleteAllData()
        webView.clearCache(true)
        webView.clearHistory()
        webView.clearFormData()
        webView.clearSslPreferences()
        val finishOnce = {
            if (!clearFinished) {
                clearFinished = true
                CookieManager.getInstance().flush()
                finish()
            }
        }
        CookieManager.getInstance().removeAllCookies { finishOnce() }
        Handler(Looper.getMainLooper()).postDelayed({ finishOnce() }, 3_000)
    }

    @Deprecated("Deprecated in Java")
    override fun onBackPressed() {
        when {
            ::drawer.isInitialized && drawer.isOpen() -> drawer.hide()
            popupWebView != null -> closePopup()
            ::errorPanel.isInitialized &&
                errorPanel.visibility == View.VISIBLE -> hideError()
            ::webView.isInitialized && !rendererGone &&
                webView.canGoBack() -> webView.goBack()
            else -> super.onBackPressed()
        }
    }

    private companion object {
        const val REQUEST_FILE_CHOOSER = 4201
        const val REQUEST_MEDIA_PERMISSION = 4202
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
