package com.tonyukuk.sentinels

import android.content.Context
import com.google.android.play.core.assetpacks.AssetPackManager
import com.google.android.play.core.assetpacks.AssetPackManagerFactory
import com.google.android.play.core.assetpacks.AssetPackState
import com.google.android.play.core.assetpacks.AssetPackStateUpdateListener
import com.google.android.play.core.assetpacks.model.AssetPackStatus

/**
 * AND-07 (and07-d1) — Google Play Asset Delivery (PAD) Manager for the 4 Arena Packs.
 *
 * Keeps initial AAB install size <= 140 MB while streaming fast-follow / on-demand packs for
 * Silk Citadel (5v5), Caspian Rig (6v6), Orkhon Valley (BR), and Altai Vault (Extraction).
 */
class PlayAssetDeliveryManager(context: Context) {

    data class PackDownloadState(
        val packName: String,
        val status: Int,
        val bytesDownloaded: Long,
        val totalBytesToDownload: Long,
        val readyToLoad: Boolean
    )

    companion object {
        const val MAX_INITIAL_AAB_MB = 140
        val ARENA_PACKS: List<String> = listOf(
            "arena_silk_citadel",
            "arena_caspian_rig",
            "arena_orkhon_valley",
            "arena_altai_vault"
        )
    }

    private val assetPackManager: AssetPackManager = AssetPackManagerFactory.getInstance(context)
    private var activeListener: AssetPackStateUpdateListener? = null

    fun isArenaPackReady(packName: String): Boolean {
        return assetPackManager.getPackLocation(packName) != null
    }

    fun getArenaAssetsPath(packName: String): String? {
        return assetPackManager.getPackLocation(packName)?.assetsPath()
    }

    fun fetchArenaPack(packName: String, onProgress: (PackDownloadState) -> Unit) {
        if (!ARENA_PACKS.contains(packName)) return
        if (isArenaPackReady(packName)) {
            onProgress(PackDownloadState(packName, AssetPackStatus.COMPLETED, 1, 1, true))
            return
        }

        activeListener?.let { assetPackManager.unregisterListener(it) }
        val listener = AssetPackStateUpdateListener { state: AssetPackState ->
            if (state.name() == packName) {
                onProgress(
                    PackDownloadState(
                        packName = packName,
                        status = state.status(),
                        bytesDownloaded = state.bytesDownloaded(),
                        totalBytesToDownload = state.totalBytesToDownload(),
                        readyToLoad = state.status() == AssetPackStatus.COMPLETED
                    )
                )
            }
        }
        activeListener = listener
        assetPackManager.registerListener(listener)
        assetPackManager.fetch(listOf(packName))
    }

    fun release() {
        activeListener?.let { assetPackManager.unregisterListener(it) }
        activeListener = null
    }
}
