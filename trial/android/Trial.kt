package io.github.lexpaje.raachievementcompanion.trial

import android.Manifest
import android.annotation.SuppressLint
import android.app.ActivityOptions
import android.app.Presentation
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.hardware.display.DisplayManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.os.Handler
import android.os.Looper
import android.os.storage.StorageManager
import android.os.storage.StorageVolume
import android.provider.Settings
import android.util.DisplayMetrics
import android.view.Display
import android.view.InputDevice
import android.view.KeyEvent
import android.view.MotionEvent
import android.view.View
import android.webkit.JavascriptInterface
import android.webkit.WebView
import org.json.JSONArray
import org.json.JSONObject
import kotlin.math.abs

/** The Android-only half of the trial. The page calls [Bridge]; events go back through window.__trial. */
object Trial {
  private val ui = Handler(Looper.getMainLooper())
  private var activity: MainActivity? = null
  private var page: WebView? = null
  private var presentation: Presentation? = null
  private var secondActivity: SecondActivity? = null
  private var second: WebView? = null
  @Volatile private var swapped = false
  private var message = "Waiting for the main screen"

  @SuppressLint("JavascriptInterface")
  fun attach(owner: MainActivity, webView: WebView) {
    activity = owner
    page = webView
    webView.addJavascriptInterface(Bridge(), "AndroidTrial")
    owner.getSystemService(DisplayManager::class.java).registerDisplayListener(displays, ui)
  }

  fun detach(owner: MainActivity) {
    if (activity !== owner) return
    owner.getSystemService(DisplayManager::class.java).unregisterDisplayListener(displays)
    closeSecond()
    activity = null
    page = null
  }

  private val displays = object : DisplayManager.DisplayListener {
    override fun onDisplayAdded(id: Int) = state("display $id added")
    override fun onDisplayRemoved(id: Int) = state("display $id removed")
    override fun onDisplayChanged(id: Int) {}
  }

  private fun send(type: String, data: JSONObject) {
    data.put("type", type)
    ui.post { page?.evaluateJavascript("window.__trial && window.__trial($data)", null) }
  }

  fun state(text: String) = send("state", JSONObject().put("text", text))

  // Second screen

  @SuppressLint("SetJavaScriptEnabled")
  fun secondPage(context: Context, method: String): View {
    val view = WebView(context)
    view.settings.javaScriptEnabled = true
    view.addJavascriptInterface(SecondBridge(), "SecondTrial")
    view.loadDataWithBaseURL(null, SECOND_HTML.replace("{{method}}", method), "text/html", "utf-8", null)
    second = view
    return view
  }

  fun secondOpened(opened: SecondActivity) {
    secondActivity = opened
    @Suppress("DEPRECATION")
    val id = opened.windowManager.defaultDisplay.displayId
    send("second", JSONObject().put("ok", true).put("text", "Android opened method 2 on display $id"))
  }

  fun secondClosed(closed: SecondActivity) {
    if (secondActivity !== closed) return
    secondActivity = null
    second = null
    state("second screen page closed")
  }

  private fun closeSecond() {
    presentation?.dismiss()
    presentation = null
    secondActivity?.finish()
    secondActivity = null
    second = null
  }

  private fun showSecond(method: Int, displayId: Int) {
    val owner = activity ?: return
    closeSecond()
    try {
      val display = owner.getSystemService(DisplayManager::class.java).getDisplay(displayId)
        ?: error("display $displayId is gone")
      if (method == 1) {
        val shown = TrialPresentation(owner, display)
        shown.show()
        presentation = shown
        send("second", JSONObject().put("ok", true).put("text", "Android opened method 1 on display $displayId"))
      } else {
        val intent = Intent(owner, SecondActivity::class.java)
          .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_MULTIPLE_TASK)
        owner.startActivity(intent, ActivityOptions.makeBasic().setLaunchDisplayId(displayId).toBundle())
      }
    } catch (e: Exception) {
      send(
        "second",
        JSONObject().put("ok", false)
          .put("text", "Method $method was refused: ${e.javaClass.simpleName}: ${e.message}"),
      )
    }
  }

  /** Method 1 for the second screen. Android 16 is the first to allow it on built-in displays. */
  private class TrialPresentation(owner: Context, display: Display) : Presentation(owner, display) {
    override fun onCreate(savedInstanceState: Bundle?) {
      super.onCreate(savedInstanceState)
      setContentView(secondPage(context, "Method 1"))
    }

    override fun dispatchKeyEvent(event: KeyEvent): Boolean =
      key(event, "second") || super.dispatchKeyEvent(event)

    override fun dispatchGenericMotionEvent(event: MotionEvent): Boolean =
      motion(event, "second") || super.dispatchGenericMotionEvent(event)
  }

  // Buttons

  private val moves = mapOf(
    KeyEvent.KEYCODE_DPAD_UP to "up",
    KeyEvent.KEYCODE_DPAD_DOWN to "down",
    KeyEvent.KEYCODE_DPAD_LEFT to "left",
    KeyEvent.KEYCODE_DPAD_RIGHT to "right",
    KeyEvent.KEYCODE_DPAD_CENTER to "ok",
    KeyEvent.KEYCODE_ENTER to "ok",
    KeyEvent.KEYCODE_BUTTON_L1 to "previous",
    KeyEvent.KEYCODE_BUTTON_R1 to "next",
  )

  /** Reports every button. The ones the app uses move the highlight instead of reaching the page. */
  fun key(event: KeyEvent, screen: String): Boolean {
    val move = when (event.keyCode) {
      // Some handhelds put A and B the other way round.
      KeyEvent.KEYCODE_BUTTON_A -> if (swapped) null else "ok"
      KeyEvent.KEYCODE_BUTTON_B -> if (swapped) "ok" else null
      else -> moves[event.keyCode]
    }
    if (event.action == KeyEvent.ACTION_DOWN) {
      if (event.repeatCount == 0) {
        pressed(
          KeyEvent.keyCodeToString(event.keyCode).removePrefix("KEYCODE_"),
          event.scanCode, event.device, screen,
        )
      }
      if (move != null && (event.repeatCount == 0 || move != "ok")) move(move)
    }
    // Other gamepad buttons stop here, or Android would turn B into Back and close the app.
    return move != null || KeyEvent.isGamepadButton(event.keyCode)
  }

  private var stick = ""
  private val axes = mapOf(
    MotionEvent.AXIS_Z to "RIGHT STICK X", MotionEvent.AXIS_RZ to "RIGHT STICK Y",
    MotionEvent.AXIS_LTRIGGER to "LEFT TRIGGER", MotionEvent.AXIS_RTRIGGER to "RIGHT TRIGGER",
    MotionEvent.AXIS_BRAKE to "BRAKE", MotionEvent.AXIS_GAS to "GAS",
  )
  private val held = mutableSetOf<Int>()

  fun motion(event: MotionEvent, screen: String): Boolean {
    if (!event.isFromSource(InputDevice.SOURCE_JOYSTICK) || event.action != MotionEvent.ACTION_MOVE) return false
    for ((axis, name) in axes) {
      if (abs(event.getAxisValue(axis)) < 0.3f) held.remove(axis)
      else if (abs(event.getAxisValue(axis)) > 0.6f && held.add(axis)) pressed(name, 0, event.device, screen)
    }
    fun direction(x: Float, y: Float) = when {
      y < -0.6f -> "up"
      y > 0.6f -> "down"
      x < -0.6f -> "left"
      x > 0.6f -> "right"
      else -> ""
    }
    val hat = direction(event.getAxisValue(MotionEvent.AXIS_HAT_X), event.getAxisValue(MotionEvent.AXIS_HAT_Y))
    val left = direction(event.x, event.y)
    val now = hat.ifEmpty { left }
    if (now != stick) {
      stick = now
      if (now.isNotEmpty()) {
        pressed((if (hat.isNotEmpty()) "HAT " else "LEFT STICK ") + now.uppercase(), 0, event.device, screen)
        move(now)
      }
    }
    return true
  }

  private fun pressed(name: String, scan: Int, device: InputDevice?, screen: String) = send(
    "button",
    JSONObject().put("name", name).put("scan", scan)
      .put("device", device?.name ?: "unknown").put("screen", screen),
  )

  private fun move(to: String) = send("move", JSONObject().put("to", to))

  private fun hidden(name: String, on: Any): String = try {
    on.javaClass.getMethod(name).invoke(on)?.toString() ?: "unknown"
  } catch (_: Throwable) {
    "unknown"
  }

  /** Android 11 is the first to tell apps where a drive is; older versions keep it private. */
  private fun folder(v: StorageVolume): String =
    if (Build.VERSION.SDK_INT >= 30) v.directory?.path ?: ""
    else hidden("getPath", v).takeIf { it.startsWith("/") } ?: ""

  private const val OLD_FILES = Manifest.permission.WRITE_EXTERNAL_STORAGE

  /** Called from the page on a background thread. */
  class Bridge {
    @JavascriptInterface
    fun device(): String = JSONObject()
      .put("maker", Build.MANUFACTURER).put("model", Build.MODEL).put("build", Build.DISPLAY)
      .put("android", Build.VERSION.RELEASE).put("sdk", Build.VERSION.SDK_INT)
      .put("abi", Build.SUPPORTED_ABIS.joinToString(" "))
      .put("webview", WebView.getCurrentWebViewPackage()?.versionName ?: "unknown")
      .toString()

    @JavascriptInterface
    fun displays(): String {
      val out = JSONArray()
      val owner = activity ?: return "[]"
      for (d in owner.getSystemService(DisplayManager::class.java).displays) {
        val size = DisplayMetrics()
        @Suppress("DEPRECATION") d.getRealMetrics(size)
        val flags = listOf(
          Display.FLAG_PRESENTATION to "presentation", Display.FLAG_PRIVATE to "private",
          Display.FLAG_SECURE to "secure", Display.FLAG_ROUND to "round",
        ).filter { d.flags and it.first != 0 }.map { it.second }
        out.put(
          JSONObject().put("id", d.displayId).put("name", d.name)
            .put("width", size.widthPixels).put("height", size.heightPixels).put("dpi", size.densityDpi)
            .put("hz", d.refreshRate.toDouble()).put("on", d.state == Display.STATE_ON)
            .put("flags", flags.joinToString(" ")).put("raw", d.flags)
            .put("kind", when (hidden("getType", d)) { "1" -> "built in"; "2" -> "external"; "4" -> "simulated"; else -> "unknown kind" }),
        )
      }
      return out.toString()
    }

    @JavascriptInterface
    fun show(method: Int, displayId: Int) { ui.post { showSecond(method, displayId) } }

    @JavascriptInterface
    fun close() { ui.post { closeSecond() } }

    @JavascriptInterface
    fun tell(text: String) {
      message = text
      ui.post { second?.evaluateJavascript("show(${JSONObject.quote(text)})", null) }
    }

    @JavascriptInterface
    fun hasFileAccess(): Boolean =
      if (Build.VERSION.SDK_INT >= 30) Environment.isExternalStorageManager()
      else activity?.checkSelfPermission(OLD_FILES) == PackageManager.PERMISSION_GRANTED

    @JavascriptInterface
    fun swap(on: Boolean) { swapped = on }

    @JavascriptInterface
    fun askFileAccess() {
      ui.post {
        val owner = activity ?: return@post
        if (Build.VERSION.SDK_INT < 30) {
          owner.requestPermissions(arrayOf(OLD_FILES)) { state("file access answered") }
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

    @JavascriptInterface
    fun volumes(): String {
      val out = JSONArray()
      val owner = activity ?: return "[]"
      for (v in owner.getSystemService(StorageManager::class.java).storageVolumes) {
        out.put(
          JSONObject().put("name", v.getDescription(owner)).put("path", folder(v))
            .put("removable", v.isRemovable).put("state", v.state),
        )
      }
      return out.toString()
    }

    @JavascriptInterface
    fun share(text: String) {
      ui.post {
        val intent = Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, text)
        activity?.startActivity(Intent.createChooser(intent, "Share the results"))
      }
    }
  }

  class SecondBridge {
    @JavascriptInterface
    fun ready() { ui.post { second?.evaluateJavascript("show(${JSONObject.quote(message)})", null) } }

    @JavascriptInterface
    fun tap(count: Int) = send("tap", JSONObject().put("count", count))
  }

  private const val SECOND_HTML = """<!doctype html><meta name="viewport" content="width=device-width">
<style>
body{margin:0;height:100vh;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:20px;
background:#111318;color:#e8eaf0;font:18px system-ui;text-align:center}
h1{font-size:28px;margin:0}p{margin:0;color:#a4a9b8}
button{font:600 20px system-ui;padding:18px 36px;border:0;border-radius:14px;background:#7aa2ff;color:#0b1020}
</style><h1>The second screen works</h1><p>{{method}}</p><p id="m"></p>
<button onclick="n++;this.textContent='Tapped '+n;SecondTrial.tap(n)">Tap me</button>
<script>let n=0;function show(t){document.getElementById('m').textContent=t}SecondTrial.ready()</script>"""
}
