package com.tonyukuk.sentinels

import android.content.Context
import android.view.Choreographer
import android.view.SurfaceHolder
import android.view.SurfaceView

/**
 * Landscape Vulkan 1.3 / GLES 3.2 rendering host surface (AND-01 / AND-02 / AND-03).
 *
 * Coordinates Choreographer frame pacing, Swappy/DRS dynamic resolution scaling,
 * zero-GC explosion VFX updates, and clean surface creation/teardown callbacks.
 */
class VulkanGameSurfaceView(
    context: Context,
    private val pipelineManager: VulkanPipelineManager,
    private val drsController: SwappyDrsController,
    private val explosionPool: ExplosionVfxPool = ExplosionVfxPool()
) : SurfaceView(context), SurfaceHolder.Callback, Choreographer.FrameCallback {

    interface FrameListener {
        fun onSurfaceReady(capabilities: VulkanPipelineManager.GpuCapabilities, width: Int, height: Int)
        fun onFrameTick(dtSec: Float, renderScale: Float, targetFps: Int)
        fun onSurfaceDestroyed()
    }

    private var frameListener: FrameListener? = null
    private var running = false
    private var lastFrameNanos = 0L
    private var surfaceReady = false
    private var cachedCapabilities: VulkanPipelineManager.GpuCapabilities? = null

    init {
        holder.addCallback(this)
        isFocusable = true
        isFocusableInTouchMode = true
    }

    fun setFrameListener(listener: FrameListener?) {
        frameListener = listener
    }

    fun startLoop() {
        if (running || !surfaceReady) return
        running = true
        lastFrameNanos = 0L
        Choreographer.getInstance().postFrameCallback(this)
    }

    fun stopLoop() {
        running = false
        Choreographer.getInstance().removeFrameCallback(this)
    }

    fun spawnExplosion(x: Float, y: Float, z: Float, scale: Float = 1.0f, kind: Int = 0) {
        explosionPool.spawn(x, y, z, scale, kind)
    }

    override fun surfaceCreated(holder: SurfaceHolder) {
        val refreshRate = display?.refreshRate ?: 60f
        cachedCapabilities = pipelineManager.detectCapabilities(refreshRate)
    }

    override fun surfaceChanged(holder: SurfaceHolder, format: Int, width: Int, height: Int) {
        surfaceReady = width > 0 && height > 0
        val caps = cachedCapabilities ?: pipelineManager.detectCapabilities(display?.refreshRate ?: 60f)
        if (surfaceReady) {
            frameListener?.onSurfaceReady(caps, width, height)
            startLoop()
        }
    }

    override fun surfaceDestroyed(holder: SurfaceHolder) {
        surfaceReady = false
        stopLoop()
        frameListener?.onSurfaceDestroyed()
    }

    override fun doFrame(frameTimeNanos: Long) {
        if (!running) return
        val dtSec = if (lastFrameNanos == 0L) {
            1f / 60f
        } else {
            ((frameTimeNanos - lastFrameNanos) / 1_000_000_000.0).toFloat().coerceIn(0.001f, 0.05f)
        }
        lastFrameNanos = frameTimeNanos

        explosionPool.update(dtSec)
        val decision = drsController.recordFrameTimeMs(dtSec * 1000f)
        frameListener?.onFrameTick(dtSec, decision.renderScale, decision.targetFps)
        Choreographer.getInstance().postFrameCallback(this)
    }
}
