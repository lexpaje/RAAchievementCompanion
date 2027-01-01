package io.github.lexpaje.tassei

import android.Manifest
import android.annotation.SuppressLint
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageInfo
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.os.storage.StorageManager
import android.os.storage.StorageVolume
import android.provider.Settings
import android.view.InputDevice
import android.view.KeyEvent
import android.view.MotionEvent
import android.webkit.JavascriptInterface
import android.webkit.WebView
import androidx.core.content.FileProvider
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.util.concurrent.ConcurrentHashMap

/** What only Android can do: file access, drives and buttons. The page calls [Bridge]; buttons go to window.__pad. */
object Device {
  private const val FILES = Manifest.permission.WRITE_EXTERNAL_STORAGE
  private val ui = Handler(Looper.getMainLooper())
  private var activity: MainActivity? = null
  private var page: WebView? = null
  private val answers = ConcurrentHashMap<String, String>()

  @SuppressLint("JavascriptInterface")
  fun attach(owner: MainActivity, webView: WebView) {
    activity = owner
    page = webView
    // The page sets its own width, so that one drawn pixel is a whole number of screen pixels.
    webView.settings.useWideViewPort = true
    webView.settings.loadWithOverviewMode = true
    webView.settings.setSupportZoom(false)
    webView.isVerticalScrollBarEnabled = false
    webView.isFocusable = true
    webView.isFocusableInTouchMode = true
    webView.requestFocus()
    webView.addJavascriptInterface(Bridge(), "AndroidDevice")
    Second.attach(owner, webView)
  }

  /** Without this the page doesn't know that it is in use, and shows no focus. */
  fun focus() {
    page?.let { if (!it.hasFocus()) it.requestFocus() }
  }

  fun detach(owner: MainActivity) {
    if (activity !== owner) return
    Second.detach(owner)
    activity = null
    page = null
  }

  private val buttons = mapOf(
    KeyEvent.KEYCODE_DPAD_UP to "up", KeyEvent.KEYCODE_DPAD_DOWN to "down",
    KeyEvent.KEYCODE_DPAD_LEFT to "left", KeyEvent.KEYCODE_DPAD_RIGHT to "right",
    KeyEvent.KEYCODE_DPAD_CENTER to "a", KeyEvent.KEYCODE_BUTTON_A to "a",
    KeyEvent.KEYCODE_BUTTON_B to "b", KeyEvent.KEYCODE_BUTTON_X to "x", KeyEvent.KEYCODE_BUTTON_Y to "y",
    KeyEvent.KEYCODE_BUTTON_L1 to "l1", KeyEvent.KEYCODE_BUTTON_R1 to "r1",
    KeyEvent.KEYCODE_BUTTON_L2 to "l2", KeyEvent.KEYCODE_BUTTON_R2 to "r2", KeyEvent.KEYCODE_BACK to "back",
  )

  fun key(event: KeyEvent): Boolean {
    val name = buttons[event.keyCode]
    if (name == null) {
      // Android would turn other gamepad buttons into something else, such as Back.
      return KeyEvent.isGamepadButton(event.keyCode)
    }
    val direction = event.keyCode in KeyEvent.KEYCODE_DPAD_UP..KeyEvent.KEYCODE_DPAD_RIGHT
    if (event.action == KeyEvent.ACTION_DOWN && (event.repeatCount == 0 || direction)) {
      if (name == "l2" || name == "r2") pull(name) else press(name)
    }
    return true
  }

  private var held = ""
  private var trigger = ""
  private var lastPull = 0L

  /** Other handhelds report them twice, as a button too. */
  private fun pull(name: String) {
    val now = SystemClock.uptimeMillis()
    if (now - lastPull > 120) press(name)
    lastPull = now
  }

  fun motion(event: MotionEvent): Boolean {
    if (!event.isFromSource(InputDevice.SOURCE_JOYSTICK) || event.action != MotionEvent.ACTION_MOVE) return false
    fun direction(x: Float, y: Float) = when {
      y < -0.6f -> "up"
      y > 0.6f -> "down"
      x < -0.6f -> "left"
      x > 0.6f -> "right"
      else -> ""
    }
    val now = direction(event.getAxisValue(MotionEvent.AXIS_HAT_X), event.getAxisValue(MotionEvent.AXIS_HAT_Y))
      .ifEmpty { direction(event.x, event.y) }
    // Many handhelds report L2 and R2 only as how far they are pressed.
    val pulled = when {
      maxOf(event.getAxisValue(MotionEvent.AXIS_LTRIGGER), event.getAxisValue(MotionEvent.AXIS_BRAKE)) > 0.5f -> "l2"
      maxOf(event.getAxisValue(MotionEvent.AXIS_RTRIGGER), event.getAxisValue(MotionEvent.AXIS_GAS)) > 0.5f -> "r2"
      else -> ""
    }
    if (pulled != trigger && pulled.isNotEmpty()) pull(pulled)
    trigger = pulled
    if (now == held) return true
    held = now
    ui.removeCallbacks(repeat)
    if (now.isNotEmpty()) {
      press(now)
      ui.postDelayed(repeat, 400)
    }
    return true
  }

  /** A held stick keeps moving, as a held D-pad does. */
  private val repeat = object : Runnable {
    override fun run() {
      if (held.isEmpty()) return
      press(held)
      ui.postDelayed(this, 90)
    }
  }

  private fun press(name: String) {
    focus()
    page?.evaluateJavascript("window.__pad ? window.__pad('$name') : false") { used ->
      // Back on a main screen leaves the app, as people expect.
      if (name == "back" && used != "true") activity?.moveTaskToBack(true)
    }
  }

  private fun canRead(): Boolean =
    if (Build.VERSION.SDK_INT >= 30) Environment.isExternalStorageManager()
    else activity?.checkSelfPermission(FILES) == PackageManager.PERMISSION_GRANTED

  /** Android 11 is the first to tell apps where a drive is; older versions keep it private. */
  private fun folder(v: StorageVolume): String? =
    if (Build.VERSION.SDK_INT >= 30) v.directory?.path
    else try {
      v.javaClass.getMethod("getPath").invoke(v) as? String
    } catch (_: Throwable) {
      if (v.isPrimary) @Suppress("DEPRECATION") Environment.getExternalStorageDirectory().path else null
    }

  /** Android 9 reads the key of a file only the old way. */
  @Suppress("DEPRECATION")
  private val signed = if (Build.VERSION.SDK_INT < 29) PackageManager.GET_SIGNATURES else PackageManager.GET_SIGNING_CERTIFICATES

  @Suppress("DEPRECATION")
  private fun signers(app: PackageInfo): Set<String> =
    (if (Build.VERSION.SDK_INT < 29) app.signatures else app.signingInfo?.apkContentsSigners)
      ?.mapNotNull { it?.toCharsString() }?.toSet() ?: emptySet()

  /** Called from the page, on a background thread. */
  class Bridge {
    @JavascriptInterface
    fun canReadFiles(): Boolean = canRead()

    @JavascriptInterface
    fun askForFiles() {
      ui.post {
        val owner = activity ?: return@post
        if (Build.VERSION.SDK_INT < 30) {
          owner.requestPermissions(arrayOf(FILES), 1)
          return@post
        }
        try {
          owner.startActivity(
            Intent(Settings.ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION, Uri.parse("package:${owner.packageName}")),
          )
        } catch (_: Exception) {
          owner.startActivity(Intent(Settings.ACTION_MANAGE_ALL_FILES_ACCESS_PERMISSION))
        }
      }
    }

    /** Which of these apps are installed, as {package: version}. The manifest has to name them too. */
    @JavascriptInterface
    fun installed(packages: String): String {
      val out = JSONObject()
      val apps = activity?.packageManager ?: return "{}"
      val names = JSONArray(packages)
      for (i in 0 until names.length()) {
        try {
          out.put(names.getString(i), apps.getPackageInfo(names.getString(i), 0).versionName ?: "")
        } catch (_: PackageManager.NameNotFoundException) {
        }
      }
      return out.toString()
    }

    /** Asks RetroArch which cores it has. Versions from March 2026 on answer; [cores] has the answer. */
    @JavascriptInterface
    fun askForCores(app: String) {
      val owner = activity ?: return
      answers.remove(app)
      ui.post {
        val listener = object : BroadcastReceiver() {
          override fun onReceive(context: Context, intent: Intent) {
            val names = intent.getStringArrayExtra("CORES") ?: return
            answers[app] = JSONArray(names.toList()).toString()
          }
        }
        val result = IntentFilter("com.retroarch.INSTALLED_CORES_RESULT")
        if (Build.VERSION.SDK_INT >= 33) owner.registerReceiver(listener, result, Context.RECEIVER_EXPORTED)
        else @Suppress("UnspecifiedRegisterReceiverFlag") owner.registerReceiver(listener, result)
        // Android keeps quiet towards apps that haven't been opened yet, unless told not to.
        owner.sendBroadcast(
          Intent("com.retroarch.QUERY_INSTALLED_CORES").setPackage(app).addFlags(Intent.FLAG_INCLUDE_STOPPED_PACKAGES),
        )
        ui.postDelayed({ try { owner.unregisterReceiver(listener) } catch (_: IllegalArgumentException) {} }, 5000)
      }
    }

    /**
     * Asks Android to install a new version of this app; Android then asks the user. Says "damaged"
     * or "signature" when that can't work: Android only accepts an update signed with the same key.
     */
    @JavascriptInterface
    fun install(path: String): String {
      val owner = activity ?: return "damaged"
      val apps = owner.packageManager
      val new = apps.getPackageArchiveInfo(path, signed)
      if (new?.packageName != owner.packageName) return "damaged"
      // Should the key not be readable, then Android's own screen says what is wrong.
      val key = signers(new)
      val ours = signers(apps.getPackageInfo(owner.packageName, signed))
      if (key.isNotEmpty() && key != ours) return "signature"
      val file = FileProvider.getUriForFile(owner, "${owner.packageName}.fileprovider", File(path))
      ui.post {
        owner.startActivity(
          Intent(Intent.ACTION_VIEW).setDataAndType(file, "application/vnd.android.package-archive")
            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK),
        )
      }
      return ""
    }

    /** RetroArch's answer as a list of file names, or nothing while there is none. */
    @JavascriptInterface
    fun cores(app: String): String = answers[app] ?: ""

    @JavascriptInterface
    fun hasSecond(): Boolean = Second.find() != null

    @JavascriptInterface
    fun second(on: Boolean) { Second.want(on) }

    @JavascriptInterface
    fun typing(on: Boolean) { Second.typing(on) }

    /** The device's own storage and any cards, as [{name, path}]. */
    @JavascriptInterface
    fun drives(): String {
      val out = JSONArray()
      val owner = activity ?: return "[]"
      for (v in owner.getSystemService(StorageManager::class.java).storageVolumes) {
        val path = folder(v) ?: continue
        if (v.state != Environment.MEDIA_MOUNTED) continue
        out.put(JSONObject().put("name", v.getDescription(owner)).put("path", path))
      }
      return out.toString()
    }
  }
}
