package com.tonyukuk.sentinels

import android.os.PowerManager
import kotlin.math.max
import kotlin.math.min

/**
 * Dynamic Resolution Scaling (0.65x - 1.0x) and Swappy Frame Pacing controller (AND-01).
 * Smoothly adapts render scale and volumetric smoke density to maintain 60-120 FPS under <= 41C thermals.
 */
class SwappyDrsController(
    private var targetFps: Int = 60,
    private val minScale: Float = 0.65f,
    private val maxScale: Float = 1.0f
) {
    data class FrameBudgetDecision(
        val renderScale: Float,
        val volumetricSmokeScale: Float,
        val swapIntervalNs: Long,
        val targetFps: Int
    )

    private var emaFrameMs: Float = 1000f / targetFps
    private var currentScale: Float = 1.0f
    private var thermalCeiling: Float = 1.0f
    private var thermalSmokeScale: Float = 1.0f

    fun setTargetFps(fps: Int) {
        targetFps = if (fps >= 110) 120 else if (fps >= 85) 90 else 60
    }

    fun onThermalStatusChanged(thermalStatus: Int) {
        when (thermalStatus) {
            PowerManager.THERMAL_STATUS_NONE,
            PowerManager.THERMAL_STATUS_LIGHT -> {
                thermalCeiling = 1.0f
                thermalSmokeScale = 1.0f
            }
            PowerManager.THERMAL_STATUS_MODERATE -> {
                thermalCeiling = 0.84f
                thermalSmokeScale = 0.72f
            }
            else -> {
                thermalCeiling = 0.68f
                thermalSmokeScale = 0.48f
                if (targetFps > 60) targetFps = 60
            }
        }
        currentScale = min(currentScale, thermalCeiling)
    }

    fun recordFrameTimeMs(frameTimeMs: Float): FrameBudgetDecision {
        val safeMs = frameTimeMs.coerceIn(4f, 66f)
        emaFrameMs = emaFrameMs * 0.88f + safeMs * 0.12f

        val budgetMs = 1000f / targetFps
        if (emaFrameMs > budgetMs * 1.08f) {
            currentScale = max(minScale, currentScale - 0.03f)
        } else if (emaFrameMs < budgetMs * 0.82f) {
            currentScale = min(min(maxScale, thermalCeiling), currentScale + 0.015f)
        }

        val clampedScale = currentScale.coerceIn(minScale, min(maxScale, thermalCeiling))
        return FrameBudgetDecision(
            renderScale = clampedScale,
            volumetricSmokeScale = thermalSmokeScale,
            swapIntervalNs = (1_000_000_000L / targetFps),
            targetFps = targetFps
        )
    }
}
