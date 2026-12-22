#if os(iOS)
import Foundation
import Metal
import MetalKit

/// Metal 3 TBDR scene renderer with MTLBinaryArchive pipeline caching,
/// NeoGokturkPBR + ExplosionVFX pipelines, and MetalFX upscaling (IOS-01).
final class MetalSceneRenderer: NSObject, MTKViewDelegate {
    private struct ExplosionSlot {
        var active = false
        var age: Float = 0
        var duration: Float = 3.4
        var scale: Float = 1.0
        var position = SIMD3<Float>(0, 0, 0)
    }

    private let device: MTLDevice
    private let commandQueue: MTLCommandQueue
    private let fxScaler: MetalFXScaler
    private var binaryArchive: MTLBinaryArchive?
    private var pbrPipelineState: MTLRenderPipelineState?
    private var vfxAdditivePipelineState: MTLRenderPipelineState?
    private var vfxAlphaPipelineState: MTLRenderPipelineState?
    private var explosionPool = Array(repeating: ExplosionSlot(), count: 8)
    private var lastFrameTimestamp: CFTimeInterval = CACurrentMediaTime()

    init?(mtkView: MTKView, supportsProMotion: Bool) {
        guard let device = mtkView.device,
              let queue = device.makeCommandQueue() else {
            return nil
        }
        self.device = device
        self.commandQueue = queue
        self.fxScaler = MetalFXScaler(device: device, supportsProMotion: supportsProMotion)
        super.init()
        prepareBinaryArchive()
        buildPipelines(for: mtkView)
    }

    private func prepareBinaryArchive() {
        let desc = MTLBinaryArchiveDescriptor()
        if let caches = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask).first {
            let archiveUrl = caches.appendingPathComponent("sentinels_metal3_pbr_v1.metallib")
            if FileManager.default.fileExists(atPath: archiveUrl.path) {
                desc.url = archiveUrl
            }
        }
        binaryArchive = try? device.makeBinaryArchive(descriptor: desc)
    }

    private func buildPipelines(for mtkView: MTKView) {
        guard let library = device.makeDefaultLibrary() else { return }

        // 1. Neo-Göktürk PBR pipeline
        if let vtx = library.makeFunction(name: "neoGokturkVertex"),
           let frg = library.makeFunction(name: "neoGokturkFragment") {
            let desc = MTLRenderPipelineDescriptor()
            desc.label = "NeoGokturkPBR"
            desc.vertexFunction = vtx
            desc.fragmentFunction = frg
            desc.colorAttachments[0].pixelFormat = mtkView.colorPixelFormat
            desc.depthAttachmentPixelFormat = mtkView.depthStencilPixelFormat
            if let archive = binaryArchive { desc.binaryArchives = [archive] }
            pbrPipelineState = try? device.makeRenderPipelineState(descriptor: desc)
        }

        // 2. Layered 3D Explosion VFX pipelines (additive flash/plasma + alpha smoke/outer shell)
        if let vtx = library.makeFunction(name: "explosionVfxVertex"),
           let frg = library.makeFunction(name: "explosionVfxFragment") {
            let addDesc = MTLRenderPipelineDescriptor()
            addDesc.label = "ExplosionVFX_Additive"
            addDesc.vertexFunction = vtx
            addDesc.fragmentFunction = frg
            addDesc.colorAttachments[0].pixelFormat = mtkView.colorPixelFormat
            addDesc.colorAttachments[0].isBlendingEnabled = true
            addDesc.colorAttachments[0].sourceRGBBlendFactor = .sourceAlpha
            addDesc.colorAttachments[0].destinationRGBBlendFactor = .one
            addDesc.colorAttachments[0].sourceAlphaBlendFactor = .one
            addDesc.colorAttachments[0].destinationAlphaBlendFactor = .one
            addDesc.depthAttachmentPixelFormat = mtkView.depthStencilPixelFormat
            if let archive = binaryArchive { addDesc.binaryArchives = [archive] }
            vfxAdditivePipelineState = try? device.makeRenderPipelineState(descriptor: addDesc)

            let alphaDesc = MTLRenderPipelineDescriptor()
            alphaDesc.label = "ExplosionVFX_Alpha"
            alphaDesc.vertexFunction = vtx
            alphaDesc.fragmentFunction = frg
            alphaDesc.colorAttachments[0].pixelFormat = mtkView.colorPixelFormat
            alphaDesc.colorAttachments[0].isBlendingEnabled = true
            alphaDesc.colorAttachments[0].sourceRGBBlendFactor = .sourceAlpha
            alphaDesc.colorAttachments[0].destinationRGBBlendFactor = .oneMinusSourceAlpha
            alphaDesc.depthAttachmentPixelFormat = mtkView.depthStencilPixelFormat
            if let archive = binaryArchive { alphaDesc.binaryArchives = [archive] }
            vfxAlphaPipelineState = try? device.makeRenderPipelineState(descriptor: alphaDesc)
        }
    }

    func spawnExplosion(at position: SIMD3<Float>, scale: Float = 1.0, duration: Float = 3.4) {
        var idx = 0
        var oldestAge: Float = -1
        for i in explosionPool.indices {
            if !explosionPool[i].active {
                idx = i
                break
            }
            if explosionPool[i].age > oldestAge {
                oldestAge = explosionPool[i].age
                idx = i
            }
        }
        explosionPool[idx] = ExplosionSlot(active: true, age: 0, duration: duration, scale: scale, position: position)
    }

    func handleThermalChange(_ state: ProcessInfo.ThermalState, supportsProMotion: Bool, view: MTKView) {
        fxScaler.updateThermalState(state, supportsProMotion: supportsProMotion)
        let plan = fxScaler.evaluateFramePacing(frameTimeMs: 1000.0 / Float(max(30, view.preferredFramesPerSecond)))
        view.preferredFramesPerSecond = plan.targetFps
    }

    func mtkView(_ view: MTKView, drawableSizeWillChange size: CGSize) {
        guard size.width > 0, size.height > 0 else { return }
        let plan = fxScaler.evaluateFramePacing(frameTimeMs: 1000.0 / Float(max(30, view.preferredFramesPerSecond)))
        let inW = Int(Float(size.width) * plan.renderScale)
        let inH = Int(Float(size.height) * plan.renderScale)
        _ = fxScaler.ensureSpatialScaler(
            inputWidth: inW,
            inputHeight: inH,
            outputWidth: Int(size.width),
            outputHeight: Int(size.height),
            pixelFormat: view.colorPixelFormat
        )
    }

    func draw(in view: MTKView) {
        let now = CACurrentMediaTime()
        let dt = min(0.05, max(0.001, Float(now - lastFrameTimestamp)))
        lastFrameTimestamp = now

        for i in explosionPool.indices where explosionPool[i].active {
            explosionPool[i].age += dt
            if explosionPool[i].age >= explosionPool[i].duration {
                explosionPool[i].active = false
            }
        }

        let plan = fxScaler.evaluateFramePacing(frameTimeMs: dt * 1000.0)
        if view.preferredFramesPerSecond != plan.targetFps {
            view.preferredFramesPerSecond = plan.targetFps
        }

        guard let descriptor = view.currentRenderPassDescriptor,
              let drawable = view.currentDrawable,
              let commandBuffer = commandQueue.makeCommandBuffer(),
              let encoder = commandBuffer.makeRenderCommandEncoder(descriptor: descriptor) else {
            return
        }

        // Bind PBR and Explosion VFX pipeline states ready for arena/operator/explosion draw lists
        if let pbr = pbrPipelineState {
            encoder.setRenderPipelineState(pbr)
        }
        if explosionPool.contains(where: { $0.active }) {
            if let alphaVfx = vfxAlphaPipelineState {
                encoder.setRenderPipelineState(alphaVfx)
            }
            if let addVfx = vfxAdditivePipelineState {
                encoder.setRenderPipelineState(addVfx)
            }
        }

        encoder.endEncoding()
        commandBuffer.present(drawable)
        commandBuffer.commit()
    }
}
#endif
