#if os(iOS)
import Foundation
import Metal
import MetalFX

/// MetalFX Spatial Upscaling + 120Hz ProMotion adaptive pacing controller (IOS-01).
final class MetalFXScaler {
    struct ScalingPlan {
        let renderScale: Float
        let targetFps: Int
        let volumetricSmokeScale: Float
    }

    private let device: MTLDevice
    private var spatialScaler: MTLFXSpatialScaler?
    private var emaFrameMs: Float = 8.33
    private var currentScale: Float = 0.82
    private var thermalCeiling: Float = 1.0
    private var targetFps: Int

    init(device: MTLDevice, supportsProMotion: Bool) {
        self.device = device
        self.targetFps = supportsProMotion ? 120 : 60
        self.emaFrameMs = 1000.0 / Float(targetFps)
    }

    func updateThermalState(_ state: ProcessInfo.ThermalState, supportsProMotion: Bool) {
        switch state {
        case .nominal, .fair:
            thermalCeiling = 1.0
            targetFps = supportsProMotion ? 120 : 60
        case .serious:
            thermalCeiling = 0.78
            targetFps = 60
        case .critical:
            thermalCeiling = 0.68
            targetFps = 60
        @unknown default:
            thermalCeiling = 0.80
            targetFps = 60
        }
        currentScale = min(currentScale, thermalCeiling)
    }

    func evaluateFramePacing(frameTimeMs: Float) -> ScalingPlan {
        let safeMs = min(max(frameTimeMs, 4.0), 66.0)
        emaFrameMs = emaFrameMs * 0.88 + safeMs * 0.12
        let budgetMs = 1000.0 / Float(targetFps)

        if emaFrameMs > budgetMs * 1.08 {
            currentScale = max(0.65, currentScale - 0.03)
        } else if emaFrameMs < budgetMs * 0.80 {
            currentScale = min(thermalCeiling, currentScale + 0.015)
        }

        let smokeScale: Float = thermalCeiling < 0.80 ? 0.60 : 1.0
        return ScalingPlan(
            renderScale: currentScale,
            targetFps: targetFps,
            volumetricSmokeScale: smokeScale
        )
    }

    func ensureSpatialScaler(
        inputWidth: Int,
        inputHeight: Int,
        outputWidth: Int,
        outputHeight: Int,
        pixelFormat: MTLPixelFormat
    ) -> MTLFXSpatialScaler? {
        guard MTLFXSpatialScalerDescriptor.supportsDevice(device) else { return nil }
        if let existing = spatialScaler,
           existing.inputWidth == inputWidth,
           existing.inputHeight == inputHeight,
           existing.outputWidth == outputWidth,
           existing.outputHeight == outputHeight {
            return existing
        }

        let desc = MTLFXSpatialScalerDescriptor()
        desc.inputWidth = max(1, inputWidth)
        desc.inputHeight = max(1, inputHeight)
        desc.outputWidth = max(1, outputWidth)
        desc.outputHeight = max(1, outputHeight)
        desc.colorTextureFormat = pixelFormat
        desc.outputTextureFormat = pixelFormat
        desc.colorProcessingMode = .perceptual
        spatialScaler = desc.makeSpatialScaler(device: device)
        return spatialScaler
    }
}
#endif
