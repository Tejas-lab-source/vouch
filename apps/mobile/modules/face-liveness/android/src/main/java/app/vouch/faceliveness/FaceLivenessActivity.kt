package app.vouch.faceliveness

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import aws.smithy.kotlin.runtime.auth.awscredentials.Credentials
import aws.smithy.kotlin.runtime.auth.awscredentials.CredentialsProvider
import aws.smithy.kotlin.runtime.collections.Attributes
import com.amplifyframework.ui.liveness.ui.FaceLivenessDetector
import expo.modules.kotlin.Promise

/** Hosts the Amplify liveness detector full-screen for one check. */
class FaceLivenessActivity : ComponentActivity() {
  companion object {
    var pending: Promise? = null
  }

  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    val extras = intent.extras ?: return finishWith(null, "missing input")
    val credentials = StaticCredentials(
      extras.getString("accessKeyId") ?: "",
      extras.getString("secretAccessKey") ?: "",
      extras.getString("sessionToken") ?: "",
    )
    setContent {
      FaceLivenessDetector(
        sessionId = extras.getString("sessionId") ?: "",
        region = extras.getString("region") ?: "ap-south-1",
        credentialsProvider = credentials,
        onComplete = { finishWith("done", null) },
        onError = { error -> finishWith(null, error.message ?: "liveness error") },
      )
    }
  }

  private fun finishWith(status: String?, error: String?) {
    val promise = pending
    pending = null
    if (status != null) promise?.resolve(mapOf("status" to status))
    else promise?.reject("E_LIVENESS", error ?: "liveness error", null)
    finish()
  }
}

/** The STS credentials the API issued for this one check. */
class StaticCredentials(
  private val accessKeyId: String,
  private val secretAccessKey: String,
  private val sessionToken: String,
) : CredentialsProvider {
  override suspend fun resolve(attributes: Attributes): Credentials =
    Credentials(accessKeyId, secretAccessKey, sessionToken)
}
