import ExpoModulesCore
import FaceLiveness
import SwiftUI

/// Presents Amplify's FaceLivenessDetectorView full-screen with the API's short-lived
/// credentials and resolves when the check finishes (Phase 15A, ADR 0032). The server reads the
/// result; this module never decides anything.
public class FaceLivenessModule: Module {
  public func definition() -> ModuleDefinition {
    Name("FaceLiveness")

    AsyncFunction("start") { (input: [String: String], promise: Promise) in
      DispatchQueue.main.async {
        guard
          let sessionId = input["sessionId"], let region = input["region"],
          let key = input["accessKeyId"], let secret = input["secretAccessKey"],
          let token = input["sessionToken"]
        else {
          promise.reject("E_INPUT", "missing liveness input")
          return
        }
        let credentials = StaticCredentialsProvider(
          accessKeyId: key, secretAccessKey: secret, sessionToken: token)
        var host: UIHostingController<AnyView>?
        let view = FaceLivenessDetectorView(
          sessionID: sessionId,
          credentialsProvider: credentials,
          region: region,
          isPresented: .constant(true),
          onCompletion: { result in
            host?.dismiss(animated: true)
            switch result {
            case .success: promise.resolve(["status": "done"])
            case .failure(let error):
              if case .userCancelled = error { promise.resolve(["status": "cancelled"]) }
              else { promise.reject("E_LIVENESS", String(describing: error)) }
            }
          })
        host = UIHostingController(rootView: AnyView(view))
        host?.modalPresentationStyle = .fullScreen
        guard let root = UIApplication.shared.connectedScenes
          .compactMap({ ($0 as? UIWindowScene)?.keyWindow }).first?.rootViewController
        else {
          promise.reject("E_UI", "no window")
          return
        }
        root.present(host!, animated: true)
      }
    }
  }
}

/// Supplies the STS credentials the API issued for this one check.
struct StaticCredentialsProvider: AWSCredentialsProvider {
  let accessKeyId: String
  let secretAccessKey: String
  let sessionToken: String
  func fetchAWSCredentials() async throws -> AWSCredentials {
    AWSTemporaryCredentials(
      accessKeyId: accessKeyId, secretAccessKey: secretAccessKey, sessionToken: sessionToken,
      expiration: Date().addingTimeInterval(900))
  }
}
