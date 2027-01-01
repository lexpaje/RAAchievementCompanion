package io.github.lexpaje.tassei

import android.annotation.SuppressLint
import android.app.ActivityManager
import android.app.ActivityOptions
import android.app.Presentation
import android.content.Context
import android.content.Intent
import android.content.MutableContextWrapper
import android.graphics.Color
import android.graphics.Point
import android.hardware.display.DisplayManager
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.Message
import android.util.Log
import android.view.Display
import android.view.KeyEvent
import android.view.MotionEvent
import android.view.View
import android.view.ViewGroup
import android.view.Window
import android.view.WindowManager
import android.view.inputmethod.InputMethodManager
import android.webkit.ConsoleMessage
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.appcompat.app.AppCompatActivity
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat

/**
 * The other screen of a handheld that has two. The app's page opens a window (ui/src/second.ts), and that window is
 * shown here. Nothing depends on a brand or a display number: any screen that isn't ours and is switched on will do.
 */
object Second {
  private const val TAG = "TasseiSecond"
  private val ui = Handler(Looper.getMainLooper())
  private var owner: MainActivity? = null
  private var page: WebView? = null
  /** The page asked for the second screen. */
  private var wanted = false
  /** Tassei itself is on the screen now. */
  private var started = false

  /** Only for tests: act like a screen that takes nothing but activities. */
  var onlyActivities = false

  private var displayId = -1
  private var presentation: Shown? = null
  private var activity: SecondActivity? = null
  private var launching = false
  /** The window that the page opened, and the context that says which screen it is on. */
  private var view: WebView? = null
  private var where: MutableContextWrapper? = null

  fun attach(activity: MainActivity, webView: WebView) {
    owner = activity
    page = webView
    activity.getSystemService(DisplayManager::class.java).registerDisplayListener(displays, ui)
  }

  fun detach(from: MainActivity) {
    if (owner !== from) return
    from.getSystemService(DisplayManager::class.java).unregisterDisplayListener(displays)
    close(tell = false)
    wanted = false
    owner = null
    page = null
  }

  fun start() {
    started = true
    update()
  }

  /** Another app covers Tassei, so give its screen back too. The window stays, with all that was typed into it. */
  fun stop() {
    started = false
    presentation?.hide()
    activity?.let { leave(it) }
  }

  fun want(on: Boolean) = ui.post {
    // The page may have started again, so begin with a new window.
    close(tell = true)
    wanted = on
    update()
  }

  private val displays = object : DisplayManager.DisplayListener {
    override fun onDisplayAdded(id: Int) = later()
    override fun onDisplayRemoved(id: Int) = later()
    override fun onDisplayChanged(id: Int) = later()
    private fun later() {
      ui.removeCallbacks(look)
      ui.postDelayed(look, 300)
    }
  }
  private val look = Runnable { update() }

  /** The other screen, a built-in one first. Screens made by recording apps are private to those. */
  fun find(): Display? {
    val main = owner ?: return null
    @Suppress("DEPRECATION") val ours = main.windowManager.defaultDisplay.displayId
    return main.getSystemService(DisplayManager::class.java).displays
      .filter { it.displayId != ours && it.flags and Display.FLAG_PRIVATE == 0 && it.state != Display.STATE_OFF }
      .minByOrNull { if (it.flags and Display.FLAG_PRESENTATION == 0) 0 else 1 }
  }

  private fun update() {
    val main = owner ?: return
    if (!wanted || !started || main.isFinishing) return
    val display = find()
    if (display == null) return close(tell = true)
    if (display.displayId != displayId) close(tell = true)
    if (presentation != null) return presentation!!.show()
    if (activity != null || launching) return
    displayId = display.displayId
    Log.i(TAG, "second screen: display $displayId, ${display.name}, flags ${display.flags}")
    if (onlyActivities) return launch(main)
    try {
      val shown = Shown(main, display)
      shown.show()
      shown.setOnDismissListener { if (presentation === shown) close(tell = true) }
      presentation = shown
      place(shown.context) { shown.setContentView(it) }
    } catch (e: RuntimeException) {
      // Before Android 16 some built-in screens take only activities.
      Log.i(TAG, "no presentation there: $e")
      launch(main)
    }
  }

  private fun launch(main: MainActivity) {
    // Android 9 pauses the app on the first screen when another one opens.
    if (Build.VERSION.SDK_INT < 29) return close(tell = true)
    try {
      launching = true
      main.startActivity(
        Intent(main, SecondActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_NO_ANIMATION),
        ActivityOptions.makeBasic().setLaunchDisplayId(displayId).toBundle(),
      )
    } catch (e: RuntimeException) {
      Log.w(TAG, "no activity there either: $e")
      close(tell = true)
    }
  }

  fun opened(it: SecondActivity) {
    launching = false
    @Suppress("DEPRECATION") val at = it.windowManager.defaultDisplay.displayId
    // Some systems open it on the first screen after all, over the app.
    if (!wanted || !started || at != displayId) {
      Log.w(TAG, "opened on display $at instead of $displayId")
      leave(it)
      return if (at != displayId) giveUp() else Unit
    }
    activity = it
    place(it) { view -> it.setContentView(view) }
    ui.postDelayed({ focusMain() }, 300)
  }

  /** The person opened something else on the second screen. Tassei goes on with one, until it is opened again. */
  fun covered(it: SecondActivity) {
    if (activity === it && started) close(tell = true)
  }

  private fun leave(it: SecondActivity) {
    if (activity === it) activity = null
    (view?.parent as? ViewGroup)?.removeView(view)
    it.finishAndRemoveTask()
  }

  private fun giveUp() {
    wanted = false
    close(tell = true)
  }

  /** Puts the window on the screen that is there now, or asks the page to open one. */
  private fun place(context: Context, show: (View) -> Unit) {
    val old = view
    if (old != null) {
      where?.baseContext = context
      (old.parent as? ViewGroup)?.removeView(old)
      return show(old)
    }
    val main = page ?: return
    where = MutableContextWrapper(context)
    showIt = show
    main.settings.setSupportMultipleWindows(true)
    main.settings.javaScriptCanOpenWindowsAutomatically = true
    if (main.webChromeClient !is Windows) main.webChromeClient = Windows(main.webChromeClient)
    val size = Point()
    val display = owner?.getSystemService(DisplayManager::class.java)?.getDisplay(displayId) ?: return
    @Suppress("DEPRECATION") display.getRealSize(size)
    main.evaluateJavascript("window.__second && window.__second.open(${size.x}, ${size.y})", null)
  }

  private var showIt: ((View) -> Unit)? = null

  private fun close(tell: Boolean) {
    writing = false
    val (shown, other, old) = Triple(presentation, activity, view)
    presentation = null
    activity = null
    launching = false
    view = null
    where = null
    showIt = null
    displayId = -1
    if (tell && old != null) page?.evaluateJavascript("window.__second && window.__second.close()", null)
    (old?.parent as? ViewGroup)?.removeView(old)
    shown?.dismiss()
    other?.finishAndRemoveTask()
    // The page still takes its things out of the window.
    if (old != null) ui.postDelayed({ old.destroy() }, 1000)
  }

  /** Lets the page open its window. Everything else goes to the app's own client. */
  private class Windows(private val own: WebChromeClient?) : WebChromeClient() {
    override fun onConsoleMessage(message: ConsoleMessage): Boolean =
      own?.onConsoleMessage(message) ?: super.onConsoleMessage(message)

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreateWindow(from: WebView, dialog: Boolean, gesture: Boolean, result: Message): Boolean {
      val show = showIt ?: return false
      val context = where ?: return false
      showIt = null
      val opened = WebView(context)
      opened.settings.javaScriptEnabled = true
      opened.settings.domStorageEnabled = true
      opened.settings.useWideViewPort = true
      opened.settings.loadWithOverviewMode = true
      opened.settings.setSupportZoom(false)
      opened.settings.cacheMode = WebSettings.LOAD_NO_CACHE
      opened.isVerticalScrollBarEnabled = false
      // With Android's focus, its first button would be chosen whenever it is shown again. The page keeps its own.
      opened.isFocusable = false
      opened.isFocusableInTouchMode = false
      opened.setBackgroundColor(INK)
      opened.webViewClient = Files(from)
      opened.webChromeClient = this
      view = opened
      show(opened)
      (result.obj as WebView.WebViewTransport).webView = opened
      result.sendToTarget()
      Log.i(TAG, "the page has its window on display $displayId, ${if (presentation != null) "presentation" else "activity"}")
      return true
    }
  }

  /** Styles, letters and pictures come from inside the app, by way of its first window. */
  private class Files(private val main: WebView) : WebViewClient() {
    private val own = main.webViewClient
    override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? =
      if (request.isForMainFrame) null else own.shouldInterceptRequest(main, request)

    override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean = true
  }

  // Keyboard

  /** The keys stay with the first screen, also while someone types into a field on the second (ui/src/second.ts). */
  fun typing(on: Boolean) = ui.post {
    val main = page ?: return@post
    val keyboard = main.context.getSystemService(InputMethodManager::class.java) ?: return@post
    writing = on
    if (!on) {
      keyboard.hideSoftInputFromWindow(main.windowToken, 0)
      return@post backToMain()
    }
    showKeyboard(main, keyboard, 10)
  }

  private var writing = false

  /**
   * The touch may have brought Android's attention to the second screen, and it comes back only after a moment.
   * A keyboard asked for in that moment can be accepted and still not come, so this looks whether it did.
   */
  private fun showKeyboard(main: WebView, keyboard: InputMethodManager, tries: Int) {
    if (!writing) return
    val there = ViewCompat.getRootWindowInsets(main)?.isVisible(WindowInsetsCompat.Type.ime()) == true
    if (there || tries == 0) {
      Log.i(TAG, "keyboard: ${if (there) "there" else "didn't come"}, $tries tries left")
      return
    }
    focusMain()
    var asked = false
    if (owner?.hasWindowFocus() == true) {
      if (!main.hasFocus()) main.requestFocus()
      asked = keyboard.showSoftInput(main, 0)
      // Older versions can't tell whether it is there.
      if (asked && Build.VERSION.SDK_INT < 30) return
    }
    ui.postDelayed({ showKeyboard(main, keyboard, tries - 1) }, if (asked) 700 else 150)
  }

  /** Android can go on looking at the second screen for a while, or for good, and then buttons reach nothing. */
  private fun backToMain() {
    for (wait in longArrayOf(150, 600)) ui.postDelayed({ if (started) focusMain() }, wait)
  }

  /** After a touch on the second screen Android sends the buttons there. Take them back. */
  private fun focusMain() {
    val main = owner ?: return
    if (main.hasWindowFocus()) return
    try {
      main.getSystemService(ActivityManager::class.java).moveTaskToFront(main.taskId, 0)
    } catch (e: RuntimeException) {
      Log.i(TAG, "the first screen didn't get the focus: $e")
    }
  }

  /** A button that arrived on the second screen. */
  fun key(event: KeyEvent): Boolean {
    val used = Device.key(event)
    if (used && event.action == KeyEvent.ACTION_UP && activity != null) focusMain()
    return used
  }

  const val INK = 0xFF1B1512.toInt()

  /** The whole screen, without Android's bars. */
  fun fill(window: Window) {
    WindowCompat.setDecorFitsSystemWindows(window, false)
    window.statusBarColor = Color.TRANSPARENT
    window.navigationBarColor = Color.TRANSPARENT
    val bars = WindowCompat.getInsetsController(window, window.decorView)
    bars.systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
    bars.hide(WindowInsetsCompat.Type.systemBars())
  }

  private class Shown(owner: Context, display: Display) : Presentation(owner, display) {
    override fun onCreate(savedInstanceState: Bundle?) {
      super.onCreate(savedInstanceState)
      setCancelable(false)
      window?.let {
        it.setBackgroundDrawable(android.graphics.drawable.ColorDrawable(INK))
        it.addFlags(WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE)
        fill(it)
      }
    }

    override fun dispatchTouchEvent(event: MotionEvent): Boolean {
      if (event.actionMasked == MotionEvent.ACTION_UP) backToMain()
      return super.dispatchTouchEvent(event)
    }

    override fun dispatchKeyEvent(event: KeyEvent): Boolean = key(event) || super.dispatchKeyEvent(event)

    override fun dispatchGenericMotionEvent(event: MotionEvent): Boolean =
      Device.motion(event) || super.dispatchGenericMotionEvent(event)
  }
}

/** The same page, on screens that Android gives only to activities. */
class SecondActivity : AppCompatActivity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    window.setBackgroundDrawable(android.graphics.drawable.ColorDrawable(Second.INK))
    Second.opened(this)
  }

  override fun onWindowFocusChanged(hasFocus: Boolean) {
    super.onWindowFocusChanged(hasFocus)
    if (hasFocus) Second.fill(window)
  }

  override fun onStop() {
    Second.covered(this)
    super.onStop()
  }

  override fun dispatchKeyEvent(event: KeyEvent): Boolean = Second.key(event) || super.dispatchKeyEvent(event)

  override fun dispatchGenericMotionEvent(event: MotionEvent): Boolean =
    Device.motion(event) || super.dispatchGenericMotionEvent(event)
}
