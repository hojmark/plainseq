package me.hojmark.plainseq

import android.app.Activity
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import android.webkit.WebView
import androidx.core.content.FileProvider
import org.json.JSONObject
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest
import kotlin.concurrent.thread

/**
 * Updates a sideloaded app from its GitHub releases. The page only ever names a version, so it cannot
 * have anything else installed. Results are sent to it as `update:<step>` events.
 */
class Updater(private val activity: Activity, private val webView: WebView) {
  private val repository = BuildConfig.REPOSITORY
  private val apk get() = File(activity.cacheDir, "update.apk")

  /** Only release builds, as no other build is signed with the key of the releases. */
  fun available() = repository.isNotEmpty()

  /** Before Android 8 there is no permission per app, and the installer asks by itself. */
  fun allowed() = Build.VERSION.SDK_INT < Build.VERSION_CODES.O || activity.packageManager.canRequestPackageInstalls()

  fun openPermissionSettings() {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
    activity.startActivity(
      Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:${activity.packageName}"))
    )
  }

  fun check() = run("check") {
    val release = fetch("https://api.github.com/repos/$repository/releases/latest") { it.reader().readText() }
    JSONObject().put("version", JSONObject(release).getString("tag_name").removePrefix("v"))
  }

  fun download(version: String) = run("download") {
    require(Regex("[0-9A-Za-z.+-]+").matches(version)) { "Invalid version" }
    val name = "plainseq-$version-android-arm64.apk"
    val release = "https://github.com/$repository/releases/download/v$version"
    val sums = fetch("$release/SHA256SUMS") { it.reader().readText() }
    val expected = sums.lineSequence().map { it.split(Regex("\\s+")) }.firstOrNull { it.getOrNull(1) == name }?.first()
    val digest = MessageDigest.getInstance("SHA-256")
    fetch("$release/$name") { input ->
      apk.outputStream().use { output ->
        val buffer = ByteArray(65536)
        while (true) {
          val length = input.read(buffer)
          if (length < 0) break
          digest.update(buffer, 0, length)
          output.write(buffer, 0, length)
        }
      }
    }
    if (digest.digest().joinToString("") { "%02x".format(it) } != expected) {
      apk.delete()
      error("The download does not match its checksum")
    }
    JSONObject()
  }

  /** Android asks the user to confirm, and checks that the signature matches the installed app. */
  fun install() {
    val uri = FileProvider.getUriForFile(activity, "${activity.packageName}.fileprovider", apk)
    activity.startActivity(
      Intent(Intent.ACTION_VIEW)
        .setDataAndType(uri, "application/vnd.android.package-archive")
        .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
    )
  }

  private fun <T> fetch(url: String, read: (java.io.InputStream) -> T): T {
    val connection = URL(url).openConnection() as HttpURLConnection
    connection.connectTimeout = 15_000
    connection.readTimeout = 30_000
    try {
      if (connection.responseCode != 200) error("GitHub answered ${connection.responseCode}")
      return connection.inputStream.use(read)
    } finally {
      connection.disconnect()
    }
  }

  private fun run(step: String, work: () -> JSONObject) {
    thread {
      val detail = try {
        work()
      } catch (e: Exception) {
        JSONObject().put("error", e.message ?: e.javaClass.simpleName)
      }
      activity.runOnUiThread {
        webView.evaluateJavascript("window.dispatchEvent(new CustomEvent('update:$step',{detail:$detail}))", null)
      }
    }
  }
}
