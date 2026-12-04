import AuthenticationServices
import Capacitor
import CryptoKit
import UIKit

/// LP-139: the two sign-in sheets the web view cannot show itself.
///
/// - `signInWithApple`: Apple's own sheet (Face ID, "Hide My Email"). The nonce is the server's
///   one-time nonce; Apple is given its SHA-256, and the server checks the token against it.
/// - `openAuthSession`: Google's page in the system's secure browser sheet
///   (ASWebAuthenticationSession), which Google accepts where it refuses a web view. It closes
///   when the page sends the browser to `one.lifeportal.app://…`, and that address is returned.
///
/// Registered by `MainViewController.capacitorDidLoad()`. Sign in with Apple needs the "Sign in
/// with Apple" capability, which a paid Apple Developer team adds (docs/modules/native.md).
@objc(LpAuthPlugin)
public class LpAuthPlugin: CAPPlugin, CAPBridgedPlugin, ASAuthorizationControllerDelegate, ASAuthorizationControllerPresentationContextProviding, ASWebAuthenticationPresentationContextProviding {
    public let identifier = "LpAuthPlugin"
    public let jsName = "LpAuth"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "signInWithApple", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "openAuthSession", returnType: CAPPluginReturnPromise),
    ]

    private var appleCall: CAPPluginCall?
    private var session: ASWebAuthenticationSession?

    @objc func signInWithApple(_ call: CAPPluginCall) {
        guard let nonce = call.getString("nonce"), !nonce.isEmpty else {
            call.reject("A nonce is required.")
            return
        }
        let request = ASAuthorizationAppleIDProvider().createRequest()
        request.requestedScopes = [.fullName, .email]
        request.nonce = LpAuthPlugin.sha256(nonce)
        appleCall = call
        DispatchQueue.main.async {
            let controller = ASAuthorizationController(authorizationRequests: [request])
            controller.delegate = self
            controller.presentationContextProvider = self
            controller.performRequests()
        }
    }

    public func authorizationController(controller: ASAuthorizationController, didCompleteWithAuthorization authorization: ASAuthorization) {
        guard let call = appleCall else { return }
        appleCall = nil
        guard let credential = authorization.credential as? ASAuthorizationAppleIDCredential,
              let tokenData = credential.identityToken,
              let token = String(data: tokenData, encoding: .utf8) else {
            call.reject("Apple returned no identity token.", "failed")
            return
        }
        var result: [String: Any] = ["identityToken": token]
        if let codeData = credential.authorizationCode, let code = String(data: codeData, encoding: .utf8) {
            result["authorizationCode"] = code
        }
        let name = [credential.fullName?.givenName, credential.fullName?.familyName].compactMap { $0 }.joined(separator: " ")
        if !name.isEmpty { result["name"] = name }
        call.resolve(result)
    }

    public func authorizationController(controller: ASAuthorizationController, didCompleteWithError error: Error) {
        guard let call = appleCall else { return }
        appleCall = nil
        let cancelled = (error as? ASAuthorizationError)?.code == .canceled
        call.reject(error.localizedDescription, cancelled ? "cancelled" : "failed")
    }

    @objc func openAuthSession(_ call: CAPPluginCall) {
        guard let address = call.getString("url"), let url = URL(string: address),
              let scheme = call.getString("scheme"), !scheme.isEmpty else {
            call.reject("A url and a scheme are required.")
            return
        }
        DispatchQueue.main.async { [weak self] in
            guard let self else { call.reject("The app closed the sign-in."); return }
            let session = ASWebAuthenticationSession(url: url, callbackURLScheme: scheme) { [weak self] callback, error in
                self?.session = nil
                if let callback = callback {
                    call.resolve(["url": callback.absoluteString])
                } else {
                    let cancelled = (error as? ASWebAuthenticationSessionError)?.code == .canceledLogin
                    call.reject(error?.localizedDescription ?? "No answer.", cancelled ? "cancelled" : "failed")
                }
            }
            session.presentationContextProvider = self
            // Google's own sign-in is remembered in Safari; nothing of ours is.
            session.prefersEphemeralWebBrowserSession = false
            self.session = session
            session.start()
        }
    }

    public func presentationAnchor(for controller: ASAuthorizationController) -> ASPresentationAnchor {
        return bridge?.webView?.window ?? ASPresentationAnchor()
    }

    public func presentationAnchor(for session: ASWebAuthenticationSession) -> ASPresentationAnchor {
        return bridge?.webView?.window ?? ASPresentationAnchor()
    }

    private static func sha256(_ value: String) -> String {
        return SHA256.hash(data: Data(value.utf8)).map { String(format: "%02x", $0) }.joined()
    }
}
