import CoreMotion
import Foundation

/// IOS-02: 120Hz CoreMotion gyroscope aim controller with reference-frame zero calibration
/// and sensitivity curve parity with Web/Android (linear, exponential, precisionADS).
public enum GyroCurveMode: String, CaseIterable, Codable {
    case linear
    case exponential
    case precisionADS
}

public final class CoreMotionGyroController {
    private let motionManager = CMMotionManager()
    private let queue = OperationQueue()

    public var curveMode: GyroCurveMode = .precisionADS
    public var sensitivity: Double = 1.0
    public var isAdsActive: Bool = false

    private var lastAttitude: CMAttitude?
    private var filteredYawDeg: Double = 0
    private var filteredPitchDeg: Double = 0

    public init() {
        queue.name = "com.tonyukuk.sentinels.gyro"
        queue.qualityOfService = .userInteractive
    }

    public func start(onDelta: @escaping (_ dYawRad: Double, _ dPitchRad: Double) -> Void) {
        guard motionManager.isDeviceMotionAvailable else { return }
        motionManager.deviceMotionUpdateInterval = 1.0 / 120.0
        lastAttitude = nil
        motionManager.startDeviceMotionUpdates(using: .xArbitraryZVertical, to: queue) { [weak self] motion, _ in
            guard let self, let attitude = motion?.attitude else { return }
            guard let prev = self.lastAttitude else {
                self.lastAttitude = attitude.copy() as? CMAttitude
                return
            }

            let dYawDeg = (attitude.yaw - prev.yaw) * 180.0 / .pi
            let dPitchDeg = (attitude.pitch - prev.pitch) * 180.0 / .pi
            self.lastAttitude = attitude.copy() as? CMAttitude

            // Complementary low-pass smoothing for steady ADS micro-aim
            self.filteredYawDeg = self.filteredYawDeg * 0.25 + dYawDeg * 0.75
            self.filteredPitchDeg = self.filteredPitchDeg * 0.25 + dPitchDeg * 0.75

            let shapedYaw = Self.shapeAxisDeg(self.filteredYawDeg, curve: self.curveMode, isAds: self.isAdsActive)
            let shapedPitch = Self.shapeAxisDeg(self.filteredPitchDeg, curve: self.curveMode, isAds: self.isAdsActive)
            let scale = (self.isAdsActive ? 0.65 : 1.0) * min(max(self.sensitivity, 0.3), 2.0)

            let yawRad = -shapedYaw * (.pi / 180.0) * scale
            let pitchRad = shapedPitch * (.pi / 180.0) * scale
            if yawRad != 0 || pitchRad != 0 {
                onDelta(yawRad, pitchRad)
            }
        }
    }

    public func stop() {
        motionManager.stopDeviceMotionUpdates()
        lastAttitude = nil
    }

    public func recalibrateZeroPoint() {
        lastAttitude = nil
        filteredYawDeg = 0
        filteredPitchDeg = 0
    }

    public static func shapeAxisDeg(
        _ deltaDeg: Double,
        curve: GyroCurveMode,
        isAds: Bool,
        deadzoneDeg: Double = 0.08
    ) -> Double {
        guard deltaDeg.isFinite, abs(deltaDeg) >= deadzoneDeg else { return 0 }
        let clamped = min(max(deltaDeg, -12.0), 12.0)
        let sign = clamped < 0 ? -1.0 : 1.0
        let norm = abs(clamped) / 12.0

        switch curve {
        case .linear:
            return clamped
        case .exponential:
            return sign * pow(norm, 1.45) * 12.0
        case .precisionADS:
            return isAds
                ? sign * pow(norm, 1.70) * 9.5
                : sign * pow(norm, 1.20) * 12.0
        }
    }
}
