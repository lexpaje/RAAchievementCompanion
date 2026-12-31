package io.github.lexpaje.raachievementcompanion.trial

import android.os.Bundle
import android.view.KeyEvent
import android.view.MotionEvent
import androidx.appcompat.app.AppCompatActivity

/** Method 2 for the second screen: an ordinary activity started on that display. */
class SecondActivity : AppCompatActivity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    setContentView(Trial.secondPage(this, "Method 2"))
    Trial.secondOpened(this)
  }

  override fun onDestroy() {
    Trial.secondClosed(this)
    super.onDestroy()
  }

  override fun dispatchKeyEvent(event: KeyEvent): Boolean =
    Trial.key(event, "second") || super.dispatchKeyEvent(event)

  override fun dispatchGenericMotionEvent(event: MotionEvent): Boolean =
    Trial.motion(event, "second") || super.dispatchGenericMotionEvent(event)
}
