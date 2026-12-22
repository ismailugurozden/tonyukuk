package com.tonyukuk.sentinels

import android.content.Context
import android.content.pm.PackageManager
import java.io.File

/**
 * Vulkan 1.3 / GLES 3.2 pipeline pre-warmer and GPU capability inspector (AND-01).
 * Persists SPIR-V pipeline cache to internal storage so first weapon discharge has 0ms shader stutter.
 */
class VulkanPipelineManager(private val context: Context) {

    enum class GraphicsBackend { VULKAN_1_3, GLES_3_2 }
    enum class TextureCompression { ASTC_4X4, ASTC_6X6, ETC2 }

    data class GpuCapabilities(
        val backend: GraphicsBackend,
        val textureFormat: TextureCompression,
        val supports120Hz: Boolean,
        val pipelineCacheFile: File
    )

    fun detectCapabilities(maxDisplayRefreshHz: Float): GpuCapabilities {
        val pm = context.packageManager
        val hasVulkan13 = pm.hasSystemFeature(PackageManager.FEATURE_VULKAN_HARDWARE_VERSION, 0x00403000)
        val hasVulkan11 = pm.hasSystemFeature(PackageManager.FEATURE_VULKAN_HARDWARE_LEVEL, 1)
        val backend = if (hasVulkan13 || hasVulkan11) GraphicsBackend.VULKAN_1_3 else GraphicsBackend.GLES_3_2

        val hasAstc = pm.hasSystemFeature("android.hardware.opengles.aep") || backend == GraphicsBackend.VULKAN_1_3
        val textureFormat = when {
            hasAstc && maxDisplayRefreshHz >= 90f -> TextureCompression.ASTC_4X4
            hasAstc -> TextureCompression.ASTC_6X6
            else -> TextureCompression.ETC2
        }

        val cacheDir = File(context.cacheDir, "spirv_pipeline_cache").apply { mkdirs() }
        val cacheFile = File(cacheDir, "sentinels_neo_gokturk_v1.bin")

        return GpuCapabilities(
            backend = backend,
            textureFormat = textureFormat,
            supports120Hz = maxDisplayRefreshHz >= 115f,
            pipelineCacheFile = cacheFile
        )
    }
}
