package app.vouch.faceliveness

import android.content.Intent
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * Starts [FaceLivenessActivity] (Amplify's FaceLivenessDetector in Compose) with the API's
 * short-lived credentials and resolves when it finishes (Phase 15A, ADR 0032). The server
 * reads the result; this module never decides anything.
 */
class FaceLivenessModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("FaceLiveness")

    AsyncFunction("start") { input: Map<String, String>, promise: Promise ->
      val activity = appContext.currentActivity
        ?: return@AsyncFunction promise.reject("E_UI", "no activity", null)
      FaceLivenessActivity.pending = promise
      val intent = Intent(activity, FaceLivenessActivity::class.java)
      for ((key, value) in input) intent.putExtra(key, value)
      activity.startActivity(intent)
    }
  }
}
