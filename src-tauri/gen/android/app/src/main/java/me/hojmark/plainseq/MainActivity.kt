package me.hojmark.plainseq

import android.Manifest
import android.app.AlertDialog
import android.content.Intent
import android.content.pm.PackageManager
import android.content.res.Configuration
import android.graphics.Color
import android.graphics.drawable.ColorDrawable
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.provider.Settings
import android.view.View
import android.webkit.JavascriptInterface
import android.webkit.WebView
import androidx.activity.enableEdgeToEdge
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat

class MainActivity : TauriActivity() {
  /** Chosen by the page, which knows the theme and accent color set in the app. */
  private var barColor: Int? = null
  private var barDark = false

  override fun onWebViewCreate(webView: WebView) {
    webView.addJavascriptInterface(Bridge(Updater(this, webView)), "PlainseqAndroid")
  }

  private inner class Bridge(private val updater: Updater) {
    @JavascriptInterface
    fun canUpdate() = updater.available()

    @JavascriptInterface
    fun canInstall() = updater.allowed()

    @JavascriptInterface
    fun allowInstall() = runOnUiThread { updater.openPermissionSettings() }

    @JavascriptInterface
    fun checkForUpdate() {
      updater.check()
    }

    @JavascriptInterface
    fun downloadUpdate(version: String) {
      updater.download(version)
    }

    @JavascriptInterface
    fun installUpdate() = runOnUiThread { updater.install() }

    @JavascriptInterface
    fun setBarColor(color: String, dark: Boolean) {
      runOnUiThread {
        barColor = runCatching { Color.parseColor(color) }.getOrNull() ?: return@runOnUiThread
        barDark = dark
        paintSystemBars(resources.configuration)
      }
    }
  }

  override fun onCreate(savedInstanceState: Bundle?) {
    enableEdgeToEdge()
    super.onCreate(savedInstanceState)
    paintSystemBars(resources.configuration)

    // Keep the page clear of the system bars, camera cutout and keyboard.
    ViewCompat.setOnApplyWindowInsetsListener(findViewById<View>(android.R.id.content)) { view, insets ->
      val bars = insets.getInsets(
        WindowInsetsCompat.Type.systemBars() or
          WindowInsetsCompat.Type.displayCutout() or
          WindowInsetsCompat.Type.ime()
      )
      view.setPadding(bars.left, bars.top, bars.right, bars.bottom)
      WindowInsetsCompat.CONSUMED
    }

    if (savedInstanceState == null) requestFileAccess()
  }

  // The activity is not recreated when dark mode is switched, so repaint by hand.
  override fun onConfigurationChanged(newConfig: Configuration) {
    super.onConfigurationChanged(newConfig)
    enableEdgeToEdge()
    paintSystemBars(newConfig)
  }

  /** The window shows through behind the system bars. Until the page reports, follow the system. */
  private fun paintSystemBars(configuration: Configuration) {
    val night = configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK == Configuration.UI_MODE_NIGHT_YES
    val color = barColor ?: Color.parseColor(if (night) "#002b36" else "#ffffff")
    window.setBackgroundDrawable(ColorDrawable(color))
    val dark = if (barColor == null) night else barDark
    WindowCompat.getInsetsController(window, window.decorView).apply {
      isAppearanceLightStatusBars = !dark
      isAppearanceLightNavigationBars = !dark
    }
  }

  private fun requestFileAccess() {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) {
      val permission = Manifest.permission.WRITE_EXTERNAL_STORAGE
      if (checkSelfPermission(permission) != PackageManager.PERMISSION_GRANTED) {
        requestPermissions(arrayOf(permission), 1)
      }
    } else if (!Environment.isExternalStorageManager()) {
      AlertDialog.Builder(this)
        .setTitle("File access needed")
        .setMessage("To open and save your notes, allow access to all files on the next screen.")
        .setPositiveButton("Continue") { _, _ ->
          startActivity(
            Intent(Settings.ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION, Uri.parse("package:$packageName"))
          )
        }
        .setNegativeButton("Not now", null)
        .show()
    }
  }
}
