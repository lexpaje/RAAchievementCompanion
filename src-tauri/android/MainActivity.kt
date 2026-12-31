package io.github.lexpaje.tassei

import android.os.Bundle
import android.view.KeyEvent
import android.view.MotionEvent
import android.webkit.WebView
import androidx.activity.enableEdgeToEdge
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat

class MainActivity : TauriActivity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    enableEdgeToEdge()
    Second.onlyActivities = intent.getBooleanExtra("only_activities", false)
    super.onCreate(savedInstanceState)
  }

  override fun onWebViewCreate(webView: WebView) = Device.attach(this, webView)

  override fun onStart() {
    super.onStart()
    Second.start()
  }

  override fun onStop() {
    Second.stop()
    super.onStop()
  }

  override fun onDestroy() {
    Device.detach(this)
    super.onDestroy()
  }

  /** The whole screen, as in a game. A swipe from the edge brings Android's bars back. */
  override fun onWindowFocusChanged(hasFocus: Boolean) {
    super.onWindowFocusChanged(hasFocus)
    if (!hasFocus) return
    Device.focus()
    val bars = WindowCompat.getInsetsController(window, window.decorView)
    bars.systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
    bars.hide(WindowInsetsCompat.Type.systemBars())
  }

  override fun dispatchKeyEvent(event: KeyEvent): Boolean = Device.key(event) || super.dispatchKeyEvent(event)

  override fun dispatchGenericMotionEvent(event: MotionEvent): Boolean =
    Device.motion(event) || super.dispatchGenericMotionEvent(event)
}
