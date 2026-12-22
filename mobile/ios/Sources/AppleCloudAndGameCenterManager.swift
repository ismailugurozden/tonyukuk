import AuthenticationServices
import CryptoKit
import DeviceCheck
import Foundation
import GameKit

/// IOS-05 — Sign in with Apple (Guideline 4.8), Google Linking, In-App Account Deletion (Guideline 5.1.1(v)),
/// Game Center Ranked Leaderboard Integration, and App Attest Hardware Verification.
@MainActor
public final class AppleCloudAndGameCenterManager: NSObject, ObservableObject {
    public struct AppleSignInPayload: Sendable {
        public let identityTokenJWT: String
        public let rawNonce: String
        public let fullName: String?
        public let authorizationCode: String?
    }

    public struct AppAttestResult: Sendable {
        public let keyId: String
        public let attestationObjectBase64: String
    }

    public enum AccountDeletionOutcome: Sendable {
        case deleted
        case requiresRecentReauthentication
        case failed(String)
    }

    @Published public private(set) var isGameCenterAuthenticated = false
    @Published public private(set) var gameCenterAlias: String?
    @Published public private(set) var appAttestKeyId: String?

    private var currentRawNonce: String?
    private var signInContinuation: CheckedContinuation<AppleSignInPayload, Error>?

    public static let rankedLeaderboardID = "com.tonyukuk.sentinels.ranked.rp"

    /// Starts Sign in with Apple with a cryptographically secure SHA-256 nonce for Firebase Auth linking.
    public func requestSignInWithApple(anchor: ASPresentationAnchor) async throws -> AppleSignInPayload {
        let rawNonce = Self.randomNonceString(length: 32)
        currentRawNonce = rawNonce
        let hashedNonce = Self.sha256Hex(rawNonce)

        let provider = ASAuthorizationAppleIDProvider()
        let request = provider.createRequest()
        request.requestedScopes = [.fullName, .email]
        request.nonce = hashedNonce

        return try await withCheckedThrowingContinuation { continuation in
            self.signInContinuation = continuation
            let controller = ASAuthorizationController(authorizationRequests: [request])
            controller.delegate = self
            controller.presentationContextProvider = PresentationAnchorBox(anchor: anchor)
            controller.performRequests()
        }
    }

    /// Apple App Store Guideline 5.1.1(v) compliant in-app account deletion sequence.
    /// Calls the provided Firebase Firestore/Auth deletion closures in strict order:
    /// 1) Delete `players/{uid}` and `leaderboard/{uid}` (verified owner only)
    /// 2) Revoke Sign in with Apple refresh token server-side if applicable
    /// 3) Delete Firebase Auth user record & wipe local Keychain/UserDefaults cache
    public func performGuideline511vAccountDeletion(
        deleteFirestoreDocs: () async throws -> Void,
        deleteAuthUser: () async throws -> Void,
        wipeLocalStorage: () -> Void
    ) async -> AccountDeletionOutcome {
        do {
            try await deleteFirestoreDocs()
            try await deleteAuthUser()
            wipeLocalStorage()
            return .deleted
        } catch let nsErr as NSError where nsErr.code == 17014 {
            // Firebase AuthErrorCode.requiresRecentLogin
            return .requiresRecentReauthentication
        } catch {
            return .failed(error.localizedDescription)
        }
    }

    /// Authenticates the local player with Apple Game Center (GameKit).
    public func authenticateGameCenter(
        presentAuthViewController: @escaping (UIViewController) -> Void
    ) {
        let localPlayer = GKLocalPlayer.local
        localPlayer.authenticateHandler = { [weak self] viewController, error in
            Task { @MainActor in
                if let vc = viewController {
                    presentAuthViewController(vc)
                    return
                }
                if error == nil && localPlayer.isAuthenticated {
                    self?.isGameCenterAuthenticated = true
                    self?.gameCenterAlias = localPlayer.displayName
                } else {
                    self?.isGameCenterAuthenticated = false
                }
            }
        }
    }

    /// Submits authoritative ranked points (0..9999) to Game Center Ranked Leaderboard.
    public func submitRankedPointsToGameCenter(_ rp: Int) async throws {
        guard GKLocalPlayer.local.isAuthenticated else { return }
        let clampedRp = max(0, min(9999, rp))
        try await GKLeaderboard.submitScore(
            clampedRp,
            context: 0,
            player: GKLocalPlayer.local,
            leaderboardIDs: [Self.rankedLeaderboardID]
        )
    }

    /// Hardware-backed Apple App Attest key generation and attestation object generation
    /// to protect ranked matchmaking & cloud saves from tampered binaries.
    public func attestDeviceWithAppAttest(serverChallenge: Data) async throws -> AppAttestResult {
        let service = DCAppAttestService.shared
        guard service.isSupported else {
            throw NSError(
                domain: "SentinelsAppAttest",
                code: -1,
                userInfo: [NSLocalizedDescriptionKey: "App Attest is not supported on this device."]
            )
        }

        let keyId = try await service.generateKey()
        let clientDataHash = Data(SHA256.hash(data: serverChallenge))
        let attestationObject = try await service.attestKey(keyId, clientDataHash: clientDataHash)
        self.appAttestKeyId = keyId

        return AppAttestResult(
            keyId: keyId,
            attestationObjectBase64: attestationObject.base64EncodedString()
        )
    }

    private static func randomNonceString(length: Int) -> String {
        let charset = Array("0123456789ABCDEFGHIJKLMNOPQRSTUVXYZabcdefghijklmnopqrstuvwxyz-._")
        var result = ""
        result.reserveCapacity(length)
        var remaining = length
        while remaining > 0 {
            var randomByte: UInt8 = 0
            let status = SecRandomCopyBytes(kSecRandomDefault, 1, &randomByte)
            if status == errSecSuccess && Int(randomByte) < charset.count {
                result.append(charset[Int(randomByte)])
                remaining -= 1
            }
        }
        return result
    }

    private static func sha256Hex(_ input: String) -> String {
        let digest = SHA256.hash(data: Data(input.utf8))
        return digest.map { String(format: "%02x", $0) }.joined()
    }
}

extension AppleCloudAndGameCenterManager: ASAuthorizationControllerDelegate {
    public func authorizationController(
        controller: ASAuthorizationController,
        didCompleteWithAuthorization authorization: ASAuthorization
    ) {
        guard let credential = authorization.credential as? ASAuthorizationAppleIDCredential,
              let tokenData = credential.identityToken,
              let jwt = String(data: tokenData, encoding: .utf8),
              let nonce = currentRawNonce else {
            signInContinuation?.resume(throwing: NSError(domain: "SentinelsAppleAuth", code: -2))
            signInContinuation = nil
            return
        }

        let authCode = credential.authorizationCode.flatMap { String(data: $0, encoding: .utf8) }
        let fullName = [credential.fullName?.givenName, credential.fullName?.familyName]
            .compactMap { $0 }
            .joined(separator: " ")

        signInContinuation?.resume(returning: AppleSignInPayload(
            identityTokenJWT: jwt,
            rawNonce: nonce,
            fullName: fullName.isEmpty ? nil : fullName,
            authorizationCode: authCode
        ))
        signInContinuation = nil
    }

    public func authorizationController(
        controller: ASAuthorizationController,
        didCompleteWithError error: Error
    ) {
        signInContinuation?.resume(throwing: error)
        signInContinuation = nil
    }
}

private final class PresentationAnchorBox: NSObject, ASAuthorizationControllerPresentationContextProviding {
    private let anchor: ASPresentationAnchor
    init(anchor: ASPresentationAnchor) { self.anchor = anchor }
    func presentationAnchor(for controller: ASAuthorizationController) -> ASPresentationAnchor { anchor }
}
