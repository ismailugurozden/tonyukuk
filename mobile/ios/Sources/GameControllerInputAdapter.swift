import CoreHaptics
import Foundation
import GameController

/// IOS-02 (ios02-d3) — Native GCController Adapter (Backbone One / DualSense / Xbox).
///
/// Provides full extended-gamepad mapping, S-curve / exponential right-stick aim shaping
/// matching `src/game/gamepadController.ts`, automatic touch HUD hiding on controller connect,
/// and DualSense/controller CoreHaptics feedback.
@MainActor
public final class GameControllerInputAdapter: ObservableObject {
    public enum AimCurve: String, Sendable {
        case linear
        case exponential
        case dynamicSCurve
    }

    public struct ControllerFrameState: Sendable {
        public var moveRight: Float = 0
        public var moveForward: Float = 0
        public var dYawRad: Float = 0
        public var dPitchRad: Float = 0
        public var firing: Bool = false
        public var ads: Bool = false
    }

    @Published public private(set) var isControllerConnected = false
    @Published public private(set) var connectedDeviceName: String?

    public var aimCurve: AimCurve = .dynamicSCurve
    public var sensitivity: Float = 1.0
    public var onActionTriggered: ((String) -> Void)?

    private weak var activeController: GCController?
    private var controllerHapticEngine: CHHapticEngine?

    public init() {
        NotificationCenter.default.addObserver(
            forName: .GCControllerDidConnect,
            object: nil,
            queue: .main
        ) { [weak self] note in
            if let ctrl = note.object as? GCController {
                Task { @MainActor in self?.attach(ctrl) }
            }
        }
        NotificationCenter.default.addObserver(
            forName: .GCControllerDidDisconnect,
            object: nil,
            queue: .main
        ) { [weak self] _ in
            Task { @MainActor in self?.detach() }
        }

        if let existing = GCController.controllers().first {
            attach(existing)
        }
    }

    public func attach(_ controller: GCController) {
        activeController = controller
        isControllerConnected = true
        connectedDeviceName = controller.vendorName ?? "Game Controller"

        if let haptics = controller.haptics,
           let engine = haptics.createEngine(withLocality: .default) {
            try? engine.start()
            controllerHapticEngine = engine
        }

        guard let pad = controller.extendedGamepad else { return }
        pad.buttonA.pressedChangedHandler = { [weak self] _, _, pressed in
            if pressed { self?.onActionTriggered?("jump") }
        }
        pad.buttonB.pressedChangedHandler = { [weak self] _, _, pressed in
            guard pressed, let self else { return }
            let forwardPush = pad.leftThumbstick.yAxis.value
            self.onActionTriggered?(forwardPush > 0.72 ? "slide" : "crouch")
        }
        pad.buttonX.pressedChangedHandler = { [weak self] _, _, pressed in
            if pressed { self?.onActionTriggered?("reload") }
        }
        pad.buttonY.pressedChangedHandler = { [weak self] _, _, pressed in
            if pressed { self?.onActionTriggered?("switch_weapon") }
        }
        pad.leftShoulder.pressedChangedHandler = { [weak self] _, _, pressed in
            if pressed { self?.onActionTriggered?("ability") }
        }
        pad.rightShoulder.pressedChangedHandler = { [weak self] _, _, pressed in
            if pressed { self?.onActionTriggered?("smoke") }
        }
        pad.rightThumbstickButton?.pressedChangedHandler = { [weak self] _, _, pressed in
            if pressed { self?.onActionTriggered?("finisher") }
        }
        pad.dpad.up.pressedChangedHandler = { [weak self] _, _, pressed in
            if pressed { self?.onActionTriggered?("ping") }
        }
        pad.dpad.down.pressedChangedHandler = { [weak self] _, _, pressed in
            if pressed { self?.onActionTriggered?("plate") }
        }
        pad.dpad.left.pressedChangedHandler = { [weak self] _, _, pressed in
            if pressed { self?.onActionTriggered?("flash") }
        }
        pad.dpad.right.pressedChangedHandler = { [weak self] _, _, pressed in
            if pressed { self?.onActionTriggered?("camera") }
        }
    }

    public func detach() {
        activeController = nil
        controllerHapticEngine?.stop()
        controllerHapticEngine = nil
        isControllerConnected = false
        connectedDeviceName = nil
    }

    /// Samples analog sticks & triggers at 60/120Hz with radial deadzone and response curve shaping.
    public func sampleFrame(dtSec: Float) -> ControllerFrameState {
        guard let pad = activeController?.extendedGamepad else {
            return ControllerFrameState()
        }

        let ads = pad.leftTrigger.value > 0.25
        let firing = pad.rightTrigger.value > 0.22

        let left = Self.applyRadialDeadzone(
            x: pad.leftThumbstick.xAxis.value,
            y: pad.leftThumbstick.yAxis.value,
            inner: 0.14
        )
        let right = Self.applyRadialDeadzone(
            x: pad.rightThumbstick.xAxis.value,
            y: pad.rightThumbstick.yAxis.value,
            inner: 0.12
        )

        var dYaw: Float = 0
        var dPitch: Float = 0
        if right.magnitude > 0 {
            let m = right.magnitude
            let shaped: Float
            switch aimCurve {
            case .linear:
                shaped = m
            case .exponential:
                shaped = m * m
            case .dynamicSCurve:
                let s = m * m * (3 - 2 * m)
                let boost: Float = m > 0.85 ? 1 + ((m - 0.85) / 0.15) * 0.45 : 1
                shaped = s * boost
            }

            let nx = right.x / m
            let ny = right.y / m
            let dt = min(0.05, max(0.001, dtSec))
            let adsMult: Float = ads ? 0.56 : 1.0
            let sens = min(2.4, max(0.4, sensitivity))
            dYaw = -nx * shaped * 3.15 * sens * adsMult * dt
            dPitch = ny * shaped * 2.25 * sens * adsMult * dt
        }

        return ControllerFrameState(
            moveRight: left.x,
            moveForward: left.y,
            dYawRad: dYaw,
            dPitchRad: dPitch,
            firing: firing,
            ads: ads
        )
    }

    private static func applyRadialDeadzone(
        x: Float,
        y: Float,
        inner: Float,
        outer: Float = 0.96
    ) -> (x: Float, y: Float, magnitude: Float) {
        let dist = hypot(x, y)
        if dist <= inner || dist < 1e-5 { return (0, 0, 0) }
        let clamped = min(dist, outer)
        let norm = (clamped - inner) / (outer - inner)
        return ((x / dist) * norm, (y / dist) * norm, min(1, max(0, norm)))
    }
}
