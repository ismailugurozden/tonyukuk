package com.tonyukuk.sentinels

import android.content.Context
import android.os.Build
import android.os.PowerManager
import kotlin.math.max
import kotlin.math.min

/**
 * AND-01 (and01-d3) — GPU Instancing & ASTC Texture Pipeline for all 4 Arenas.
 *
 * Manages per-arena GPU instancing draw batches (pillars, crates, tactical cover, barrels),
 * ASTC 4x4/6x6 block compression profiles to keep initial AAB <= 140 MB, and Android
 * ThermalStatus stepped quality scaling (<= 41°C skin temp, >= 60 FPS mid-tier).
 */
class ArenaInstancingAndAstcLoader(private val context: Context) {

    enum class AstcFormat(val vkFormatCode: Int, val bitsPerPixel: Float) {
        ASTC_4x4_SRGB(158, 8.0f),   // Hero weapon skins & operator decals
        ASTC_6x6_SRGB(166, 3.56f),  // Arena architecture & masonry
        ASTC_8x8_UNORM(171, 2.0f)   // Terrain, normal & roughness masks
    }

    data class InstancedBatchSpec(
        val meshId: String,
        val maxInstances: Int,
        val textureFormat: AstcFormat,
        val drawCallsAfterInstancing: Int
    )

    data class ArenaAssetBudget(
        val modeId: String,
        val arenaNameTr: String,
        val arenaNameEn: String,
        val playAssetPackName: String,
        val maxDrawCalls: Int,
        val vramBudgetMb: Int,
        val batches: List<InstancedBatchSpec>
    )

    data class ThermalRenderBudget(
        val thermalStatus: Int,
        val renderScale: Float,
        val volumetricSmokeMultiplier: Float,
        val targetFps: Int,
        val shadowCascadeSize: Int
    )

    companion object {
        val ARENA_BUDGETS: Map<String, ArenaAssetBudget> = mapOf(
            "otuken_5v5" to ArenaAssetBudget(
                modeId = "otuken_5v5",
                arenaNameTr = "İpek Kalesi",
                arenaNameEn = "Silk Citadel",
                playAssetPackName = "arena_silk_citadel",
                maxDrawCalls = 110,
                vramBudgetMb = 210,
                batches = listOf(
                    InstancedBatchSpec("citadel_column_instanced", 48, AstcFormat.ASTC_6x6_SRGB, 1),
                    InstancedBatchSpec("tactical_crate_instanced", 64, AstcFormat.ASTC_6x6_SRGB, 1),
                    InstancedBatchSpec("hazard_barrel_instanced", 24, AstcFormat.ASTC_4x4_SRGB, 1),
                    InstancedBatchSpec("neo_gokturk_banner_instanced", 32, AstcFormat.ASTC_4x4_SRGB, 1)
                )
            ),
            "raid_6v6" to ArenaAssetBudget(
                modeId = "raid_6v6",
                arenaNameTr = "Hazar Platformu",
                arenaNameEn = "Caspian Rig",
                playAssetPackName = "arena_caspian_rig",
                maxDrawCalls = 125,
                vramBudgetMb = 230,
                batches = listOf(
                    InstancedBatchSpec("rig_container_instanced", 56, AstcFormat.ASTC_6x6_SRGB, 1),
                    InstancedBatchSpec("steel_catwalk_instanced", 72, AstcFormat.ASTC_8x8_UNORM, 1),
                    InstancedBatchSpec("hazard_barrel_instanced", 28, AstcFormat.ASTC_4x4_SRGB, 1)
                )
            ),
            "steppe_br" to ArenaAssetBudget(
                modeId = "steppe_br",
                arenaNameTr = "Orhun Vadisi",
                arenaNameEn = "Orkhon Valley",
                playAssetPackName = "arena_orkhon_valley",
                maxDrawCalls = 140,
                vramBudgetMb = 260,
                batches = listOf(
                    InstancedBatchSpec("steppe_outcrop_instanced", 120, AstcFormat.ASTC_8x8_UNORM, 1),
                    InstancedBatchSpec("outpost_wall_instanced", 84, AstcFormat.ASTC_6x6_SRGB, 1),
                    InstancedBatchSpec("dam_sluice_instanced", 16, AstcFormat.ASTC_6x6_SRGB, 1)
                )
            ),
            "caravan_extraction" to ArenaAssetBudget(
                modeId = "caravan_extraction",
                arenaNameTr = "Altay Sığınağı",
                arenaNameEn = "Altai Vault",
                playAssetPackName = "arena_altai_vault",
                maxDrawCalls = 105,
                vramBudgetMb = 200,
                batches = listOf(
                    InstancedBatchSpec("vault_bulkhead_instanced", 44, AstcFormat.ASTC_6x6_SRGB, 1),
                    InstancedBatchSpec("server_rack_instanced", 40, AstcFormat.ASTC_4x4_SRGB, 1),
                    InstancedBatchSpec("sandbag_cover_instanced", 52, AstcFormat.ASTC_8x8_UNORM, 1)
                )
            )
        )
    }

    fun getBudgetForMode(modeId: String): ArenaAssetBudget {
        return ARENA_BUDGETS[modeId] ?: ARENA_BUDGETS.getValue("otuken_5v5")
    }

    /**
     * Reads Android PowerManager thermal status (API 29+) and maps to stepped DRS & volumetric budget.
     */
    fun resolveThermalRenderBudget(): ThermalRenderBudget {
        val pm = context.getSystemService(Context.POWER_SERVICE) as? PowerManager
        val status = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q && pm != null) {
            pm.currentThermalStatus
        } else {
            0
        }

        return when {
            status >= 4 -> ThermalRenderBudget(status, 0.65f, 0.0f, 45, 0)     // CRITICAL / EMERGENCY
            status == 3 -> ThermalRenderBudget(status, 0.76f, 0.35f, 60, 512)  // SEVERE
            status == 2 -> ThermalRenderBudget(status, 0.88f, 0.72f, 90, 1024) // MODERATE
            else -> ThermalRenderBudget(status, 1.0f, 1.0f, 120, 2048)         // NONE / LIGHT
        }
    }

    /**
     * Estimates compressed ASTC VRAM footprint in MB for an arena's instanced texture set.
     */
    fun estimateAstcFootprintMb(textureCount: Int, resolutionPx: Int, format: AstcFormat): Float {
        val pixelsPerTex = resolutionPx.toFloat() * resolutionPx.toFloat()
        val mipChainFactor = 1.333f
        val bytesTotal = max(1, textureCount) * pixelsPerTex * (format.bitsPerPixel / 8.0f) * mipChainFactor
        return min(512f, bytesTotal / (1024f * 1024f))
    }
}
