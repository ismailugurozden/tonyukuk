#if os(iOS)
import CoreHaptics
import MetalKit
import SwiftUI
import UIKit

/// Metal 3 + 120Hz ProMotion + Edge Gesture Deferral host controller (IOS-01 / IOS-02 / IOS-03).
final class MetalGameViewController: UIViewController {
    private var mtkView: MTKView?
    private var renderer: MetalSceneRenderer?
    private var hapticEngine: CHHapticEngine?

    override var prefersStatusBarHidden: Bool { true }
    override var prefersHomeIndicatorAutoHidden: Bool { false }
    override var preferredScreenEdgesDeferringSystemGestures: UIRectEdge { [.all] }
    override var supportedInterfaceOrientations: UIInterfaceOrientationMask { [.landscape] }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = UIColor(red: 0.03, green: 0.04, blue: 0.06, alpha: 1.0)
        setupMetalView()
        setupHaptics()
        observeThermalState()
    }

    private func setupMetalView() {
        guard let device = MTLCreateSystemDefaultDevice() else { return }
        let supportsProMotion = UIScreen.main.maximumFramesPerSecond >= 120
        let metalView = MTKView(frame: view.bounds, device: device)
        metalView.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        metalView.colorPixelFormat = .bgra8Unorm_srgb
        metalView.depthStencilPixelFormat = .depth32Float
        metalView.clearColor = MTLClearColor(red: 0.03, green: 0.045, blue: 0.065, alpha: 1.0)
        metalView.preferredFramesPerSecond = supportsProMotion ? 120 : 60
        metalView.isMultipleTouchEnabled = true
        if let sceneRenderer = MetalSceneRenderer(mtkView: metalView, supportsProMotion: supportsProMotion) {
            metalView.delegate = sceneRenderer
            self.renderer = sceneRenderer
        }
        view.addSubview(metalView)
        self.mtkView = metalView
    }

    private func setupHaptics() {
        guard CHHapticEngine.capabilitiesForHardware().supportsHaptics else { return }
        hapticEngine = try? CHHapticEngine()
        try? hapticEngine?.start()
    }

    private func observeThermalState() {
        NotificationCenter.default.addObserver(
            forName: ProcessInfo.thermalStateDidChangeNotification,
            object: nil,
            queue: .main
        ) { [weak self] _ in
            guard let self, let mtkView = self.mtkView else { return }
            let supportsProMotion = UIScreen.main.maximumFramesPerSecond >= 120
            self.renderer?.handleThermalChange(
                ProcessInfo.processInfo.thermalState,
                supportsProMotion: supportsProMotion,
                view: mtkView
            )
        }
    }
}

struct MetalGameRootView: UIViewControllerRepresentable {
    func makeUIViewController(context: Context) -> MetalGameViewController {
        MetalGameViewController()
    }

    func updateUIViewController(_ uiViewController: MetalGameViewController, context: Context) {}
}
#endif
