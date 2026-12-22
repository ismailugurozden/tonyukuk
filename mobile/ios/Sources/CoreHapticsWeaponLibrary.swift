import CoreHaptics
import Foundation

/// IOS-02: CoreHaptics AHAP tactile weapon & Kama finisher library for iPhone Taptic Engine.
public enum HapticSignature: String, CaseIterable {
    case mpt76xAssault
    case kirgiz9Smg
    case bora338Sniper
    case sarsilmaz9xPistol
    case kamaFinisher
    case armorPlateLock
    case headshotConfirm
    case radialWheelDetent
}

public final class CoreHapticsWeaponLibrary {
    private var engine: CHHapticEngine?
    public var enabled: Bool = true

    public init() {
        prepareEngine()
    }

    public func prepareEngine() {
        guard CHHapticEngine.capabilitiesForHardware().supportsHaptics else { return }
        do {
            let eng = try CHHapticEngine()
            eng.resetHandler = { [weak self] in
                try? self?.engine?.start()
            }
            try eng.start()
            self.engine = eng
        } catch {
            self.engine = nil
        }
    }

    public func play(_ signature: HapticSignature) {
        guard enabled, let engine else { return }
        do {
            let events = buildEvents(for: signature)
            let pattern = try CHHapticPattern(events: events, parameters: [])
            let player = try engine.makePlayer(with: pattern)
            try player.start(atTime: CHHapticTimeImmediate)
        } catch {
            prepareEngine()
        }
    }

    private func buildEvents(for signature: HapticSignature) -> [CHHapticEvent] {
        switch signature {
        case .mpt76xAssault:
            return [
                transient(intensity: 0.78, sharpness: 0.65, at: 0.0),
                continuous(intensity: 0.42, sharpness: 0.35, at: 0.015, duration: 0.045),
            ]
        case .kirgiz9Smg:
            return [
                transient(intensity: 0.52, sharpness: 0.85, at: 0.0),
            ]
        case .bora338Sniper:
            return [
                transient(intensity: 1.0, sharpness: 0.90, at: 0.0),
                continuous(intensity: 0.85, sharpness: 0.22, at: 0.02, duration: 0.14),
            ]
        case .sarsilmaz9xPistol:
            return [
                transient(intensity: 0.62, sharpness: 0.78, at: 0.0),
            ]
        case .kamaFinisher:
            // Two-stage steel slash + deep impact thud
            return [
                transient(intensity: 0.68, sharpness: 0.95, at: 0.0),
                continuous(intensity: 0.92, sharpness: 0.25, at: 0.055, duration: 0.12),
            ]
        case .armorPlateLock:
            return [
                transient(intensity: 0.55, sharpness: 0.55, at: 0.0),
                transient(intensity: 0.82, sharpness: 0.88, at: 0.08),
            ]
        case .headshotConfirm:
            return [
                transient(intensity: 0.95, sharpness: 1.0, at: 0.0),
                transient(intensity: 0.65, sharpness: 0.90, at: 0.045),
            ]
        case .radialWheelDetent:
            return [
                transient(intensity: 0.38, sharpness: 0.75, at: 0.0),
            ]
        }
    }

    private func transient(intensity: Float, sharpness: Float, at time: TimeInterval) -> CHHapticEvent {
        CHHapticEvent(
            eventType: .hapticTransient,
            parameters: [
                CHHapticEventParameter(parameterID: .hapticIntensity, value: intensity),
                CHHapticEventParameter(parameterID: .hapticSharpness, value: sharpness),
            ],
            relativeTime: time
        )
    }

    private func continuous(
        intensity: Float,
        sharpness: Float,
        at time: TimeInterval,
        duration: TimeInterval
    ) -> CHHapticEvent {
        CHHapticEvent(
            eventType: .hapticContinuous,
            parameters: [
                CHHapticEventParameter(parameterID: .hapticIntensity, value: intensity),
                CHHapticEventParameter(parameterID: .hapticSharpness, value: sharpness),
            ],
            relativeTime: time,
            duration: duration
        )
    }
}
