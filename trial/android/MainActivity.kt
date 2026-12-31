package io.github.lexpaje.raachievementcompanion.trial

import android.os.Bundle
import android.view.KeyEvent
import android.view.MotionEvent
import android.webkit.WebView
import androidx.activity.enableEdgeToEdge

class MainActivity : TauriActivity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    enableEdgeToEdge()
    super.onCreate(savedInstanceState)
  }

  override fun onWebViewCreate(webView: WebView) {
    Trial.attach(this, webView)
  }

  override fun onResume() {
    super.onResume()
    Trial.state("main window resumed")
  }

  override fun onPause() {
    super.onPause()
    Trial.state("main window paused")
  }

  override fun onWindowFocusChanged(hasFocus: Boolean) {
    super.onWindowFocusChanged(hasFocus)
    Trial.state(if (hasFocus) "main window has focus" else "main window lost focus")
  }

  override fun onDestroy() {
    Trial.detach(this)
    super.onDestroy()
  }

  override fun dispatchKeyEvent(event: KeyEvent): Boolean =
    Trial.key(event, "main") || super.dispatchKeyEvent(event)

  override fun dispatchGenericMotionEvent(event: MotionEvent): Boolean =
    Trial.motion(event, "main") || super.dispatchGenericMotionEvent(event)
}
